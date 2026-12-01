import { SceneAnimation, atlasFrame, parseSceneAtlas, surfaceTransform, passengerClip, passengerScale, seatRuns, type SurfaceBasis, type AtlasClip, type RenderPose, type SceneAtlas } from './scene-animation';
import { AISLE_HALF_WIDTH, CAR_LENGTH, CAR_WIDTH, DOORS, type Passenger, type Seat, type Tool, type Vec, type World } from './sim';

type ScreenPoint = { x: number; y: number };
type SceneOptions = {
  onSelect: (id: string | null) => void;
  onPoint: (point: Vec, id?: string) => void;
  onViewChange?: () => void;
};
type Hit = { point: Vec; passengerId?: string };
type DrawItem = { depth: number; draw: () => void };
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
  private readonly ctx: CanvasRenderingContext2D;
  private readonly options: SceneOptions;
  private readonly resizeObserver: ResizeObserver;
  private world: World | null = null;
  private selectedId: string | null = null;
  private tool: Tool | null = null;
  private positions = new Map<string, VisualPosition>();
  private visibleReactions = new Set<string>();
  private readonly animations = new SceneAnimation();
  private atlas: SceneAtlas | null = null;
  private atlasImage: HTMLImageElement | null = null;
  private atlasGeneration = 0;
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
  private pointer: { id: number; x: number; y: number; lastX: number; lastY: number; dragged: boolean } | null = null;
  private hover: Vec | null = null;
  private pinchDistance: number | null = null;
  private touches = new Map<number, ScreenPoint>();
  private initialized = false;
  private viewMode: 'overview' | 'close' | 'custom' = 'close';
  private pinchCentre: ScreenPoint | null = null;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private readonly canvas: HTMLCanvasElement, options: SceneOptions) {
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
    if (this.world && this.world !== world) { this.positions.clear(); this.animations.clear(); }
    this.world = world;
    this.selectedId = selectedId;
    this.tool = tool;
    const now = performance.now();
    const elapsed = this.previousFrame ? Math.min((now - this.previousFrame) / 1000, 0.1) : 0;
    this.previousFrame = now;
    const visualElapsed = elapsed * clamp(Number.isFinite(playbackRate) ? playbackRate : 1, 1, 4);
    if (!world.paused && world.phase !== 'finished') this.animationTime += visualElapsed;
    const easing = this.reducedMotion ? 1 : 1 - Math.exp(-elapsed * 14);
    this.zoom += (this.targetZoom - this.zoom) * easing;
    this.centre.x += (this.targetCentre.x - this.centre.x) * easing;
    this.centre.z += (this.targetCentre.z - this.centre.z) * easing;
    this.updatePositions(world, elapsed, visualElapsed);
    const reactions = world.passengers
      .filter(person => person.reactionUntil > world.time && person.reaction && person.id !== selectedId)
      .map(person => {
        const position = this.positions.get(person.id) ?? person;
        const screen = this.toScreen(position.x, position.z);
        return { id: person.id, screen, distance: Math.hypot(screen.x - this.width / 2, screen.y - this.height / 2) };
      })
      .filter(({ screen }) => screen.x >= 0 && screen.x <= this.width && screen.y >= 0 && screen.y <= this.height)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 6);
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

  /** Factor based zoom around a screen anchor (the viewport centre by default). */
  zoomBy(factor: number, anchor: ScreenPoint = { x: this.width / 2, y: this.height / 2 }): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const before = this.unproject(anchor);
    this.zoom = this.targetZoom = clamp(this.targetZoom * factor, .15, 4);
    const after = this.unproject(anchor);
    this.centre.x += before.x - after.x;
    this.centre.z += before.z - after.z;
    this.targetCentre = { ...this.centre };
    this.viewMode = 'custom';
    this.options.onViewChange?.();
  }

  focus(point: Vec): void {
    this.targetCentre = { x: clamp(point.x, -12, 12), z: clamp(point.z, -HALF_WIDTH, HALF_WIDTH) };
  }

  resetView(overview = false): void {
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
    this.animations.clear(); this.positions.clear(); this.missingClips.clear();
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
      this.animations.update(person, ['walking', 'boarding', 'exiting'].includes(person.state) && position.moved, visualElapsed, world.paused || world.phase === 'finished', this.reducedMotion);
    }
    for (const id of this.positions.keys()) if (!ids.has(id)) this.positions.delete(id);
    this.animations.retain(ids);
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
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#141f28';
    ctx.fillRect(0, 0, this.width, this.height);
    // A quiet, stationary background gives the car and its moving inhabitants the focus.
    ctx.fillStyle = '#1b2932';
    for (let y = 0; y < this.height; y += 32) for (let x = (y / 32 % 2) * 16; x < this.width; x += 32) ctx.fillRect(x, y, 1, 1);
    const centre = { x: (this.centre.x + this.centre.z) * UNIT_X, y: (this.centre.x - this.centre.z) * UNIT_Y };
    ctx.save();
    ctx.translate(this.width / 2 - centre.x * this.scale, this.height / 2 + (18 - centre.y) * this.scale);
    ctx.scale(this.scale, this.scale);
    this.drawCarFoundation(world);
    this.drawFarWall(world);
    this.drawEnvironment(world);
    const items: DrawItem[] = [];
    for (const run of seatRuns(world.seats)) for (const seat of run) {
      items.push({ depth: run[0].x - seat.z - 0.05, draw: () => this.drawSeat(seat, 'base', run) });
      const backZ = Math.sign(seat.z) * (HALF_WIDTH - 0.12);
      items.push({ depth: seat.x - backZ, draw: () => this.drawSeat(seat, 'back', run) });
      if (seat.z < 0) for (const side of [-1, 1]) {
        if (!world.seats.some(other => other.z === seat.z && Math.abs(other.x - seat.x - side * .8) < .01))
          items.push({ depth: seat.x + side * .4 - seat.z + SEAT_HALF_DEPTH, draw: () => this.drawSeatEnd(seat, side) });
      }
    }
    for (const person of world.passengers) {
      const position = this.positions.get(person.id) ?? person;
      items.push({ depth: position.x - position.z, draw: () => this.drawPerson(person, position, world) });
    }
    for (const x of [-10.45, -7.55, -4.45, -1.55, 1.55, 4.45, 7.55, 10.45]) {
      items.push({ depth: x + AISLE_EDGE, draw: () => this.drawPole(x, -AISLE_EDGE) });
      items.push({ depth: x - AISLE_EDGE, draw: () => this.drawPole(x, AISLE_EDGE) });
    }
    for (const x of [-11.5, -6, 0, 6, 11.5]) items.push({ depth: x + HALF_WIDTH + 0.1, draw: () => this.drawCutRail(x) });
    items.sort((a, b) => a.depth - b.depth);
    items.forEach(item => item.draw());
    this.drawDoorEdges(world);
    this.drawSelection(world);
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
      const scroll = world.phase === 'running' ? world.time * 0.65 : world.stationIndex * 6.3;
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
      const color = field.tool === 'draft' ? '#91afa3' : field.tool === 'guide' ? '#d2bd7e' : '#b88a75';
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
    const hash = this.hash(person.id);
    const pose = this.animations.get(person.id)!;
    const walking = pose.motion === 'walk';
    const clock = pose.seconds;
    const stride = walking ? Math.sin(clock * 11 + pose.phase * Math.PI * 2) : 0;
    const seated = pose.seated;
    const bob = walking && !this.reducedMotion ? Math.round(Math.abs(stride) * 1.5) : 0;
    const sway = !walking && person.activity !== 'sleep' && !this.reducedMotion ? Math.sin(clock * 1.8 + hash) * 0.6 : 0;
    ctx.save();
    ctx.translate(Math.round(point.x), Math.round(point.y));
    // A stepped contact shadow anchors both standing and seated bodies to the floor.
    ctx.fillStyle = '#6d7c71'; ctx.globalAlpha = 0.43;
    ctx.fillRect(-7, -1, 14, 3); ctx.fillRect(-5, -2, 10, 5); ctx.globalAlpha = 1;
    const sprite = (x: number, y: number, width: number, height: number, color: string) => {
      ctx.fillStyle = color; ctx.fillRect(Math.round(x), Math.round(y - bob), width, height);
    };
    const skin = person.appearance.skin;
    const hair = person.appearance.hair;
    const top = person.appearance.top;
    const bottom = person.appearance.bottom;
    const dark = INK;
    // Simulation facing uses atan2(dx, dz); seated passengers always face the aisle.
    const front = pose.direction === 'north' || pose.direction === 'east';
    const profile = pose.direction === 'east' || pose.direction === 'west';
    const facingRight = pose.direction === 'east' || pose.direction === 'south';
    const bodyClip = this.personClip(person, pose, 'body');
    const builtInLuggage = bodyClip?.includesLuggage === true;
    const bagBehind = person.bagMode === 'back' ? front : person.bagMode === 'front' && !front;
    const sourceLuggage = !builtInLuggage && bagBehind && this.drawPassengerLuggage(person, pose);
    const headX = person.activity === 'sleep' ? 2 : Math.round(sway);
    const headY = -40 + seated * 6;
    const shoulderY = -29 + seated * 5;
    const hips = -14 + seated * (14 - SEAT_TOP * UNIT_H);
    const leg = walking ? Math.round(stride * 3) : 0;
    ctx.save();
    ctx.translate(0, -bob);
    const atlasBody = this.drawAtlasPerson(person, pose, 'body');
    ctx.restore();
    if (!atlasBody) {
    // Existing legs are articulated around the cushion/hip anchor, with feet on the aisle-side floor.
    const aisle = position.z > 0 ? -1 : 1;
    for (const side of [-1, 1]) {
      const hipX = side * 3;
      const kneeX = hipX + seated * aisle * .3 * UNIT_X;
      const kneeY = hips + (1 - seated) * 5 + seated * (-aisle * .3 * UNIT_Y);
      const footX = hipX + seated * aisle * .3 * UNIT_X;
      const footY = seated * (-aisle * .3 * UNIT_Y) + (1 - seated) * side * leg;
      this.line([{ x: hipX, y: hips }, { x: kneeX, y: kneeY }, { x: footX, y: footY - 2 }], dark, 5);
      this.line([{ x: hipX, y: hips + 1 }, { x: kneeX, y: kneeY }, { x: footX, y: footY - 3 }], bottom, 3);
      sprite(footX - 3, footY - 2, 6, 3, '#1c2c36');
    }
    sprite(-7, shoulderY + 2, 14, hips - shoulderY, dark);
    sprite(-5, shoulderY, 10, hips - shoulderY + 1, top);
    sprite(-4, shoulderY + 1, 2, hips - shoulderY - 2, this.lighten(top, 22));
    sprite(4, shoulderY + 3, 2, hips - shoulderY - 2, this.lighten(top, -22));
    if (person.kind === '働人') {
      if (front) {
        sprite(-3, shoulderY, 6, 3, '#e5dfc7'); sprite(-1, shoulderY + 3, 2, 8, '#3c4652');
        sprite(-4, shoulderY + 4, 1, 7, this.lighten(top, -35)); sprite(3, shoulderY + 4, 1, 7, this.lighten(top, -35));
      } else {
        sprite(-4, shoulderY + 1, 8, 1, this.lighten(top, 28));
        sprite(0, shoulderY + 5, 1, 9, this.lighten(top, -22));
      }
    }
    if (person.kind === '若人') {
      sprite(-4, shoulderY, 8, 3, this.lighten(top, -27));
      if (front) { sprite(-3, shoulderY + 4, 1, 6, '#ded7bc'); sprite(3, shoulderY + 4, 1, 6, '#ded7bc'); }
      else {
        sprite(-5, shoulderY - 1, 10, 5, this.lighten(top, -32));
        sprite(-3, shoulderY + 1, 6, 4, this.lighten(top, 15));
      }
    }
    sprite(headX - 5, headY + 1, 10, 11, dark);
    sprite(headX - 4, headY + 2, 8, 8, skin);
    sprite(headX - 3, headY + 3, 2, 5, this.lighten(skin, 18));
    sprite(headX + 3, headY + 4, 2, 4, this.lighten(skin, -22));
    sprite(headX - 5, headY, 10, 4, hair);
    sprite(headX - 6, headY + 2, 2, 5, hair);
    sprite(headX - 3, headY + 1, 5, 1, this.lighten(hair, 24));
    if (person.kind === '若人') {
      sprite(headX - 4, headY - 2, 4, 2, hair); sprite(headX + 1, headY - 1, 3, 2, hair);
      sprite(headX + 2, headY + 3, 2, 2, hair);
    }
    if (person.kind === '働人') {
      sprite(headX - 5, headY - 1, 10, 2, hair); sprite(headX + 2, headY + 2, 3, 3, hair);
      sprite(headX - 3, headY, 5, 1, this.lighten(hair, 22));
    }
    if (person.kind === '休人') {
      sprite(headX - 3, headY - 2, 7, 2, hair); sprite(headX + 3, headY, 3, 8, hair);
      sprite(headX - 5, headY + 1, 3, 4, this.lighten(hair, 18));
      sprite(-5, shoulderY, 3, 4, '#dddcc9'); sprite(2, shoulderY + 1, 3, 4, '#dddcc9');
      sprite(-1, shoulderY + 3, 2, 2, skin);
    }
    if (!front && !profile) sprite(headX - 4, headY + 3, 8, 6, hair);
    else if (person.activity === 'sleep') {
      sprite(headX - 3, headY + 6, 2, 1, dark); sprite(headX + 1, headY + 6, 2, 1, dark);
    } else if (profile) {
      sprite(headX + (facingRight ? 2 : -3), headY + 6, 1, 2, dark);
      sprite(headX + (facingRight ? 4 : -5), headY + 7, 2, 2, skin);
    } else {
      sprite(headX - 3, headY + 6, 1, 2, dark); sprite(headX + 2, headY + 6, 1, 2, dark);
    }
    if (person.kind === '老人') {
      sprite(headX - 4, headY - 2, 8, 2, '#d1d2c5');
      sprite(headX - 5, headY, 10, 3, '#bdc5bc');
      sprite(headX + 3, headY + 2, 3, 6, '#adb9b2');
      if (front) { sprite(headX - 4, headY + 5, 3, 3, '#495b60'); sprite(headX + 1, headY + 5, 3, 3, '#495b60'); sprite(headX - 1, headY + 6, 2, 1, '#495b60'); }
    }
    if (person.kind === '客人') {
      sprite(headX - 4, headY - 3, 8, 4, '#b9a77a'); sprite(headX - 7, headY + 1, 14, 2, '#e1cda0');
      sprite(headX - 4, headY, 8, 1, '#6e775e');
      sprite(-4, shoulderY + 3, 2, 5, '#d3bb8f'); sprite(-2, shoulderY + 8, 2, 5, '#d3bb8f');
    }
    // Gestures change hands and props; they do not move the simulation's ground position.
    if (person.activity === 'phone' && !front) {
      sprite(-9, shoulderY + 5, 3, 7, top); sprite(-10, shoulderY + 9, 3, 3, skin);
      sprite(-10, shoulderY + 5, 3, 5, '#253d49'); sprite(-9, shoulderY + 6, 1, 3, '#9cb8b4');
    } else if (person.activity === 'read' && !front) {
      sprite(-9, shoulderY + 6, 4, 7, top); sprite(5, shoulderY + 6, 4, 7, top);
      sprite(-10, shoulderY + 7, 3, 6, '#e2ddbd'); sprite(7, shoulderY + 7, 2, 6, '#c6c9ae');
    } else if (person.activity === 'phone') {
      sprite(-8, shoulderY + 5, 3, 8, top); sprite(-6, shoulderY + 10, 8, 3, skin);
      sprite(0, shoulderY + 6, 5, 8, '#253d49'); sprite(1, shoulderY + 7, 3, 5, '#9cb8b4');
    } else if (person.activity === 'read') {
      sprite(-8, shoulderY + 7, 16, 3, skin);
      sprite(-7, shoulderY + 7, 14, 8, '#8c7a56'); sprite(-6, shoulderY + 7, 5, 6, '#e2ddbd'); sprite(1, shoulderY + 8, 5, 6, '#c6c9ae');
      sprite(0, shoulderY + 7, 1, 8, '#676f60');
    } else if (person.activity === 'chat' || person.activity === 'yield' || person.activity === 'bagadjust') {
      const lift = this.reducedMotion ? 0 : Math.round(Math.sin(clock * 4 + hash) * 2);
      sprite(-9, shoulderY + 3 + lift, 3, 7, top); sprite(-10, shoulderY + 2 + lift, 4, 3, skin);
      sprite(6, shoulderY + 4, 3, 9, top); sprite(6, shoulderY + 12, 3, 3, skin);
    } else {
      sprite(-8, shoulderY + 3 - leg, 3, 11, top); sprite(-8, shoulderY + 13 - leg, 3, 3, skin);
      sprite(6, shoulderY + 3 + leg, 3, 11, this.lighten(top, -18)); sprite(6, shoulderY + 13 + leg, 3, 3, skin);
    }
    }
    const atlasEquipment = sourceLuggage || !builtInLuggage && (!bagBehind && this.drawPassengerLuggage(person, pose) || this.drawAtlasPerson(person, pose, 'equipment'));
    if (!builtInLuggage && !atlasEquipment && person.luggage && person.bagMode !== 'none' && (front || person.bagMode !== 'front')) {
      const bx = person.bagMode === 'feet' ? 6 : person.bagMode === 'front' ? -2 : front ? 5 : -6;
      const by = person.bagMode === 'feet' ? -8 : shoulderY + 7;
      sprite(bx - 1, by - 2, 8, 13, '#33434a'); sprite(bx, by, 6, 9, '#8f7961'); sprite(bx + 1, by + 2, 4, 1, '#c0a47e');
      if (person.activity === 'bagadjust') sprite(bx - 2, by + 2, 3, 4, skin);
    }
    if (person.activity === 'sleep') {
      sprite(headX + 7, headY + 3, 2, 2, '#d7e2d1'); sprite(headX + 10, headY - 2, 3, 3, '#b9d3ce');
    }
    let marker: 'alert' | 'thought' | 'exit' | 'seat' | 'sleep' = 'thought';
    if (person.intent === 'exit') marker = 'exit';
    if (person.intent === 'seat') marker = 'seat';
    if (person.activity === 'sleep') marker = 'sleep';
    const showReaction = person.reactionUntil > world.time && person.reaction && this.visibleReactions.has(person.id);
    if (showReaction && (person.reaction.includes('!') || person.stress > 70)) marker = 'alert';
    if (showReaction || person.id === this.selectedId) this.drawIntentMarker(0, -this.personBounds(person).height - 9, marker);
    ctx.restore();
  }

  private drawPassengerLuggage(person: Passenger, pose: RenderPose): boolean {
    if (!this.atlas || !person.luggage || person.bagMode === 'none') return false;
    const variant = person.kind === '若人' ? 'backpack' : person.kind === '働人' ? 'briefcase' : person.kind === '客人' ? 'suitcase' : 'tote';
    const clip = this.atlas.animations.find(animation => animation.kind === 'luggage' && animation.variant === variant
      && animation.direction === pose.direction && animation.layer === 'equipment' && animation.subjects === 0);
    if (!clip) return false;
    const frame = atlasFrame(this.atlas, clip, 0);
    const size = variant === 'suitcase' ? 23 : variant === 'briefcase' ? 13 : 18;
    const floor = person.bagMode === 'feet';
    const side = person.z > 0 ? -1 : 1;
    const x = floor ? side * .35 * UNIT_X : person.bagMode === 'front' ? -2 : 5;
    const y = floor ? -side * .35 * UNIT_Y : person.bagMode === 'front' ? -3 : size - 18;
    this.ctx.save(); this.ctx.translate(x, y);
    if (floor) {
      this.ctx.fillStyle = '#6d7c71'; this.ctx.globalAlpha = .4;
      this.ctx.fillRect(-5, -1, 10, 2); this.ctx.globalAlpha = 1;
    }
    const drawn = this.drawAtlasClip(clip, 0, 0, size / frame.height);
    this.ctx.restore();
    return drawn;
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

  private personClip(person: Passenger, pose: RenderPose, layer: 'body' | 'equipment'): AtlasClip | undefined {
    return this.atlas ? passengerClip(this.atlas, person, pose, layer) : undefined;
  }

  private personBounds(person: Passenger): { height: number; halfWidth: number } {
    const pose = this.animations.get(person.id);
    const clip = pose && this.personClip(person, pose, 'body');
    if (clip && this.atlas) {
      const frame = atlasFrame(this.atlas, clip, pose!.seconds);
      const scale = passengerScale(this.atlas, clip);
      const contact = frame.seatContact ?? clip.seatContact;
      const height = contact ? contact[1] * scale + SEAT_TOP * UNIT_H : frame.pivotY * scale - (clip.offsetY ?? 0);
      return { height, halfWidth: Math.max(12, frame.width * scale / 2) };
    }
    return { height: 42 - 6 * (pose?.seated ?? Number(person.state === 'seated')), halfWidth: 12 };
  }

  private drawAtlasPerson(person: Passenger, pose: RenderPose, layer: 'body' | 'equipment'): boolean {
    const clip = this.personClip(person, pose, layer);
    const variant = layer === 'body' ? String(person.appearance.style) : person.bagMode;
    if (!clip) return this.missing(`${person.kind}/${variant}/${pose.posture}/${pose.direction}/${pose.motion}/${layer}`);
    // ponytail: unavailable source actions retain the same authored standing appearance with only render bob.
    // True motion clips can replace this without altering simulation state or recoloring source pixels.
    if (clip.motion !== pose.motion && !(pose.motion === 'sit' && clip.motion === 'seated-idle') && !(pose.motion === 'stand' && clip.motion === 'rise')) this.missing(`${person.kind}/${variant}/${pose.direction}/${pose.motion}:using-idle`);
    if (clip.variant !== undefined && clip.variant !== variant) this.missing(`${person.kind}/${variant}/${pose.direction}:using-variant-${clip.variant}`);
    if (layer === 'body' && clip.includesLuggage) this.missing(`${person.kind}/${variant}:source-luggage-fixed-position`);
    // A restored seated actor starts at the settled pose, never at the beginning of a sit-down clip.
    const seconds = clip.motion === 'sit' && !pose.transitioning && !clip.loop ? Number.MAX_SAFE_INTEGER : pose.seconds;
    this.ctx.save();
    if (layer === 'body' && this.atlas) {
      const frame = atlasFrame(this.atlas, clip, seconds, pose.phase);
      const contact = frame.seatContact ?? clip.seatContact;
      if (contact) {
        const scale = passengerScale(this.atlas, clip);
        const contactY = (contact[1] - frame.pivotY) * scale + (clip.offsetY ?? 0);
        // This is the measured visible torso/chair contact; the source hides the rear lower body.
        this.ctx.translate(0, -SEAT_TOP * UNIT_H - contactY);
      }
    }
    const drawn = this.drawAtlasClip(clip, seconds, pose.phase, layer === 'body' && this.atlas ? passengerScale(this.atlas, clip) : undefined);
    this.ctx.restore();
    return drawn;
  }

  private equipmentClip(kind: string, motion = 'idle'): AtlasClip | undefined {
    const clips = this.atlas?.animations.filter(clip => clip.kind === kind && clip.layer === 'equipment' && clip.subjects === 0 && clip.includesSeat === false && clip.includesLuggage === false) ?? [];
    return clips.find(clip => clip.motion === motion) ?? clips.find(clip => clip.motion === 'idle');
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
    const scroll = world.phase === 'running' ? this.animationTime * .65 : 0;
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
    if (!clip) return;
    const ctx = this.ctx;
    ctx.save(); ctx.beginPath();
    [this.project(-12, -HALF_WIDTH), this.project(12, -HALF_WIDTH), this.project(12, HALF_WIDTH), this.project(-12, HALF_WIDTH)]
      .forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
    ctx.closePath(); ctx.clip();
    if (clip.wallPlane) {
      // Sample the verified unbroken interior, so adjacent tiles share one edge without doubled bevels.
      for (let x = -12; x < 12; x += .9) for (let z = -HALF_WIDTH; z < HALF_WIDTH; z += .9) {
        const a = this.project(x, z), b = this.project(x + .9, z), c = this.project(x, z + .9), d = this.project(x + .9, z + .9);
        ctx.save(); ctx.beginPath();
        [a, b, d, c].forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
        ctx.closePath(); ctx.clip();
        this.drawAtlasSurface(clip, this.surface([a, b, c]));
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
    const candidates = this.atlas.animations.filter(animation => animation.kind === 'seat' && animation.motion === part && animation.direction === direction
      && animation.variant === (seat.priority ? 'priority' : 'standard')
      && animation.layer === 'equipment' && animation.subjects === 0 && animation.includesSeat === true && animation.includesLuggage === false);
    const clip = candidates.find(animation => animation.seatSpan === run.length) ?? candidates.find(animation => (animation.seatSpan ?? 1) === 1);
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
    if (this.hover && this.tool) {
      const p = this.project(this.hover.x, this.hover.z, 0.07);
      const color = this.tool === 'draft' ? '#9bbfb5' : this.tool === 'guide' ? '#decc95' : '#d79a7d';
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
    this.canvas.style.cursor = this.pointer?.dragged ? 'grabbing' : hit?.passengerId ? 'pointer' : this.tool ? 'crosshair' : 'grab';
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
    const hit = this.hitTest(event.clientX, event.clientY);
    if (!hit) { this.options.onSelect(null); return; }
    if (this.tool) this.options.onPoint(hit.point, hit.passengerId);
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
