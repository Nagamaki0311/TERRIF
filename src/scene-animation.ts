import type { Passenger, ReactionKind, Seat, Vec } from './sim';

export type Direction = 'north' | 'east' | 'south' | 'west';
export type Motion = 'idle' | 'walk' | 'sit' | 'stand' | Passenger['activity'];
export type RenderPose = { direction: Direction; motion: Motion; posture: 'standing' | 'seated'; seconds: number; phase: number; seated: number; transitioning: boolean; heading?: number; cue?: ReactionKind; headTurn?: -1 | 0 | 1; cartoonPhase?: 1 | 2 | 3 };
/** Limit cached head turns to three angles while keeping the torso aligned with the aisle or seat. */
export function headTurnToward(pose: RenderPose, position: Vec, target: Vec): -1 | 0 | 1 {
  const x = target.x - position.x;
  const z = target.z - position.z;
  if (Math.hypot(x, z) < .08) return 0;
  const directionHeading = { north: Math.PI, east: Math.PI / 2, south: 0, west: -Math.PI / 2 };
  const difference = Math.atan2(x, z) - (pose.heading ?? directionHeading[pose.direction]);
  const turn = Math.atan2(Math.sin(difference), Math.cos(difference));
  return turn > .35 ? 1 : turn < -.35 ? -1 : 0;
}
type Actor = { pose: RenderPose; desiredSeat: boolean; fromSeat: number; transitionTime: number; transitionDuration: number };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Render-only seconds: independent of frame count and world RNG; paused poses retain their exact frame. */
export class SceneAnimation {
  private actors = new Map<string, Actor>();
  update(person: Passenger, moving: boolean, elapsed: number, paused: boolean, reduced: boolean): RenderPose {
    const seated = person.state === 'seated';
    let actor = this.actors.get(person.id);
    if (!actor) {
      let hash = 0;
      for (const character of person.id) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
      actor = { desiredSeat: seated, fromSeat: Number(seated), transitionTime: 0, transitionDuration: 0,
        pose: { direction: this.direction(person), motion: seated ? 'sit' : 'idle', posture: seated ? 'seated' : 'standing', seconds: 0, phase: hash % 997 / 997, seated: Number(seated), transitioning: false } };
      this.actors.set(person.id, actor);
    } else if (paused) return actor.pose;
    const delta = paused ? 0 : Math.max(0, Math.min(.4, elapsed));
    if (seated !== actor.desiredSeat) {
      actor.fromSeat = actor.pose.seated;
      actor.desiredSeat = seated;
      actor.transitionTime = 0;
      actor.transitionDuration = reduced ? 0 : .36;
      actor.pose.seconds = 0;
    }
    actor.transitionTime += delta;
    const progress = actor.transitionDuration ? Math.min(1, actor.transitionTime / actor.transitionDuration) : 1;
    actor.pose.transitioning = progress < 1;
    actor.pose.seated = mix(actor.fromSeat, Number(seated), progress * progress * (3 - 2 * progress));
    const motion: Motion = progress < 1 ? seated ? 'sit' : 'stand' : moving ? 'walk' : person.activity === 'idle' ? seated ? 'sit' : 'idle' : person.activity;
    if (motion !== actor.pose.motion) actor.pose.seconds = 0;
    else if (!reduced) actor.pose.seconds += delta;
    actor.pose.motion = motion;
    actor.pose.posture = seated ? 'seated' : 'standing';
    if (seated || actor.pose.seated === 0) actor.pose.direction = this.direction(person);
    const target = ({ south: 0, east: Math.PI / 2, north: Math.PI, west: -Math.PI / 2 })[actor.pose.direction];
    const current = actor.pose.heading ?? target;
    const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current));
    actor.pose.heading = reduced ? target : current + difference * (1 - Math.exp(-delta * 16));
    return actor.pose;
  }
  get(id: string): RenderPose | undefined { return this.actors.get(id)?.pose; }
  retain(ids: Set<string>): void { for (const id of this.actors.keys()) if (!ids.has(id)) this.actors.delete(id); }
  clear(): void { this.actors.clear(); }
  private direction(person: Passenger): Direction {
    if (person.state === 'seated') return person.z > 0 ? 'north' : 'south';
    const index = ((Math.round(person.facing / (Math.PI / 2)) % 4) + 4) % 4;
    return (['south', 'east', 'north', 'west'] as const)[index];
  }
}

