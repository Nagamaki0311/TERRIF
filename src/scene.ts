import { CartoonTrack, drawCartoonMark, type CartoonBeat } from './cartoon.ts';
import { auraStyle, drawAura } from './aura.ts';
import { itemDefinition } from './economy.ts';
import { drawCharacter, beginCharacterFrame } from './character-rig.ts';
import { SceneAnimation, headTurnToward, atlasFrame, parseSceneAtlas, surfaceTransform, seatRuns, type SurfaceBasis, type AtlasClip, type SceneAtlas } from './scene-animation.ts';
import { AISLE_HALF_WIDTH, CAR_LENGTH, CAR_WIDTH, DOORS, TOOL_RADIUS, incidentLevel, type Incident, type Passenger, type Seat, type Tool, type Vec, type World } from './sim.ts';

type ScreenPoint = { x: number; y: number };
type SceneOptions = {
  onSelect: (id: string | null) => void;
  onPoint: (point: Vec, id?: string) => void;
  onViewChange?: () => void;
  onCartoonBeat?: (beat: CartoonBeat, scale: number) => void;
};
type PlacementPreview = { radius: number; valid: (point: Vec) => boolean; kind?: string };
type ActiveCamera = {
  incidentId: string; elapsed: number; duration: number; priority: number;
  previous: { centre: Vec; zoom: number; mode: 'overview' | 'close' | 'custom' };
};
type Hit = { point: Vec; passengerId?: string };
type DrawItem = { depth: number; draw: () => void };
type FloorTile = { mask: Path2D; target: SurfaceBasis; minX: number; maxX: number; minY: number; maxY: number };
type VisualObject = Vec & { kind: NonNullable<World['items']>[number]['kind']; angle: number; alpha: number; fade: number };
type VisualPosition = Vec & { targetX: number; targetZ: number; moved: boolean; lastMovedAt: number };

