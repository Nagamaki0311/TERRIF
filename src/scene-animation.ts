import type { Passenger } from './sim';

export type Direction = 'north' | 'east' | 'south' | 'west';
export type Motion = 'idle' | 'walk' | 'sit' | 'stand' | Passenger['activity'];
export type RenderPose = { direction: Direction; motion: Motion; posture: 'standing' | 'seated'; seconds: number; phase: number; seated: number; transitioning: boolean };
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
    actor.pose.direction = this.direction(person);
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

export type AtlasFrame = { id: string; x: number; y: number; width: number; height: number; pivotX: number; pivotY: number; duration: number };
export type AtlasClip = { id: string; kind: string; direction: Direction; motion: string; frames: string[]; loop: boolean; layer: string;
  variant?: string; posture?: 'standing' | 'seated'; subjects?: number; includesSeat?: boolean; includesLuggage?: boolean;
  renderScale?: number; offsetX?: number; offsetY?: number };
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
    const frames = clip.frames.map(id => frameById.get(id)!);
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