export type SurfaceBasis = { origin: [number, number]; horizontal: [number, number]; vertical: [number, number] };
/** Maps measured native sprite coordinates onto a projected physical surface. */
export function surfaceTransform(source: SurfaceBasis, target: SurfaceBasis): [number, number, number, number, number, number] {
  const [sx, sy] = source.horizontal, [vx, vy] = source.vertical;
  const determinant = sx * vy - sy * vx;
  if (Math.abs(determinant) < 1e-8) throw new Error('Degenerate sprite surface');
  const a = (target.horizontal[0] * vy - target.vertical[0] * sy) / determinant;
  const c = (target.vertical[0] * sx - target.horizontal[0] * vx) / determinant;
  const b = (target.horizontal[1] * vy - target.vertical[1] * sy) / determinant;
  const d = (target.vertical[1] * sx - target.horizontal[1] * vx) / determinant;
  return [a, b, c, d, target.origin[0] - a * source.origin[0] - c * source.origin[1], target.origin[1] - b * source.origin[0] - d * source.origin[1]];
}

export type AtlasFrame = { id: string; x: number; y: number; width: number; height: number; pivotX: number; pivotY: number; duration: number; seatContact?: [number, number] };
export type AtlasClip = { id: string; kind: string; direction: Direction; motion: string; frames: string[]; loop: boolean; layer: string;
  variant?: string; posture?: 'standing' | 'seated'; subjects?: number; includesSeat?: boolean; includesLuggage?: boolean;
  renderScale?: number; offsetX?: number; offsetY?: number; wallPlane?: SurfaceBasis; seatSpan?: number; luggageMode?: 'back' | 'hand'; seatContact?: [number, number] };
export type SceneAtlas = { version: 1; image: string; width: number; height: number; frames: AtlasFrame[]; animations: AtlasClip[] };