const UNIT_X = 30;
const UNIT_Y = 13;
const UNIT_H = 27;
const INK = '#263641';
const HALF_WIDTH = CAR_WIDTH / 2;
const AISLE_EDGE = AISLE_HALF_WIDTH;
const FLOOR = '#bbbca9';
// All seated geometry shares this visual-only cushion height; model positions remain untouched.
const SEAT_TOP = .48;
const SEAT_HALF_DEPTH = .29;
const BACK_TOP = SEAT_TOP + .54;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** A low-resolution, depth-sorted view of the continuous simulation coordinates. */
export class TrainScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly options: SceneOptions;
  private readonly resizeObserver: ResizeObserver;
  private world: World | null = null;
  private selectedId: string | null = null;
  private tool: Tool | null = null;
  private positions = new Map<string, VisualPosition>();
  private visibleReactions = new Set<string>();
  private readonly animations = new SceneAnimation();
  private readonly cartoon = new CartoonTrack();
  private auraTime = 0;
  private auraTraining = new Map<string,string>();
  private auraSurges = new Map<string,number>();
  private auraContestants = new Set<string>();
  private atlas: SceneAtlas | null = null;
  private atlasImage: HTMLImageElement | null = null;
  private atlasGeneration = 0;
  private readonly equipmentClips = new Map<string, AtlasClip | undefined>();
  private readonly seatClips = new Map<string, AtlasClip | undefined>();
  private floorTiles?: { mask: Path2D; tiles: FloorTile[] };
  private staticDepth?: { seats: Seat[]; leading: DrawItem[]; trailing: DrawItem[] };
  private worldView = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  private backdrop?: CanvasPattern;
  private atlasReason = '原本素材未設定のため既存描画を使用';
  private readonly missingClips = new Set<string>();
  private width = 960;
  private height = 600;
  private baseScale = 1;
  private zoom = 1;
  private targetZoom = 1;
  private centre: Vec = { x: 0, z: 0 };
  private targetCentre: Vec = { x: 0, z: 0 };
  private previousFrame = 0;
  private animationTime = 0;
  private sceneryScroll = 0;
  private pointer: { id: number; x: number; y: number; lastX: number; lastY: number; dragged: boolean } | null = null;
  private hover: Vec | null = null;
  private pinchDistance: number | null = null;
  private touches = new Map<number, ScreenPoint>();
  private initialized = false;
  private viewMode: 'overview' | 'close' | 'custom' = 'close';
  private pinchCentre: ScreenPoint | null = null;
  private objects = new Map<string, VisualObject>();
  private preview: PlacementPreview | null = null;
  private cinemaEnabled = true;
  private cinema: ActiveCamera | null = null;
  private cinemaIntroUntil = 0;
  private knownSpecials = new Set<string>();
  private cameraPauseUntil = 0;
  private pendingCinema: { id: string; until: number } | null = null;
  private effectsReduced = false;
  private readonly systemReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private get reducedMotion(): boolean { return this.effectsReduced || this.systemReducedMotion; }
  setEffectsReduced(enabled: boolean): void {
    this.effectsReduced = enabled;
    if (enabled) this.finishCinematic(true);
  }

  constructor(canvas: HTMLCanvasElement, options: SceneOptions) {
    this.canvas = canvas;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('車内表示用のCanvasを初期化できませんでした。');
    this.ctx = context;
    this.options = options;
    canvas.style.imageRendering = 'pixelated';
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', this.pointerDown);
    canvas.addEventListener('pointermove', this.pointerMove);
    canvas.addEventListener('pointerup', this.pointerUp);
    canvas.addEventListener('pointercancel', this.pointerCancel);
    canvas.addEventListener('wheel', this.wheel, { passive: false });
    canvas.addEventListener('pointerleave', this.pointerLeave);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
  }

  resize(): void {
    const bounds = this.canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    // Use device pixels without changing the world projection or sprite proportions.
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.round(bounds.width * pixelRatio);
    this.height = Math.round(bounds.height * pixelRatio);
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx.imageSmoothingEnabled = false;
    this.baseScale = pixelRatio;
    if (!this.initialized) {
      this.viewMode = bounds.width < 900 ? 'close' : 'overview';
      this.centre = { x: bounds.width < 900 ? -3 : 0, z: 0 };
      this.targetCentre = { ...this.centre };
      this.zoom = this.targetZoom = this.viewMode === 'overview' ? this.overviewZoom() : 1.25;
      this.initialized = true;
    } else if (this.viewMode === 'overview') {
      this.zoom = this.targetZoom = this.overviewZoom();
    }

  }

  render(world: World, selectedId: string | null = null, tool: Tool | null = null, playbackRate = 1): void {
    if (this.world !== world) {
      this.positions.clear();
      this.sceneryScroll = world.time * .65;
      this.animations.clear();
      this.objects.clear();
      this.finishCinematic(true);
      // Resume an unfinished special once, but do not replay resolved scenes.
      this.knownSpecials = new Set(world.incidents.filter(event => event.status !== 'active' || event.special?.stage === 'settling').map(event => event.id));
      this.cameraPauseUntil = 0;
      this.pendingCinema = null;
      this.cinemaIntroUntil = 0;
      this.auraTime = 0;
      this.auraTraining.clear();
      this.auraSurges.clear();
    }
    this.world = world;
    this.selectedId = selectedId;
    this.tool = tool;
    const now = performance.now();
    const elapsed = this.previousFrame ? Math.min((now - this.previousFrame) / 1000, 0.1) : 0;
    this.previousFrame = now;
    const visualElapsed = elapsed * clamp(Number.isFinite(playbackRate) ? playbackRate : 1, 1, 4);
    if (!world.paused && world.phase !== 'finished') {
      this.animationTime += visualElapsed;
      this.auraTime += Math.min(1.55, Math.max(1, Number.isFinite(playbackRate) ? playbackRate : 1)) * elapsed;
      if (world.phase === 'running' && !world.items?.some(item => item.kind === 'hold' && item.expiresAt > world.time)) {
        this.sceneryScroll += visualElapsed * .65;
      }
    }
    this.updateCinematic(world, elapsed);
    const easing = this.reducedMotion ? 1 : 1 - Math.exp(-elapsed * 14);
    this.zoom += (this.targetZoom - this.zoom) * easing;
    this.centre.x += (this.targetCentre.x - this.centre.x) * easing;
    this.centre.z += (this.targetCentre.z - this.centre.z) * easing;
    this.cartoon.update(world, elapsed, playbackRate, this.reducedMotion, this.options.onCartoonBeat);
    this.updatePositions(world, elapsed, visualElapsed);
    this.updateAuras(world);
    this.updateObjects(world, elapsed);
    const candidates = world.passengers
      .filter(person => person.reactionUntil > world.time && person.reaction && person.id !== selectedId)
      .map(person => {
        const position = this.positions.get(person.id) ?? person;
        const screen = this.toScreen(position.x, position.z, 1.75);
        return { id: person.id, screen, distance: Math.hypot(screen.x - this.width / 2, screen.y - this.height / 2) };
      })
      .filter(({ screen }) => screen.x >= 0 && screen.x <= this.width && screen.y >= 0 && screen.y <= this.height)
      .sort((a, b) => a.distance - b.distance);
    const reactions: typeof candidates = [];
    const separation = 25 * this.zoom * this.baseScale;
    for (const candidate of candidates) {
      if (reactions.some(({ screen }) => Math.hypot(screen.x - candidate.screen.x, screen.y - candidate.screen.y) < separation)) continue;
      reactions.push(candidate);
      if (reactions.length >= 4) break;
    }
    this.visibleReactions = new Set(reactions.map(person => person.id));
    if (selectedId) this.visibleReactions.add(selectedId);
    this.draw(world);
  }

  /** Explicit opt-in only. An absent/invalid pack leaves the existing drawing in place. */
  async loadAtlas(metadataUrl: string): Promise<boolean> {
    const generation = ++this.atlasGeneration;
    try {
      const metadata = new URL(metadataUrl, document.baseURI);
      if (metadata.origin !== location.origin) throw new Error('素材は同一配信元で指定してください');
      const response = await fetch(metadata);
      if (!response.ok) throw new Error('素材情報を取得できません');
      const atlas = parseSceneAtlas(await response.json());
      if (!atlas) throw new Error('素材情報の矩形・アンカー・フレーム定義が不正です');
      const imageUrl = new URL(atlas.image, metadata);
      if (imageUrl.origin !== metadata.origin) throw new Error('素材画像の配信元が一致しません');
      const image = new Image();
      image.src = imageUrl.href;
      await image.decode();
      if (image.naturalWidth !== atlas.width || image.naturalHeight !== atlas.height) throw new Error('素材画像の寸法が一致しません');
      if (generation !== this.atlasGeneration) return false;
      this.atlas = atlas; this.atlasImage = image; this.missingClips.clear(); this.atlasReason = '';
      this.equipmentClips.clear(); this.seatClips.clear();
      return true;
    } catch (error) {
      if (generation === this.atlasGeneration) this.atlasReason = error instanceof Error ? error.message : '素材を読み込めません';
      return false;
    }
  }

  getAtlasStatus(): { ready: boolean; reason: string; missingClips: string[] } {
    return { ready: !!this.atlas, reason: this.atlasReason, missingClips: [...this.missingClips] };
  }

  getViewMode(): 'overview' | 'close' | 'custom' { return this.viewMode; }

  private overviewZoom(): number {
    const bounds = this.canvas.getBoundingClientRect();
    // Reserve a control strip; the fixed 30/13/27 projection remains untouched.
    return Math.max(.15, Math.min((bounds.width - 24) / 880, (bounds.height - 76) / 470));
  }

  setPlacementPreview(preview: PlacementPreview | null): void {
    if (preview && !this.preview) this.finishCinematic(false);
    this.preview = preview;
  }
  setCinematicEnabled(enabled: boolean): void {
    this.cinemaEnabled = enabled;
    if (!enabled) this.skipCinematic();
  }
  getCinematicActive(): boolean { return this.cinema !== null; }
  cinematicSpeed(speed: number): number { return this.cinema && this.cinema.priority >= 6 ? Math.min(speed, 1.25) : speed; }
  setCinematicIntro(seconds: number): void {
    if (!this.cinemaEnabled || this.reducedMotion || !Number.isFinite(seconds)) return;
    this.cinemaIntroUntil = seconds > 0 ? performance.now() + clamp(seconds, 0, 2.5) * 1000 : 0;
  }
  skipCinematic(): void { this.pendingCinema = null; this.cinemaIntroUntil = 0; this.finishCinematic(true); }
  private finishCinematic(restore: boolean): void {
    const camera = this.cinema;
    if (!camera) return;
    this.cinema = null;
    this.cameraPauseUntil = (this.world?.time ?? 0) + 5;
    if (!restore) {
      this.pendingCinema = null;
      this.cinemaIntroUntil = 0;
      this.targetCentre = { ...this.centre };
      this.targetZoom = this.zoom;
      this.viewMode = 'custom';
      return;
    }
    this.viewMode = camera.previous.mode;
    this.targetZoom = this.viewMode === 'overview' ? this.overviewZoom() : camera.previous.zoom;
    this.targetCentre = { ...camera.previous.centre };
  }

  // ===== SECTION: Bounded special-event camera =====
  private updateCinematic(world: World, elapsed: number): void {
    if (world.paused || world.phase === 'finished') {
      if (world.phase === 'finished') this.finishCinematic(true);
      return;
    }
    const eligible = world.incidents.filter(event => event.special && event.special.stage !== 'omen'
      && event.status === 'active' && !this.knownSpecials.has(event.id));
    const priority = (event: Incident) => {
      const kind = event.special?.kind;
      return kind === 'brawl' ? 8 : incidentLevel(event) >= 5 ? 7 : kind === 'duel' ? 6 : incidentLevel(event);
    };
    const pending = this.pendingCinema;
    this.pendingCinema = null;
    const queued = pending && pending.until > world.time
      ? world.incidents.find(event => event.id === pending.id && event.status === 'active') : undefined;
    if (queued) eligible.push(queued);
    const candidate = eligible.sort((a, b) => priority(b) - priority(a) || b.time - a.time)[0];
    // Requests expire on presentation; each event is considered once.
    for (const event of eligible) this.knownSpecials.add(event.id);
    if (this.knownSpecials.size > 512) this.knownSpecials = new Set([...this.knownSpecials].slice(-320));
    if (candidate && priority(candidate) >= 3 && this.cinemaEnabled && !this.reducedMotion
      && !this.preview && !this.pointer && (this.cinema ? priority(candidate) > this.cinema.priority : world.time >= this.cameraPauseUntil)) {
      const kind = candidate.special?.kind;
      this.cinema = {
        incidentId: candidate.id, elapsed: 0, duration: kind === 'brawl' ? 6 : kind === 'duel' ? 4.5 : 3.4,
        priority: priority(candidate),
        previous: this.cinema?.previous ?? { centre: {...this.targetCentre}, zoom: this.targetZoom, mode: this.viewMode },
      };
      this.viewMode = 'custom';
    } else if (candidate && (this.cinema || pending?.id === candidate.id) && this.cinemaEnabled && !this.reducedMotion && !this.preview
      && priority(candidate) >= 6) {
      // Allow just one high-priority request to wait briefly for the current scene.
      this.pendingCinema = { id: candidate.id, until: pending?.id === candidate.id ? pending.until : world.time + 12 };
    }
    const camera = this.cinema;
    if (!camera) return;
    if (performance.now() < this.cinemaIntroUntil) return;
    camera.elapsed += elapsed;
    const event = world.incidents.find(value => value.id === camera.incidentId);
    if (!event || (event.status === 'resolved' && camera.elapsed >= 2.3) || camera.elapsed >= camera.duration) {
      this.finishCinematic(true);
      return;
    }
    if (camera.elapsed < .35) return;
    const special = event.special;
    const identities = new Set(special?.contestants?.length ? special.contestants : event.participants.slice(0, 12));
    const points: Vec[] = world.passengers.filter(person => identities.has(person.id)).map(person => this.positions.get(person.id) ?? person);
    if (special?.kind === 'brawl' || incidentLevel(event) >= 5) {
      const sites = Object.values(event.exposures ?? {}).sort((a, b) => a.x - b.x);
      if (sites[0]) points.push(sites[0]);
      if (sites.length > 1) points.push(sites[sites.length - 1]);
    }
    if (!points.length) points.push(event.point);
    const xMin = Math.min(...points.map(point => point.x + point.z));
    const xMax = Math.max(...points.map(point => point.x + point.z));
    const yMin = Math.min(...points.map(point => point.x - point.z));
    const yMax = Math.max(...points.map(point => point.x - point.z));
    const a = (xMin + xMax) / 2, b = (yMin + yMax) / 2;
    this.targetCentre = { x: clamp((a + b) / 2, -12, 12), z: clamp((a - b) / 2, -HALF_WIDTH, HALF_WIDTH) };
    this.targetZoom = clamp(Math.min(Math.max(camera.previous.zoom * 1.55, 1.05),
      this.width / this.baseScale / ((xMax - xMin) * UNIT_X + (special?.kind === 'brawl' ? 176 : 138)),
      this.height / this.baseScale / ((yMax - yMin) * UNIT_Y + (special?.kind === 'brawl' ? 136 : 112))), .15, 3);
  }

  /** Factor based zoom around a screen anchor (the viewport centre by default). */
  zoomBy(factor: number, anchor: ScreenPoint = { x: this.width / 2, y: this.height / 2 }): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    this.finishCinematic(false);
    const before = this.unproject(anchor);
    this.zoom = this.targetZoom = clamp(this.targetZoom * factor, .15, 4);
    const after = this.unproject(anchor);
    this.centre.x += before.x - after.x;
    this.centre.z += before.z - after.z;
    this.targetCentre = { ...this.centre };
    this.viewMode = 'custom';
    this.options.onViewChange?.();
  }

  focus(point: Vec, manual = true): void {
    if (manual) this.finishCinematic(false);
    this.targetCentre = { x: clamp(point.x, -12, 12), z: clamp(point.z, -HALF_WIDTH, HALF_WIDTH) };
  }

  resetView(overview = false): void {
    this.finishCinematic(false);
    this.viewMode = overview ? 'overview' : 'close';
    // Close observation retains the chosen area; only the explicit overview recentres.
    if (overview) this.targetCentre = { x: 0, z: 0 };
    else if (this.selectedId && this.world) {
      const person = this.world.passengers.find(person => person.id === this.selectedId);
      if (person) this.focus(person);
    }
    this.targetZoom = overview ? this.overviewZoom() : 1.25;
    this.options.onViewChange?.();
  }

  hitTest(clientX: number, clientY: number): Hit | null {
    if (!this.world) return null;
    const screen = this.localPoint(clientX, clientY);
    const point = this.unproject(screen);
    const items = [...this.world.passengers].sort((a, b) => (b.x - b.z) - (a.x - a.z));
    for (const person of items) {
      const visual = this.positions.get(person.id) ?? person;
      const foot = this.toScreen(visual.x, visual.z);
      const scale = this.scale;
      const bounds = this.personBounds(person);
      const top = bounds.height;
      if (Math.abs(screen.x - foot.x) <= bounds.halfWidth * scale && screen.y >= foot.y - top * scale && screen.y <= foot.y + 5 * scale) {
        return { point: { x: person.x, z: person.z }, passengerId: person.id };
      }
    }
    if (Math.abs(point.x) > CAR_LENGTH / 2 || Math.abs(point.z) > CAR_WIDTH / 2) return null;
    return { point };
  }

  destroy(): void {
    this.atlasGeneration++; this.atlas = null; this.atlasImage = null;
    this.animations.clear(); this.positions.clear(); this.objects.clear(); this.missingClips.clear();
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointerdown', this.pointerDown);
    this.canvas.removeEventListener('pointermove', this.pointerMove);
    this.canvas.removeEventListener('pointerup', this.pointerUp);
    this.canvas.removeEventListener('pointercancel', this.pointerCancel);
    this.canvas.removeEventListener('wheel', this.wheel);
    this.canvas.removeEventListener('pointerleave', this.pointerLeave);
  }

  private get scale(): number { return this.baseScale * this.zoom; }

  private project(x: number, z: number, height = 0): ScreenPoint {
    return { x: Math.round((x + z) * UNIT_X), y: Math.round((x - z) * UNIT_Y - height * UNIT_H) };
  }

  private toScreen(x: number, z: number, height = 0): ScreenPoint {
    const point = this.project(x, z, height);
    const centre = { x: (this.centre.x + this.centre.z) * UNIT_X, y: (this.centre.x - this.centre.z) * UNIT_Y };
    return {
      x: (point.x - centre.x) * this.scale + this.width / 2,
      y: (point.y - centre.y) * this.scale + this.height / 2 + 18 * this.scale,
    };
  }

  private unproject(screen: ScreenPoint): Vec {
    const centre = { x: (this.centre.x + this.centre.z) * UNIT_X, y: (this.centre.x - this.centre.z) * UNIT_Y };
    const x = ((screen.x - this.width / 2) / this.scale + centre.x) / UNIT_X;
    const y = ((screen.y - this.height / 2 - 18 * this.scale) / this.scale + centre.y) / UNIT_Y;
    return { x: (x + y) / 2, z: (x - y) / 2 };
  }

  private localPoint(clientX: number, clientY: number): ScreenPoint {
    const rect = this.canvas.getBoundingClientRect();
    return { x: (clientX - rect.left) * this.width / rect.width, y: (clientY - rect.top) * this.height / rect.height };
  }

  private updatePositions(world: World, elapsed: number, visualElapsed: number): void {
    const ids = new Set<string>();
    for (const person of world.passengers) {
      ids.add(person.id);
      let position = this.positions.get(person.id);
      if (!position || Math.hypot(position.x - person.x, position.z - person.z) > 2) {
        position = { x: person.x, z: person.z, targetX: person.x, targetZ: person.z, moved: false, lastMovedAt: -Infinity };
        this.positions.set(person.id, position);
      }
      if (Math.hypot(position.targetX - person.x, position.targetZ - person.z) > .001) position.lastMovedAt = this.animationTime;
      position.targetX = person.x;
      position.targetZ = person.z;
      // Bridge the model's 100ms substeps; interpolation settling must not restart walking every few render frames.
      position.moved = this.animationTime - position.lastMovedAt < .24;
      const follow = world.paused ? 1 : 1 - Math.exp(-elapsed * 23);
      position.x += (position.targetX - position.x) * follow;
      position.z += (position.targetZ - position.z) * follow;
      const pose = this.animations.update(person, ['walking', 'boarding', 'exiting'].includes(person.state) && position.moved, visualElapsed, world.paused || world.phase === 'finished', this.reducedMotion);
      const cue = person.cue && person.cue.until > world.time && (this.reducedMotion || this.cartoon.cueReady(person.id)) ? person.cue : undefined;
      pose.cue = cue?.kind ?? this.cartoon.exposureGesture(person.id);
      pose.headTurn = cue ? headTurnToward(pose, position, cue.target) : 0;
      pose.cartoonPhase = cue && !this.reducedMotion ? this.cartoon.gesturePhase(person.id) : undefined;
    }
    for (const id of this.positions.keys()) if (!ids.has(id)) this.positions.delete(id);
    this.animations.retain(ids);
  }

  private updateAuras(world: World): void {
    this.auraContestants.clear();
    for (const event of world.incidents) {
      if (event.status !== 'active' || !event.special || event.special.stage === 'omen') continue;
      for (const id of event.special.contestants ?? event.affectedIds ?? event.participants) this.auraContestants.add(id);
    }
    const present = new Set<string>();
    for (const rider of world.passengers) {
      present.add(rider.id);
      const training = rider.training;
      const signature = training ? `${training.level}/${training.talent ?? ''}/${Number(!!rider.awakened)}` : '1';
      const before = this.auraTraining.get(rider.id);
      if (before !== undefined && before !== signature && training && (rider.awakened || !before.startsWith(`${training.level}/${training.talent ?? ''}/`))) {
        this.auraSurges.set(rider.id, this.auraTime);
      }
      this.auraTraining.set(rider.id, signature);
    }
    for (const id of this.auraTraining.keys()) if (!present.has(id)) this.auraTraining.delete(id);
    for (const [id, at] of this.auraSurges) if (!present.has(id) || this.auraTime - at >= .92) this.auraSurges.delete(id);
  }

  private polygon(points: ScreenPoint[], fill: string, outline?: string): void {
    const ctx = this.ctx;
    ctx.beginPath();
    points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (outline) { ctx.strokeStyle = outline; ctx.lineWidth = 1; ctx.stroke(); }
  }

  private plane(x0: number, z0: number, x1: number, z1: number, height: number, fill: string): void {
    this.polygon([
      this.project(x0, z0, height), this.project(x1, z0, height),
      this.project(x1, z1, height), this.project(x0, z1, height),
    ], fill);
  }

  private block(x0: number, z0: number, x1: number, z1: number, bottom: number, top: number, colors: [string, string, string]): void {
    const p = (x: number, z: number, h: number) => this.project(x, z, h);
    this.polygon([p(x0, z0, bottom), p(x1, z0, bottom), p(x1, z0, top), p(x0, z0, top)], colors[1]);
    this.polygon([p(x1, z0, bottom), p(x1, z1, bottom), p(x1, z1, top), p(x1, z0, top)], colors[2]);
    this.polygon([p(x0, z0, top), p(x1, z0, top), p(x1, z1, top), p(x0, z1, top)], colors[0]);
  }

  private line(points: ScreenPoint[], color: string, width = 1): void {
    const ctx = this.ctx;
    ctx.beginPath();
    points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'miter';
    ctx.stroke();
  }

  private draw(world: World): void {
    beginCharacterFrame();
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // The backdrop repeats at native device pixels and never moves with the camera.
    if (!this.backdrop) {
      const patternTile = document.createElement('canvas');
      patternTile.width = 32; patternTile.height = 64;
      const base = patternTile.getContext('2d')!;
      base.fillStyle = '#141f28'; base.fillRect(0, 0, 32, 64);
      base.fillStyle = '#1b2932'; base.fillRect(0, 0, 1, 1); base.fillRect(16, 32, 1, 1);
      this.backdrop = ctx.createPattern(patternTile, 'repeat') ?? undefined;
    }
    ctx.fillStyle = this.backdrop ?? '#141f28';
    ctx.fillRect(0, 0, this.width, this.height);
    if (!this.backdrop) {
      ctx.fillStyle = '#1b2932';
      for (let y = 0; y < this.height; y += 32) for (let x = (y / 32 % 2) * 16; x < this.width; x += 32) ctx.fillRect(x, y, 1, 1);
    }
    const centre = { x: (this.centre.x + this.centre.z) * UNIT_X, y: (this.centre.x - this.centre.z) * UNIT_Y };
    ctx.save();
    const shake = this.reducedMotion || this.pointer || this.preview ? 0 : this.cartoon.impactShake();
    const scale = this.scale;
    const offsetX = this.width / 2 - centre.x * scale + shake * scale;
    const offsetY = this.height / 2 + (18 - centre.y + Math.round(shake / 2)) * scale;
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);
    this.worldView = { minX: -offsetX / scale, maxX: (this.width - offsetX) / scale,
      minY: -offsetY / scale, maxY: (this.height - offsetY) / scale };
    this.drawCarFoundation(world);
    this.drawFarWall(world);
    this.drawEnvironment(world);
    const depth = this.depthGeometry(world.seats);
    const items: DrawItem[] = depth.leading.slice();
    for (const object of this.objects.values()) {
      const opacity = object.alpha * object.fade;
      if (opacity === 0) continue;
      items.push({ depth: object.x - object.z + (object.kind === 'puddle' ? -.04 : 0),
        draw: () => this.drawObject(object.kind, object, opacity, object.angle) });
    }
    for (const person of world.passengers) {
      const position = this.positions.get(person.id) ?? person;
      items.push({ depth: position.x - position.z, draw: () => this.drawPerson(person, position, world) });
    }
    items.push(...depth.trailing);
    items.sort((a, b) => a.depth - b.depth);
    items.forEach(item => item.draw());
    this.drawDoorEdges(world);
    const people = new Map(world.passengers.map(person => [person.id, person]));
    this.cartoon.render(this.ctx, world, this.reducedMotion, (point, h) => this.project(point.x, point.z, h), id => {
      const person = people.get(id);
      return person ? {point: this.positions.get(id) ?? person, height: this.personBounds(person).height} : undefined;
    });
    for (const [id, at] of this.auraSurges) {
      const rider = people.get(id);
      if (!rider) continue;
      const position = this.positions.get(id) ?? rider;
      const phase = (this.auraTime - at) / .92;
      const frame = this.reducedMotion ? 2 : Math.min(5, Math.floor(phase * 6));
      const point = this.project(position.x, position.z, 1.1);
      const level = rider.training?.level ?? 2;
      if (this.reducedMotion) drawCartoonMark(ctx, 'star', point.x, point.y - 21, 2, .74);
      else {
        if (phase >= .12) drawCartoonMark(ctx, 'burst', point.x, point.y, frame, .75 + level * .19);
        drawCartoonMark(ctx, 'smoke', point.x, point.y + 21, frame, .95 + level * .12);
        if (phase >= .3) drawCartoonMark(ctx, 'orbit', point.x, point.y - 17, frame, .84 + level * .09);
      }
    }
    this.drawSelection(world);
    ctx.restore();
  }

  // Only occupancy changes in place; a new or migrated world supplies a new seat array.
  private depthGeometry(seats: Seat[]): NonNullable<TrainScene['staticDepth']> {
    if (this.staticDepth?.seats === seats) return this.staticDepth;
    const leading: DrawItem[] = [];
    for (const run of seatRuns(seats)) for (const seat of run) {
      leading.push({ depth: run[0].x - seat.z - 0.05, draw: () => this.drawSeat(seat, 'base', run) });
      const backZ = Math.sign(seat.z) * (HALF_WIDTH - 0.12);
      leading.push({ depth: seat.x - backZ, draw: () => this.drawSeat(seat, 'back', run) });
      if (seat.z < 0) for (const side of [-1, 1]) {
        if (!seats.some(other => other.z === seat.z && Math.abs(other.x - seat.x - side * .8) < .01))
          leading.push({ depth: seat.x + side * .4 - seat.z + SEAT_HALF_DEPTH, draw: () => this.drawSeatEnd(seat, side) });
      }
    }
    const trailing: DrawItem[] = [];
    for (const x of [-10.45, -7.55, -4.45, -1.55, 1.55, 4.45, 7.55, 10.45]) {
      trailing.push({ depth: x + AISLE_EDGE, draw: () => this.drawPole(x, -AISLE_EDGE) });
      trailing.push({ depth: x - AISLE_EDGE, draw: () => this.drawPole(x, AISLE_EDGE) });
    }
    for (const x of [-11.5, -6, 0, 6, 11.5]) trailing.push({ depth: x + HALF_WIDTH + 0.1, draw: () => this.drawCutRail(x) });
    return this.staticDepth = { seats, leading, trailing };
  }

  private updateObjects(world: World, elapsed: number): void {
    const live = new Set<string>();
    const easing = this.reducedMotion || world.paused ? 1 : 1 - Math.exp(-elapsed * 14);
    for (const item of world.items ?? []) {
      if (itemDefinition(item.kind).category !== 'placed' && item.kind !== 'air') continue;
      live.add(item.id);
      const visual = this.objects.get(item.id) ?? { x: item.x, z: item.z, kind: item.kind, angle: 0, alpha: 1, fade: 1 };
      const dx = (item.x - visual.x) * easing, dz = (item.z - visual.z) * easing;
      visual.x += dx;
      visual.z += dz;
      if (!this.reducedMotion) visual.angle = (visual.angle + dx * 22 + dz * 22) % (Math.PI * 2);
      visual.alpha = clamp((item.expiresAt - world.time) * 2, 0, 1);
      visual.fade = 1;
      this.objects.set(item.id, visual);
    }
    for (const [id, visual] of this.objects) {
      if (live.has(id)) continue;
      visual.fade -= this.reducedMotion ? 1 : elapsed * 4;
      if (visual.fade <= 0) this.objects.delete(id);
    }
  }

  // ===== SECTION: Floor-projected prop rendering =====
  private drawObject(kind: string, point: Vec, alpha: number, rotation = 0): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    const x = point.x, z = point.z;
    const at = (dx: number, dz: number, h = .04) => this.project(x + dx, z + dz, h);
    if (kind === 'puddle') {
      const border = [[-.43, -.11], [-.28, -.24], [.03, -.2], [.27, -.14], [.44, -.01], [.35, .15], [.14, .23], [-.12, .16], [-.31, .19]];
      this.polygon(border.map(([dx, dz]) => at(dx, dz)), '#5c8490', '#425f6e');
      this.line([at(-.26, -.12), at(-.12, -.16), at(.07, -.12)], '#bfe8e3', 1);
      this.line([at(.04,.12), at(.22,.1), at(.3,.025)], '#90bfc7', 1);
    } else if (kind === 'luggage') {
      this.block(x-.23,z-.16,x+.2,z+.15,.03,.31,['#9a7663','#65515a','#4a414c']);
      this.block(x-.13,z-.08,x+.1,z+.17,.27,.48,['#c3a87b','#897151','#695543']);
      this.line([at(-.025,.08,.48),at(-.025,.08,.56),at(.075,.08,.56),at(.075,.08,.48)],'#302e33',1.3);
    } else if (kind === 'can' || kind === 'bottle') {
      const direction = {x: Math.cos(rotation), z: Math.sin(rotation)};
      const p = (along: number, side: number, h: number) => at(
        direction.x * along - direction.z * side, direction.z * along + direction.x * side, h);
      const length = kind === 'can' ? .17 : .24;
      const body = kind === 'can' ? '#ca7c66' : '#7da9b5';
      this.polygon([p(-length,-.07,.04),p(length,-.07,.04),p(length,.07,.04),p(-length,.07,.04)],'#7d8073');
      this.polygon([p(-length,-.065,.08),p(length,-.065,.08),p(length,.065,.13),p(-length,.065,.13)],body, '#536575');
      this.line([p(-length+.03,.06,.13),p(length-.035,.06,.13)],'#e3d9bf',1.25);
      this.line([p(length,-.065,.08),p(length,.065,.13)],kind==='can'?'#cec9c1':'#5b7885',2);
      if (kind === 'bottle') {
        this.line([p(-.06,-.065,.08),p(-.06,.065,.13)], '#bce0a6', 2.2);
        this.line([p(length,0,.115),p(length+.055,0,.115)], '#e7e0cc', 1.5);
      }
    } else if (kind === 'air') {
      const phase = this.reducedMotion ? 0 : Math.sin(this.animationTime * 1.6) * .06;
      const edge = clamp(z + .4, -HALF_WIDTH, HALF_WIDTH) - z;
      ctx.globalAlpha *= .6;
      for (const dx of [-.55, 0, .55]) {
        this.line([at(dx-.21,0,.08),at(dx+.12,edge*.4,.08),at(dx+.2+phase,edge,.08)],'#80b0b7',1.1);
      }
    } else {
      const color = kind === 'marker' ? '#d7b76d' : '#bd999b';
      this.polygon([at(-.18,0),at(0,-.14),at(.18,0),at(0,.14)],'#61777c',color);
      if (kind === 'marker') this.line([at(-.08,0,.055),at(.09,0,.055),at(.02,-.05,.055)], color, 1.15);
      else this.line([at(0,-.055,.06),at(0,.055,.06)], color, 1.15);
    }
    ctx.restore();
  }

  private drawCarFoundation(world: World): void {
    // Visible skirt and end faces give the cutaway physical thickness.
    this.block(-12.25, -HALF_WIDTH - 0.22, 12.25, HALF_WIDTH + 0.22, -0.5, -0.15, ['#4b626a', '#34454f', '#25353f']);
    this.block(-12.12, -HALF_WIDTH - 0.1, 12.12, HALF_WIDTH + 0.1, -0.15, 0, ['#d5d6c6', '#818d8c', '#657579']);
    this.plane(-12, -HALF_WIDTH, 12, HALF_WIDTH, 0.01, FLOOR);
    this.drawAtlasFloor();
    // Long linoleum strips, subtle wear, and seat shadows are spatial materials, not cells.
    for (let x = -12; x < 12; x += 2) this.plane(x, -HALF_WIDTH, x + 0.035, HALF_WIDTH, 0.015, '#acb09f');
    this.plane(-12, -AISLE_EDGE, 12, AISLE_EDGE, 0.02, '#c4c3ae');
    this.plane(-12, -AISLE_EDGE, 12, -AISLE_EDGE + 0.08, 0.025, '#b1b29e');
    this.plane(-12, AISLE_EDGE - 0.08, 12, AISLE_EDGE, 0.025, '#d2d0b9');
    for (const seat of world.seats) this.plane(seat.x - 0.38, seat.z - 0.34, seat.x + 0.45, seat.z + 0.4, 0.03, '#9caa9e');
    for (const door of DOORS) {
      this.plane(door.x - 0.8, -HALF_WIDTH, door.x + 0.8, -HALF_WIDTH + 0.5, 0.04, '#e0cf91');
      for (let offset = -0.7; offset < 0.8; offset += 0.2) this.plane(door.x + offset, -HALF_WIDTH + 0.09, door.x + offset + 0.08, -HALF_WIDTH + 0.28, 0.045, '#a59260');
      if (world.phase === 'boarding') this.plane(door.x - 0.8, -HALF_WIDTH - 1.4, door.x + 0.8, -HALF_WIDTH - 0.2, -0.07, '#5f6b6d');
    }
    this.line([this.project(-12, -HALF_WIDTH), this.project(12, -HALF_WIDTH)], '#e7e0bf', 2);
  }

  private drawFarWall(world: World): void {
    const ctx = this.ctx;
    this.block(-12.15, HALF_WIDTH - 0.07, 12.15, HALF_WIDTH + 0.1, 0, 2.85, ['#e1e0ca', '#9baeb1', '#81979f']);
    for (let bay = 0; bay < 5; bay++) {
      const centre = [-11.3, -6, 0, 6, 11.3][bay];
      const halfWidth = bay === 0 || bay === 4 ? 0.5 : 1.9;
      if (this.drawAtlasWindow(centre, halfWidth, world)) continue;
      const x0 = centre - halfWidth;
      const x1 = centre + halfWidth;
      const pane = [this.project(x0, HALF_WIDTH - 0.1, 1.18), this.project(x1, HALF_WIDTH - 0.1, 1.18), this.project(x1, HALF_WIDTH - 0.1, 2.58), this.project(x0, HALF_WIDTH - 0.1, 2.58)];
      this.polygon(pane, '#87b3c4', '#5c7d88');
      ctx.save();
      ctx.beginPath();
      pane.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.closePath(); ctx.clip();
      // The outside scene lives on the wall plane, preserving its slanted baseline.
      const wallRect = (left: number, right: number, bottom: number, top: number, color: string) => {
        this.polygon([
          this.project(left, HALF_WIDTH - 0.1, bottom), this.project(right, HALF_WIDTH - 0.1, bottom),
          this.project(right, HALF_WIDTH - 0.1, top), this.project(left, HALF_WIDTH - 0.1, top),
        ], color);
      };
      wallRect(x0, x1, 1.18, 1.46, '#728f95');
      const scroll = this.sceneryScroll;
      for (let i = 0; i < 18; i++) {
        const buildingX = x0 + ((i * 0.8 - scroll) % 14.4 + 14.4) % 14.4 - 0.75;
        const buildingTop = 1.55 + (i * 17 % 11) * 0.065;
        wallRect(buildingX, buildingX + 0.62, 1.15, buildingTop, i % 3 ? '#557e92' : '#698c9d');
        wallRect(buildingX, buildingX + 0.07, 1.15, buildingTop, '#426c82');
        wallRect(buildingX - 0.03, buildingX + 0.65, buildingTop, buildingTop + 0.045, '#b2c1b6');
        for (let row = 0; row < 4; row++) {
          const windowHeight = 1.3 + row * 0.2;
          if (windowHeight + 0.06 >= buildingTop) break;
          for (const column of [0.14, 0.4]) wallRect(buildingX + column, buildingX + column + 0.09, windowHeight, windowHeight + 0.06, '#e5d4a9');
        }
      }
      ctx.globalAlpha = 0.2;
      wallRect(x0 + (x1 - x0) * 0.24, x0 + (x1 - x0) * 0.24 + 0.08, 1.18, 2.58, '#d6ece3');
      ctx.globalAlpha = 1;
      ctx.restore();
      this.line([...pane, pane[0]], '#547783', 1);
      this.line([this.project(x0, HALF_WIDTH - 0.12, 1.13), this.project(x1, HALF_WIDTH - 0.12, 1.13)], '#d9d7c4', 2);
    }
    for (const door of DOORS) {
      if (this.drawAtlasEquipment('door', door.x, HALF_WIDTH - .12)) continue;
      const x0 = door.x - 0.82;
      const x1 = door.x + 0.82;
      this.polygon([this.project(x0, HALF_WIDTH - 0.13, 0.05), this.project(x1, HALF_WIDTH - 0.13, 0.05), this.project(x1, HALF_WIDTH - 0.13, 2.58), this.project(x0, HALF_WIDTH - 0.13, 2.58)], '#b6c4c2', '#718991');
      this.line([this.project(door.x, HALF_WIDTH - 0.16, 0.1), this.project(door.x, HALF_WIDTH - 0.16, 2.55)], '#718891');
      for (const side of [-1, 1]) {
        const a = door.x + side * 0.09;
        const b = door.x + side * 0.59;
        this.polygon([this.project(a, HALF_WIDTH - 0.18, 1.3), this.project(b, HALF_WIDTH - 0.18, 1.3), this.project(b, HALF_WIDTH - 0.18, 2.2), this.project(a, HALF_WIDTH - 0.18, 2.2)], '#46616e', '#899d9e');
      }
      const sign = this.project(door.x, HALF_WIDTH - 0.2, 2.7);
      ctx.fillStyle = '#254956'; ctx.fillRect(sign.x - 10, sign.y - 4, 20, 5);
      ctx.fillStyle = '#c1d8bb'; ctx.fillRect(sign.x - 7, sign.y - 3, 7, 2);
    }
    // End bulkhead is also cut low enough to preserve sight lines into the car.
    this.block(-12.1, -HALF_WIDTH, -11.94, HALF_WIDTH + 0.05, 0, 1.35, ['#e2dfc9', '#adb9b4', '#80969a']);
    this.block(11.96, -HALF_WIDTH, 12.12, HALF_WIDTH + 0.05, 0, 0.6, ['#d8dac7', '#8da3a5', '#73888e']);
  }

  private drawEnvironment(world: World): void {
    this.ctx.save();
    this.ctx.beginPath();
    [this.project(-12, -HALF_WIDTH), this.project(12, -HALF_WIDTH), this.project(12, HALF_WIDTH), this.project(-12, HALF_WIDTH)].forEach((point, index) => index ? this.ctx.lineTo(point.x, point.y) : this.ctx.moveTo(point.x, point.y));
    this.ctx.closePath();
    this.ctx.clip();
    for (const field of world.fields) {
      const progress = clamp((field.expiresAt - world.time) / Math.max(1, field.expiresAt - field.startsAt), 0, 1);
      const color = field.tool === 'draft' ? '#91afa3' : field.tool === 'guide' ? '#d2bd7e' : field.tool === 'attention' ? '#8fb9d7' : '#b88a75';
      this.ctx.save();
      this.ctx.globalAlpha = 0.08 + progress * 0.07;
      const radius = Math.min(field.radius, 3.5);
      this.polygon([
        this.project(field.x - radius, field.z), this.project(field.x, field.z - radius),
        this.project(field.x + radius, field.z), this.project(field.x, field.z + radius),
      ], color);
      this.ctx.restore();
    }
    // Only density immediately under a person warms the floor, keeping the car legible.
    for (const person of world.passengers) {
      if (person.stress < 50) continue;
      this.ctx.save(); this.ctx.globalAlpha = Math.min(0.11, (person.stress - 50) / 450);
      this.plane(person.x - 0.38, person.z - 0.35, person.x + 0.38, person.z + 0.35, 0.05, '#b27753');
      this.ctx.restore();
    }
    this.ctx.restore();
  }

  private drawSeat(seat: Seat, part: 'base' | 'back', run: Seat[]): void {
    const north = seat.z > 0;
    const colors: [string, string, string] = seat.priority ? ['#c59b56', '#936f3d', '#755a36'] : ['#547f95', '#35566e', '#30485d'];
    const x0 = seat.x - 0.36;
    const x1 = seat.x + 0.36;
    const z0 = seat.z - SEAT_HALF_DEPTH;
    const z1 = seat.z + SEAT_HALF_DEPTH;
    if (this.drawAtlasSeat(seat, part, run)) return;
    if (part === 'base') {
      this.block(x0 + 0.07, z0 + 0.06, x1 - 0.06, z1 - 0.06, 0, SEAT_TOP - .12, ['#728b8c', '#627777', '#485e64']);
      this.block(x0, z0, x1, z1, SEAT_TOP - .12, SEAT_TOP, colors);
      this.line([this.project(x0 + 0.05, north ? z0 + 0.05 : z1 - 0.05, SEAT_TOP + .01), this.project(x1 - 0.05, north ? z0 + 0.05 : z1 - 0.05, SEAT_TOP + .01)], seat.priority ? '#e6c47b' : '#7aa3b3');
      return;
    }
    const back = Math.sign(seat.z) * (HALF_WIDTH - 0.12);
    // The near bench's opaque rear shell occludes a seated body below its head.
    this.block(x0, back - 0.07, x1, back + 0.07, 0, BACK_TOP, colors);
    this.line([this.project(x0 + 0.05, back, BACK_TOP + .01), this.project(x1 - 0.05, back, BACK_TOP + .01)], seat.priority ? '#e6c47b' : '#7aa3b3');
    if (seat.end) {
      const x = seat.x + (seat.x > 0 ? 0.42 : -0.42);
      this.line([this.project(x, z0, SEAT_TOP), this.project(x, z0, 1.75), this.project(x, z1, 1.75), this.project(x, z1, SEAT_TOP)], '#c4cdc5', 2);
    }
  }

  private drawSeatEnd(seat: Seat, side: number): void {
    const clip = this.atlas?.animations.find(animation => animation.kind === 'seat' && animation.direction === 'south'
      && animation.motion === (side < 0 ? 'end-left' : 'end-right') && animation.variant === (seat.priority ? 'priority' : 'standard'));
    if (!clip?.wallPlane) return;
    const x = seat.x + side * .4;
    this.drawAtlasSurface(clip, this.surface([
      this.project(x, seat.z + SEAT_HALF_DEPTH, 0),
      this.project(x, seat.z - SEAT_HALF_DEPTH, 0),
      this.project(x, seat.z + SEAT_HALF_DEPTH, 1.1),
    ]));
  }

  private drawPole(x: number, z: number): void {
    const pole = this.drawAtlasEquipment('pole', x, z);
    const sourceStrap = this.drawAtlasEquipment('strap', x + .5, z, 1.8, this.world?.phase === 'running' ? 'sway' : 'idle');
    if (sourceStrap) this.line([this.project(x, z, 2.7), this.project(x + .5, z, 2.7)], '#849d9e');
    if (pole && sourceStrap) return;
    const floor = this.project(x, z, 0.08);
    const top = this.project(x, z, 2.7);
    if (!pole) {
      this.ctx.fillStyle = '#82999b'; this.ctx.fillRect(floor.x - 2, floor.y - 1, 5, 2);
      this.line([floor, top], '#3d5c68', 3);
      this.line([{ x: floor.x, y: floor.y - 1 }, { x: top.x, y: top.y }], '#d2d9cd', 1);
    }
    if (sourceStrap) return;
    const strap = this.project(x + 0.5, z, 2.38);
    this.line([top, { x: strap.x, y: top.y + 6 }, strap], '#849d9e');
    this.line([{ x: strap.x - 3, y: strap.y }, { x: strap.x + 3, y: strap.y }, { x: strap.x + 3, y: strap.y + 5 }, { x: strap.x - 3, y: strap.y + 5 }, { x: strap.x - 3, y: strap.y }], '#dddcc9');
  }

  private drawCutRail(x: number): void {
    this.block(x - 0.12, -HALF_WIDTH - 0.09, x + 0.12, -HALF_WIDTH + 0.05, 0, 0.62, ['#c3ccbf', '#83999a', '#697e86']);
  }

  private drawDoorEdges(world: World): void {
    const opening = world.phase === 'boarding';
    for (const door of DOORS) {
      const left = this.project(door.x - 0.85, -HALF_WIDTH, 0.04);
      const right = this.project(door.x + 0.85, -HALF_WIDTH, 0.04);
      this.line([left, right], opening ? '#f0dc95' : '#7b9699', 2);
      for (const side of [-1, 1]) {
        const x = door.x + side * 0.91;
        this.block(x - 0.06, -HALF_WIDTH - 0.08, x + 0.06, -HALF_WIDTH + 0.06, 0.05, 0.6, ['#e0dec8', '#879e9e', '#718b90']);
      }
    }
  }

  private drawPerson(person: Passenger, position: Vec, world: World): void {
    const ctx = this.ctx;
    const point = this.project(position.x, position.z);
    const pose = this.animations.get(person.id)!;
    ctx.save();
    ctx.translate(Math.round(point.x), Math.round(point.y));
    ctx.fillStyle = '#6d7c71'; ctx.globalAlpha = .35;
    ctx.fillRect(-6, -1, 12, 3); ctx.globalAlpha = 1;
    const aura = auraStyle(person.training);
    if (aura) drawAura(ctx, aura, this.auraTime + Number(person.id.slice(1)) * .11,
      person.state === 'seated', this.auraContestants.has(person.id) || this.auraSurges.has(person.id),
      !!person.awakened, this.reducedMotion);
    const reacting = person.reactionUntil > world.time && Boolean(person.reaction);
    const echo = !this.reducedMotion && person.cue ? this.cartoon.echoAlpha(person.id) : 0;
    if (echo && person.cue) {
      const turn = (person.cue.target.x + person.cue.target.z) - (position.x + position.z);
      ctx.save();
      ctx.translate(turn < 0 ? 7 : -7, 1);
      ctx.globalAlpha = echo;
      drawCharacter(ctx, person, pose, reacting);
      ctx.restore();
    }
    drawCharacter(ctx, person, pose, reacting);
    let marker: 'alert' | 'thought' | 'exit' | 'seat' | 'sleep' = 'thought';
    if (person.intent === 'exit') marker = 'exit';
    if (person.intent === 'seat') marker = 'seat';
    if (person.activity === 'sleep') marker = 'sleep';
    const showReaction = person.reactionUntil > world.time && person.reaction && this.visibleReactions.has(person.id);
    if (showReaction && (person.reaction.includes('!') || person.stress > 70)) marker = 'alert';
    const markerY = -this.personBounds(person).height - 8;
    if (person.id === this.selectedId || (showReaction && !this.cartoon.hasRiderMark(person.id) && !['alert','thought'].includes(marker))) {
      ctx.save();
      ctx.translate(0, markerY);
      const markerScale = Math.min(1, 1.25 / this.zoom);
      ctx.scale(markerScale, markerScale);
      this.drawIntentMarker(0, 0, marker);
      ctx.restore();
    } else if (showReaction && !this.cartoon.hasRiderMark(person.id)) {
      drawCartoonMark(ctx, marker === 'alert' ? 'sweat' : 'puzzled', 1, markerY, 2, Math.min(.57, .75 / this.zoom));
    }
    ctx.restore();
  }

  private drawAtlasClip(clip: AtlasClip, seconds: number, phase = 0, scaleOverride?: number): boolean {
    if (!this.atlas || !this.atlasImage) return false;
    const frame = atlasFrame(this.atlas, clip, seconds, this.reducedMotion ? 0 : phase);
    const scale = scaleOverride ?? clip.renderScale ?? 1;
    this.ctx.drawImage(this.atlasImage, frame.x, frame.y, frame.width, frame.height,
      Math.round(-frame.pivotX * scale + (clip.offsetX ?? 0)), Math.round(-frame.pivotY * scale + (clip.offsetY ?? 0)),
      frame.width * scale, frame.height * scale);
    return true;
  }

  private missing(key: string): false {
    if (this.atlas && this.missingClips.size < 256) this.missingClips.add(key);
    return false;
  }

  private personBounds(person: Passenger): { height: number; halfWidth: number } {
    const seated = this.animations.get(person.id)?.seated ?? Number(person.state === 'seated');
    return { height: 48 - seated * 9.18, halfWidth: 14 };
  }

  private equipmentClip(kind: string, motion = 'idle'): AtlasClip | undefined {
    const key = kind + '/' + motion;
    if (this.equipmentClips.has(key)) return this.equipmentClips.get(key);
    const clips = this.atlas?.animations.filter(clip => clip.kind === kind && clip.layer === 'equipment' && clip.subjects === 0 && clip.includesSeat === false && clip.includesLuggage === false) ?? [];
    const match = clips.find(clip => clip.motion === motion) ?? clips.find(clip => clip.motion === 'idle');
    this.equipmentClips.set(key, match);
    return match;
  }

  private drawAtlasEquipment(kind: string, x: number, z: number, height = 0, motion = 'idle'): boolean {
    const clip = this.equipmentClip(kind, motion);
    if (!clip) return false;
    const point = this.project(x, z, height);
    this.ctx.save(); this.ctx.translate(point.x, point.y);
    const drawn = this.drawAtlasClip(clip, this.animationTime);
    this.ctx.restore();
    return drawn;
  }

  private surface(points: [ScreenPoint, ScreenPoint, ScreenPoint]): SurfaceBasis {
    const [origin, horizontal, vertical] = points;
    return { origin: [origin.x, origin.y], horizontal: [horizontal.x - origin.x, horizontal.y - origin.y], vertical: [vertical.x - origin.x, vertical.y - origin.y] };
  }

  private drawAtlasSurface(clip: AtlasClip, target: SurfaceBasis, seconds = 0): boolean {
    if (!this.atlas || !this.atlasImage || !clip.wallPlane) return false;
    const frame = atlasFrame(this.atlas, clip, seconds);
    this.ctx.save();
    this.ctx.transform(...surfaceTransform(clip.wallPlane, target));
    this.ctx.drawImage(this.atlasImage, frame.x, frame.y, frame.width, frame.height, 0, 0, frame.width, frame.height);
    this.ctx.restore();
    return true;
  }

  private drawAtlasWindow(centre: number, halfWidth: number, world: World): boolean {
    const frame = this.equipmentClip('window-frame'), glass = this.equipmentClip('window-glass'), scenery = this.equipmentClip('window-scenery');
    if (!frame?.wallPlane || !glass?.wallPlane || !scenery?.wallPlane || !this.atlas || !this.atlasImage) return false;
    const z = HALF_WIDTH - .11, x0 = centre - halfWidth, x1 = centre + halfWidth;
    const topLeft = this.project(x0, z, 2.58), topRight = this.project(x1, z, 2.58);
    const bottomLeft = this.project(x0, z, 1.18), bottomRight = this.project(x1, z, 1.18);
    const target = this.surface([topLeft, topRight, bottomLeft]);
    const ctx = this.ctx;
    ctx.save(); ctx.beginPath();
    [topLeft, topRight, bottomRight, bottomLeft].forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
    ctx.closePath(); ctx.clip();
    // Scroll only scenery within the glass aperture; every bay keeps its physical width.
    const repeatWidth = 4;
    const scroll = this.sceneryScroll;
    const offset = ((scroll + centre) % repeatWidth + repeatWidth) % repeatWidth;
    for (let left = x0 - offset - repeatWidth; left < x1; left += repeatWidth) {
      this.drawAtlasSurface(scenery, this.surface([this.project(left, z, 2.58), this.project(left + repeatWidth, z, 2.58), this.project(left, z, 1.18)]));
    }
    // Native glass remains an independent authored layer, with enough transparency to see the view.
    ctx.globalAlpha = .22;
    this.drawAtlasSurface(glass, target);
    ctx.restore();
    this.drawAtlasSurface(frame, target);
    return true;
  }

  private drawAtlasFloor(): void {
    const clip = this.equipmentClip('floor');
    if (!clip || !this.atlas || !this.atlasImage) return;
    const makeMask = (points: ScreenPoint[]) => {
      const mask = new Path2D();
      points.forEach((point, index) => index ? mask.lineTo(point.x, point.y) : mask.moveTo(point.x, point.y));
      mask.closePath();
      return mask;
    };
    if (!this.floorTiles) {
      const mask = makeMask([this.project(-12, -HALF_WIDTH), this.project(12, -HALF_WIDTH),
        this.project(12, HALF_WIDTH), this.project(-12, HALF_WIDTH)]);
      const tiles: FloorTile[] = [];
      for (let x = -12; x < 12; x += .9) for (let z = -HALF_WIDTH; z < HALF_WIDTH; z += .9) {
        const a = this.project(x, z), b = this.project(x + .9, z), c = this.project(x, z + .9), d = this.project(x + .9, z + .9);
        const points = [a, b, d, c];
        tiles.push({ mask: makeMask(points), target: this.surface([a, b, c]),
          minX: Math.min(a.x, b.x, c.x, d.x), maxX: Math.max(a.x, b.x, c.x, d.x),
          minY: Math.min(a.y, b.y, c.y, d.y), maxY: Math.max(a.y, b.y, c.y, d.y) });
      }
      this.floorTiles = { mask, tiles };
    }
    const ctx = this.ctx;
    ctx.save(); ctx.clip(this.floorTiles.mask);
    if (clip.wallPlane) {
      // Keep the exact subpixel transform and aperture on every visible tile.
      // The two-device-pixel margin includes antialiasing at the clip boundary.
      const margin = 2 / this.scale;
      const view = this.worldView;
      const frame = atlasFrame(this.atlas, clip, 0);
      for (const tile of this.floorTiles.tiles) {
        if (tile.maxX < view.minX - margin || tile.minX > view.maxX + margin ||
            tile.maxY < view.minY - margin || tile.minY > view.maxY + margin) continue;
        ctx.save(); ctx.clip(tile.mask);
        ctx.transform(...surfaceTransform(clip.wallPlane, tile.target));
        ctx.drawImage(this.atlasImage, frame.x, frame.y, frame.width, frame.height, 0, 0, frame.width, frame.height);
        ctx.restore();
      }
    } else {
      for (let x = -13; x <= 13; x += .9) for (let z = -3; z <= 3; z += .9) this.drawAtlasEquipment('floor', x, z);
    }
    ctx.restore();
  }

  private drawAtlasSeat(seat: Seat, part: 'base' | 'back', run: Seat[]): boolean {
    if (!this.atlas) return false;
    const direction = seat.z > 0 ? 'north' : 'south';
    const variant = seat.priority ? 'priority' : 'standard';
    const key = `${direction}/${variant}/${part}/${run.length}`;
    if (!this.seatClips.has(key)) {
      const candidates = this.atlas.animations.filter(animation => animation.kind === 'seat' && animation.motion === part && animation.direction === direction
        && animation.variant === variant && animation.layer === 'equipment' && animation.subjects === 0 && animation.includesSeat === true && animation.includesLuggage === false);
      this.seatClips.set(key, candidates.find(animation => animation.seatSpan === run.length) ?? candidates.find(animation => (animation.seatSpan ?? 1) === 1));
    }
    const clip = this.seatClips.get(key);
    if (!clip) return this.missing(`seat/${seat.priority ? 'priority' : 'standard'}/${direction}/${part}`);
    const span = (clip.seatSpan ?? 1) === run.length ? run : [seat];
    const x0 = span[0].x - .4, x1 = span.at(-1)!.x + .4;
    const directionSign = Math.sign(seat.z);
    if (clip.wallPlane) {
      if (part === 'base') {
        if (seat !== span[0]) return true;
        const under = this.atlas.animations.find(animation => animation.kind === 'seat' && animation.motion === 'under' && animation.direction === direction && animation.variant === clip.variant && (animation.seatSpan ?? 1) === span.length);
        if (under?.wallPlane) {
          const frontZ = seat.z - directionSign * SEAT_HALF_DEPTH;
          this.drawAtlasSurface(under, this.surface([
            this.project(x0, frontZ, 0), this.project(x1, frontZ, 0), this.project(x0, frontZ, SEAT_TOP - .12),
          ]));
        } else if (under) {
          const point = this.project((x0 + x1) / 2, seat.z);
          this.ctx.save(); this.ctx.translate(point.x, point.y);
          this.drawAtlasClip(under, 0, 0, .35);
          this.ctx.restore();
        }
        return this.drawAtlasSurface(clip, this.surface([
          this.project(x0, seat.z + SEAT_HALF_DEPTH, SEAT_TOP),
          this.project(x1, seat.z + SEAT_HALF_DEPTH, SEAT_TOP),
          this.project(x0, seat.z - SEAT_HALF_DEPTH, SEAT_TOP),
        ]));
      }
      const backZ = seat.z + directionSign * SEAT_HALF_DEPTH;
      // A continuous back is sliced only for depth ordering; source seams are never repeated per seat.
      this.ctx.save(); this.ctx.beginPath();
      [this.project(seat.x - .4, backZ, 0), this.project(seat.x + .4, backZ, 0), this.project(seat.x + .4, backZ, 2), this.project(seat.x - .4, backZ, 2)]
        .forEach((point, index) => index ? this.ctx.lineTo(point.x, point.y) : this.ctx.moveTo(point.x, point.y));
      this.ctx.closePath(); this.ctx.clip();
      const drawn = this.drawAtlasSurface(clip, this.surface([
        this.project(x0, backZ, BACK_TOP), this.project(x1, backZ, BACK_TOP), this.project(x0, backZ, SEAT_TOP),
      ]));
      this.ctx.restore();
      return drawn;
    }
    const point = this.project(seat.x, seat.z);
    this.ctx.save(); this.ctx.translate(point.x, point.y);
    const result = this.drawAtlasClip(clip, 0);
    this.ctx.restore();
    return result;
  }

  private drawIntentMarker(x: number, y: number, type: 'alert' | 'thought' | 'exit' | 'seat' | 'sleep'): void {
    const ctx = this.ctx;
    const emoji = { alert: '💦', thought: '💬', exit: '🚪', seat: '💺', sleep: '💤' }[type];
    ctx.fillStyle = '#263641'; ctx.fillRect(x - 10, y - 10, 21, 21);
    ctx.fillStyle = '#eeecd8'; ctx.fillRect(x - 9, y - 9, 19, 18); ctx.fillRect(x - 1, y + 9, 3, 3);
    ctx.font = '15px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(emoji, x, y + 1);
  }

  private drawSelection(world: World): void {
    const selected = world.passengers.find(person => person.id === this.selectedId);
    if (selected) {
      const position = this.positions.get(selected.id) ?? selected;
      const p = this.project(position.x, position.z, 0.07);
      this.line([{ x: p.x - 10, y: p.y }, { x: p.x, y: p.y - 5 }, { x: p.x + 10, y: p.y }, { x: p.x, y: p.y + 5 }, { x: p.x - 10, y: p.y }], '#e8df9b', 1);
      // Minimal corner brackets retain the full clothing silhouette.
      const { height, halfWidth } = this.personBounds(selected);
      this.line([{ x: p.x - halfWidth, y: p.y - height + 5 }, { x: p.x - halfWidth, y: p.y - height }, { x: p.x - halfWidth + 5, y: p.y - height }], '#e8df9b');
      this.line([{ x: p.x + halfWidth - 5, y: p.y - height }, { x: p.x + halfWidth, y: p.y - height }, { x: p.x + halfWidth, y: p.y - height + 5 }], '#e8df9b');
    }
    const preview = this.hover ?? (selected && (this.positions.get(selected.id) ?? selected));
    if (preview && (this.preview || this.tool)) {
      const p = this.project(preview.x, preview.z, 0.07);
      const color = this.preview ? (this.preview.valid(preview) ? '#a3e2bb' : '#ef9f89') : this.tool === 'draft' ? '#9bbfb5' : this.tool === 'guide' ? '#decc95' : this.tool === 'attention' ? '#9ed0ed' : '#d79a7d';
      const radius = this.preview?.radius ?? (this.tool ? TOOL_RADIUS[this.tool] : 0);
      if (this.preview?.kind) this.drawObject(this.preview.kind, preview, .55);
      const ring = Array.from({length:33}, (_,i) => this.project(preview.x + Math.cos(i/32*Math.PI*2)*radius, clamp(preview.z + Math.sin(i/32*Math.PI*2)*radius, -HALF_WIDTH, HALF_WIDTH), .05));
      this.ctx.save(); this.ctx.globalAlpha = .6; this.ctx.setLineDash([3,3]); this.line(ring,color,1); this.ctx.restore();
      this.line([{ x: p.x - 11, y: p.y }, { x: p.x, y: p.y - 5 }, { x: p.x + 11, y: p.y }, { x: p.x, y: p.y + 5 }, { x: p.x - 11, y: p.y }], color);
    }
  }

  private hash(text: string): number {
    let hash = 0;
    for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    return hash % 997;
  }

  private lighten(color: string, amount: number): string {
    const value = color.replace('#', '');
    if (!/^[\da-f]{6}$/i.test(value)) return color;
    const channel = (start: number) => clamp(parseInt(value.slice(start, start + 2), 16) + amount, 0, 255).toString(16).padStart(2, '0');
    return `#${channel(0)}${channel(2)}${channel(4)}`;
  }

  private pointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.canvas.setPointerCapture(event.pointerId);
    const local = this.localPoint(event.clientX, event.clientY);
    this.touches.set(event.pointerId, local);
    if (this.touches.size === 2) {
      const [a, b] = [...this.touches.values()];
      this.pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
      this.pinchCentre = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (this.pointer) this.pointer.dragged = true;
      return;
    }
    this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: local.x, lastY: local.y, dragged: false };
  };

  private pointerMove = (event: PointerEvent): void => {
    const local = this.localPoint(event.clientX, event.clientY);
    if (this.touches.has(event.pointerId)) this.touches.set(event.pointerId, local);
    if (this.touches.size === 2) {
      const [a, b] = [...this.touches.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (this.pinchDistance && distance && this.pinchCentre) {
        const before = this.unproject(this.pinchCentre);
        this.zoomBy(distance / this.pinchDistance, midpoint);
        const after = this.unproject(midpoint);
        this.centre.x += before.x - after.x;
        this.centre.z += before.z - after.z;
        this.targetCentre = { ...this.centre };
      }
      this.pinchCentre = midpoint;
      this.pinchDistance = distance;
      return;
    }
    if (this.pointer?.id === event.pointerId) {
      if (Math.hypot(event.clientX - this.pointer.x, event.clientY - this.pointer.y) > 6) this.pointer.dragged = true;
      if (this.pointer.dragged) {
        this.finishCinematic(false);
        const dx = (local.x - this.pointer.lastX) / this.scale / UNIT_X;
        const dy = (local.y - this.pointer.lastY) / this.scale / UNIT_Y;
        this.targetCentre.x = clamp(this.targetCentre.x - (dx + dy) / 2, -16, 16);
        this.targetCentre.z = clamp(this.targetCentre.z - (dx - dy) / 2, -5, 5);
        this.centre = { ...this.targetCentre };
        this.viewMode = 'custom';
        this.options.onViewChange?.();
      }
      this.pointer.lastX = local.x;
      this.pointer.lastY = local.y;
    }
    const hit = this.hitTest(event.clientX, event.clientY);
    this.hover = hit?.point ?? null;
    this.canvas.style.cursor = this.pointer?.dragged ? 'grabbing' : hit?.passengerId ? 'pointer' : (this.tool || this.preview) ? 'crosshair' : 'grab';
  };

  private pointerUp = (event: PointerEvent): void => {
    this.touches.delete(event.pointerId);
    if (this.touches.size < 2) {
      this.pinchDistance = null; this.pinchCentre = null;
      const remaining = [...this.touches.entries()][0];
      if (remaining) this.pointer = { id: remaining[0], x: event.clientX, y: event.clientY, lastX: remaining[1].x, lastY: remaining[1].y, dragged: true };
    }
    if (this.pointer?.id !== event.pointerId) return;
    const dragged = this.pointer.dragged;
    this.pointer = null;
    if (dragged) return;
    this.finishCinematic(false);
    const hit = this.hitTest(event.clientX, event.clientY);
    if (!hit) { this.options.onSelect(null); return; }
    if (this.tool || this.preview) this.options.onPoint(hit.point, hit.passengerId);
    else this.options.onSelect(hit.passengerId ?? null);
  };

  private pointerCancel = (event: PointerEvent): void => {
    this.touches.delete(event.pointerId);
    if (this.touches.size < 2) {
      this.pinchDistance = null; this.pinchCentre = null;
      const remaining = [...this.touches.entries()][0];
      if (remaining) this.pointer = { id: remaining[0], x: event.clientX, y: event.clientY, lastX: remaining[1].x, lastY: remaining[1].y, dragged: true };
    }
    if (this.pointer?.id === event.pointerId) this.pointer = null;
  };

  private pointerLeave = (): void => { if (!this.pointer) this.hover = null; };

  private wheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.zoomBy(Math.exp(-event.deltaY * 0.0012), this.localPoint(event.clientX, event.clientY));
  };
}