/** Missing or malformed packs never replace the existing renderer. No assets are fetched until explicitly configured. */
export function parseSceneAtlas(value: unknown): SceneAtlas | null {
  if (!value || typeof value !== 'object') return null;
  const atlas = value as SceneAtlas;
  const integer = (n: unknown, lo: number, hi: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi;
  const finite = (n: unknown, lo: number, hi: number): n is number => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
  const text = (s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length <= 160;
  if (atlas.version !== 1 || !text(atlas.image) || !integer(atlas.width, 1, 8192) || !integer(atlas.height, 1, 8192)
    || !Array.isArray(atlas.frames) || atlas.frames.length > 4096 || !Array.isArray(atlas.animations) || atlas.animations.length > 2048) return null;
  const ids = new Set<string>();
  for (const frame of atlas.frames) {
    if (!frame || !text(frame.id) || ids.has(frame.id) || !integer(frame.x, 0, atlas.width) || !integer(frame.y, 0, atlas.height)
      || !integer(frame.width, 1, atlas.width) || !integer(frame.height, 1, atlas.height) || frame.x + frame.width > atlas.width || frame.y + frame.height > atlas.height
      || !integer(frame.pivotX, -8192, 16384) || !integer(frame.pivotY, -8192, 16384) || !integer(frame.duration, 10, 10000)) return null;
    if (frame.seatContact !== undefined && (!Array.isArray(frame.seatContact) || frame.seatContact.length !== 2 || !frame.seatContact.every((n, index) => finite(n, 0, index ? frame.height : frame.width)))) return null;
    ids.add(frame.id);
  }
  const frameById = new Map(atlas.frames.map(frame => [frame.id, frame]));
  const clips = new Set<string>();
  for (const clip of atlas.animations) {
    if (!clip || !text(clip.id) || clips.has(clip.id) || !text(clip.kind) || !text(clip.motion) || !text(clip.layer)
      || !['north', 'east', 'south', 'west'].includes(clip.direction) || typeof clip.loop !== 'boolean'
      || !Array.isArray(clip.frames) || !clip.frames.length || clip.frames.length > 512 || !clip.frames.every(id => ids.has(id))
      || clip.variant !== undefined && !text(clip.variant) || clip.posture !== undefined && !['standing', 'seated'].includes(clip.posture)
      || clip.subjects !== undefined && !integer(clip.subjects, 0, 10)
      || clip.renderScale !== undefined && !finite(clip.renderScale, .05, 4)
      || clip.offsetX !== undefined && !finite(clip.offsetX, -1024, 1024) || clip.offsetY !== undefined && !finite(clip.offsetY, -1024, 1024)
      || clip.includesSeat !== undefined && typeof clip.includesSeat !== 'boolean' || clip.includesLuggage !== undefined && typeof clip.includesLuggage !== 'boolean') return null;
    if (clip.seatSpan !== undefined && !integer(clip.seatSpan, 1, 8)) return null;
    if (clip.luggageMode !== undefined && !['back', 'hand'].includes(clip.luggageMode)) return null;
    if (clip.seatContact !== undefined && (!Array.isArray(clip.seatContact) || clip.seatContact.length !== 2 || !clip.seatContact.every(n => finite(n, -8192, 16384)))) return null;
    if (clip.wallPlane !== undefined) {
      const plane = clip.wallPlane;
      if (!plane || ![plane.origin, plane.horizontal, plane.vertical].every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(n => finite(n, -16384, 16384)))
        || Math.abs(plane.horizontal[0] * plane.vertical[1] - plane.horizontal[1] * plane.vertical[0]) < 1e-8) return null;
    }
    const frames = clip.frames.map(id => frameById.get(id)!);
    if (clip.wallPlane) {
      const plane = clip.wallPlane;
      for (const h of [0, 1]) for (const v of [0, 1]) {
        const x = plane.origin[0] + h * plane.horizontal[0] + v * plane.vertical[0];
        const y = plane.origin[1] + h * plane.horizontal[1] + v * plane.vertical[1];
        if (frames.some(frame => x < 0 || y < 0 || x > frame.width || y > frame.height)) return null;
      }
    }
    if (frames.some(frame => frame.width !== frames[0].width || frame.height !== frames[0].height || frame.pivotX !== frames[0].pivotX || frame.pivotY !== frames[0].pivotY)) return null;
    clips.add(clip.id);
  }
  return atlas;
}
const compiledFrames = new WeakMap<SceneAtlas, Map<string, AtlasFrame[]>>();
export function atlasFrame(atlas: SceneAtlas, clip: AtlasClip, seconds: number, phase = 0): AtlasFrame {
  let cached = compiledFrames.get(atlas);
  if (!cached) {
    const byId = new Map(atlas.frames.map(frame => [frame.id, frame]));
    cached = new Map(atlas.animations.map(animation => [animation.id, animation.frames.map(id => byId.get(id)!)]));
    compiledFrames.set(atlas, cached);
  }
  const frames = cached.get(clip.id)!;
  const total = frames.reduce((sum, frame) => sum + frame.duration, 0);
  let time = clip.loop ? (seconds * 1000 + phase * total) % total : Math.min(seconds * 1000, total - 1);
  for (const frame of frames) { if (time < frame.duration) return frame; time -= frame.duration; }
  return frames.at(-1)!;
}


/** Source identity is an exact match; unavailable actions never borrow another appearance. */
export function passengerClip(atlas: SceneAtlas, person: Passenger, pose: RenderPose, layer: 'body' | 'equipment'): AtlasClip | undefined {
  if (layer === 'equipment' && !person.luggage) return undefined;
  const variant = layer === 'body' ? String(person.appearance.style) : person.bagMode;
  const motion = pose.motion === 'sit' && !pose.transitioning ? 'seated-idle' : pose.motion === 'stand' ? 'rise' : pose.motion;
  const posture = pose.transitioning ? 'seated' : pose.posture;
  const matches = atlas.animations.filter(clip => (clip.kind === person.kind || layer === 'equipment' && clip.kind === 'generic') && clip.layer === layer
    && clip.direction === pose.direction && (clip.motion === motion || clip.motion === pose.motion || pose.posture === 'standing' && clip.motion === 'idle' || pose.posture === 'seated' && clip.motion === 'seated-idle') && clip.variant === variant
    && (clip.posture ?? (clip.motion === 'sit' ? 'seated' : 'standing')) === posture
    && (layer === 'body' ? clip.subjects === 1 && clip.includesSeat === false && (clip.includesLuggage === false || clip.includesLuggage === true)
      : clip.subjects === 0 && clip.includesSeat === false && clip.includesLuggage === true && person.luggage));
  matches.sort((a, b) => Number(b.kind === person.kind) - Number(a.kind === person.kind)
    || Number(b.variant === variant) - Number(a.variant === variant) || Number(b.motion === motion) - Number(a.motion === motion)
    || Number(a.includesLuggage) - Number(b.includesLuggage));
  return matches[0];
}

const bodyScales = new WeakMap<SceneAtlas, ReadonlyMap<string, number>>();
/** Keep one uniform source scale per identity across standing, sitting, and transition clips. */
export function passengerScale(atlas: SceneAtlas, clip: AtlasClip): number {
  let scales = bodyScales.get(atlas);
  if (!scales) {
    scales = new Map(atlas.animations.filter(animation => animation.layer === 'body' && animation.motion === 'idle' && animation.posture !== 'seated')
      .map(animation => [`${animation.kind}/${animation.variant}`, animation.renderScale ?? 1]));
    bodyScales.set(atlas, scales);
  }
  return scales.get(`${clip.kind}/${clip.variant}`) ?? clip.renderScale ?? 1;
}


/** Logical seats are grouped for artwork only; occupancy and all model coordinates stay independent. */
export function seatRuns(seats: readonly Seat[]): Seat[][] {
  const runs: Seat[][] = [];
  for (const seat of [...seats].sort((a, b) => a.z - b.z || a.x - b.x)) {
    const run = runs.at(-1), previous = run?.at(-1);
    if (!run || !previous || previous.z !== seat.z || previous.priority !== seat.priority || Math.abs(seat.x - previous.x - .8) > .01) runs.push([seat]);
    else run.push(seat);
  }
  return runs;
}
