import type { Incident, ReactionKind, Vec, World } from './sim.ts';
import { incidentLevel } from './sim.ts';

export type CartoonBeat = 'pop' | 'impact' | 'burst' | 'steam' | 'stars' | 'scuffle' | 'resolve';
type Mark = 'hit' | 'burst' | 'smoke' | 'cloud' | 'star' | 'orbit' | 'anger' | 'steam' | 'sweat' | 'surprise' | 'puzzled' | 'dash' | 'echo' | 'tired';
type Shot = { mark: Mark; point: Vec; rider?: string; height: number; at: number; duration: number; scale: number; sound?: CartoonBeat; played?: boolean; gesture?: ReactionKind };
type Observed = { stage?: string; people: Set<string>; lastAt: number };
type Subject = { point: Vec; height: number };
type RenderShot = Shot & { frame: number };
const contact = /^(bag-touch|front-tight|blocked|seat-taken|prop-block)$/;
const raisedVoice = /^(complaint|noise-request|confrontation)$/;
const reactionArt: Partial<Record<ReactionKind, [Mark, CartoonBeat?]>> = {
  surprise: ['surprise','stars'], look: ['puzzled'], withdraw: ['dash'], stumble: ['orbit','stars'],
  complain: ['anger','steam'], reply: ['steam'], shrug: ['puzzled'], calm: ['sweat'],
  'square-off': ['anger'], parry: ['hit','impact'], retreat: ['sweat'], wake: ['surprise'],
  'pick-up': ['star','pop'],
};
const maxShots = 36;
export function usesCartoonSound(event: Incident): boolean {
  return contact.test(event.type) || raisedVoice.test(event.type) || (event.type === 'avoid' && !!event.parentId) ||
    (!!event.special && (event.special.kind === 'duel' || event.special.kind === 'brawl' ||
      (event.special.stage !== 'omen' && incidentLevel(event) >= 3)));
}

/** Projected presentation only. Derives edges from recorded actors, observed sites, and causal ids. */
export class CartoonTrack {
  private world: World | null = null;
  private clock = 0;
  private shots: Shot[] = [];
  private observed = new Map<string, Observed>();
  private cues = new Map<string, { key: string; anticipation: number }>();
  private scuffleBeat = -Infinity;
  private baselinePending = true;

  update(world: World, elapsed: number, rate: number, reduced: boolean, sound?: (beat: CartoonBeat, scale: number) => void): void {
    if (world !== this.world) {
      this.world = world;
      this.clock = 0;
      this.shots = [];
      this.observed.clear();
      this.cues.clear();
      this.scuffleBeat = -Infinity;
      this.baselinePending = true;
    }
    if (world.paused || world.phase === 'finished') return;
    const first = this.baselinePending;
    this.baselinePending = false;
    // At fast speeds keep each drawing readable in real time; never advance the simulation here.
    this.clock += elapsed * Math.min(1.55, Math.max(1, rate));
    this.shots = this.shots.filter(shot => this.clock < shot.at + shot.duration);
    const incidents = world.incidents.slice(-32);
    const riders = new Map(world.passengers.map(rider => [rider.id, rider]));
    const riderIds = new Set(riders.keys());
    const activeCueIds = new Set<string>();
    const previousObservation = (event: Incident): Observed | undefined => {
      const ids = [event.parentId, event.special?.carrierId, ...event.special?.links ?? []];
      return ids.reduce<Observed | undefined>((latest, id) => {
        const found = id ? this.observed.get(id) : undefined;
        return found && (!latest || found.lastAt > latest.lastAt) ? found : latest;
      }, undefined);
    };
    for (const event of incidents) {
      const old = this.observed.get(event.id);
      const stage = event.special?.stage ?? event.status;
      const next = old ?? { people: new Set<string>(), lastAt: -Infinity };
      const level = incidentLevel(event);
      const participants = event.affectedIds ?? event.participants;
      const newPeople = participants.filter(id => !next.people.has(id));
      const recent = world.time - event.time <= 1.3;
      const live = event.status === 'active';
      const justSettled = stage === 'settling' && old && old.stage !== stage;
      const showing = live && (!first || recent || Boolean(event.special)) || justSettled;
      const linked = previousObservation(event);
      let at = linked ? Math.min(this.clock + .48, Math.max(this.clock, linked.lastAt + .18)) : this.clock;
      const add = (mark: Mark, height: number, duration: number, scale: number, beat?: CartoonBeat, point = event.point, rider?: string, gesture?: ReactionKind) => {
        this.add({ mark, height, duration, scale, sound: beat, point, rider, at, gesture }, reduced);
        next.lastAt = Math.max(next.lastAt, at);
      };
      const kind = event.special?.kind;
      if (showing && stage !== old?.stage) {
        if (kind === 'duel' || kind === 'brawl') {
          if (stage === 'omen' || stage === 'developing') {
            for (const id of event.special?.contestants?.slice(0, 4) ?? []) {
              if (riderIds.has(id)) add('steam', 1.5, .85, .55, id === event.special?.contestants?.[0] ? 'steam' : undefined, event.point, id);
              at += .08;
            }
          } else if (stage === 'peak') {
            add('burst', .84, .55, kind === 'brawl' ? 1.15 : .8, 'burst');
            at += .12;
            add('smoke', .42, 1, .85);
            add('star', 1.12, .78, .8);
          } else {
            add('smoke', .38, 1.15, .85, 'resolve');
            for (const id of event.special?.contestants?.slice(0, 4) ?? []) {
              at += .12;
              if (riderIds.has(id)) add('tired', 1.65, .9, .6, undefined, event.point, id);
            }
          }
        } else if (stage !== 'omen' && stage !== 'settling') {
          if (contact.test(event.type)) add('hit', .71, .47, level > 2 ? .88 : .62, 'impact');
          else if (raisedVoice.test(event.type)) add('anger', 1.36, .73, .63, 'steam');
          else if (event.type === 'avoid' && event.parentId && riderIds.has(event.participants[0])) {
            add('dash', .7, .56, .55, 'pop', event.point, event.participants[0], 'withdraw');
          } else if (event.special && level >= 3) add('burst', 1, .72, level >= 5 ? 1.15 : .72, 'burst');
        }
      }
      if (live && stage === 'peak' && kind === 'brawl' && this.clock - this.scuffleBeat > .57) {
        this.scuffleBeat = this.clock;
        const actor = event.special?.contestants?.find(id => riderIds.has(id));
        if (actor) add('hit', .78, .34, .62, 'scuffle', event.point, actor);
      }
      if (live && showing && stage !== 'omen' && (linked || level >= 3 || raisedVoice.test(event.type))) {
        const informed = newPeople.filter(id => event.exposures?.[id] && id !== event.participants[0]).slice(0, 4);
        for (const [index, id] of informed.entries()) {
          const cue = riders.get(id)?.cue;
          // A known live cue is staged by the rider's own track below.
          if (cue && cue.until > world.time && reactionArt[cue.kind]) continue;
          at += .14;
          add('surprise', 1.61, .64, .55 + level * .045, index === 0 ? 'pop' : undefined,
            event.exposures![id]!, riderIds.has(id) ? id : undefined, 'surprise');
        }
      }
      next.stage = stage;
      for (const id of participants) next.people.add(id);
      this.observed.set(event.id, next);
    }
    for (const key of this.observed.keys()) if (!incidents.some(event => event.id === key)) this.observed.delete(key);
    for (const rider of world.passengers) {
      const cue = rider.cue;
      if (!cue || cue.until <= world.time) continue;
      // A refreshed identical cue does not replay its complete animation and sound.
      const key = `${cue.kind}:${Math.round(cue.target.x * 2)}:${Math.round(cue.target.z * 2)}`;
      activeCueIds.add(rider.id);
      if (this.cues.get(rider.id)?.key === key) continue;
      const effect = reactionArt[cue.kind];
      if (!effect || (first && !['parry','square-off'].includes(cue.kind))) {
        this.cues.set(rider.id, {key, anticipation: -Infinity});
        continue;
      }
      const associated = [...incidents].reverse().find(event => event.status === 'active' && Boolean(event.exposures?.[rider.id]));
      const trailing = associated ? this.observed.get(associated.id)?.lastAt ?? this.clock : this.clock;
      const at = Math.min(this.clock + .55, Math.max(this.clock + .13, trailing + .13));
      this.cues.set(rider.id, {key, anticipation: at - .13});
      this.add({mark: effect[0], sound: effect[1], point:rider, rider:rider.id, height: ['parry','withdraw'].includes(cue.kind) ? .88 : 1.7, scale:.52, duration:.57, at}, reduced);
      if (cue.kind === 'withdraw' || cue.kind === 'parry') this.add({mark:'echo',point:rider,height:.66,scale:.48,duration:.38,at}, reduced);
    }
    for (const id of this.cues.keys()) {
      if (!activeCueIds.has(id)) this.cues.delete(id);
    }
    let played = 0;
    for (const shot of this.shots) if (!shot.played && this.clock >= shot.at) {
      shot.played = true;
      if (!reduced && shot.sound && played++ < 2) sound?.(shot.sound, shot.scale);
    }
  }

  private add(shot: Shot, reduced: boolean): void {
    if (reduced) {
      if (['steam','smoke','dash','echo','orbit'].includes(shot.mark)) return;
      shot.duration = .55;
    }
    // Keep enough slots for genuine contest or chain landmarks under dense ordinary contact.
    const priority = shot.mark === 'burst' || shot.sound === 'scuffle' || shot.sound === 'resolve';
    if (priority && this.shots.length >= maxShots) {
      const lower = this.shots.findIndex(value => value.mark !== 'burst' && value.sound !== 'scuffle' && value.sound !== 'resolve');
      if (lower >= 0) this.shots.splice(lower, 1);
    }
    if (this.shots.length < maxShots) this.shots.push({...shot, point: { x:shot.point.x, z:shot.point.z }});
  }

  exposureGesture(riderId: string): ReactionKind | undefined {
    return this.shots.find(shot => shot.rider === riderId && shot.gesture && this.clock >= shot.at)?.gesture;
  }

  cueReady(riderId: string): boolean {
    return this.clock >= (this.cues.get(riderId)?.anticipation ?? -Infinity);
  }

  echoAlpha(riderId: string): number {
    let layers = 0;
    for (let i = this.shots.length - 1; i >= 0 && layers < 3; i--) {
      const shot = this.shots[i];
      if (shot.mark !== 'echo' || this.clock < shot.at) continue;
      layers++;
      if (shot.rider === riderId) return .19 * Math.max(0, 1 - (this.clock - shot.at) / shot.duration);
    }
    return 0;
  }

  gesturePhase(riderId: string): 1 | 2 | 3 | undefined {
    const entry = this.cues.get(riderId);
    if (!entry) return undefined;
    const elapsed = this.clock - entry.anticipation;
    if (elapsed < 0) return undefined;
    return elapsed < .13 ? 1 : elapsed < .28 ? 2 : elapsed < .5 ? 3 : undefined;
  }

  hasRiderMark(riderId: string): boolean {
    return this.shots.some(shot => shot.rider === riderId && this.clock >= shot.at && this.clock < shot.at + shot.duration);
  }

  impactShake(): number {
    for (let index = this.shots.length - 1; index >= 0; index--) {
      const shot = this.shots[index];
      const age = this.clock - shot.at;
      if (shot.mark === 'burst' && shot.scale >= 1 && age >= 0 && age < .18) {
        return Math.round((age < .06 ? -1 : age < .12 ? 1 : -.5) * 4 * (1 - age / .18));
      }
    }
    return 0;
  }

  frames(reduced: boolean): RenderShot[] {
    return this.shots.filter(shot => this.clock >= shot.at)
      .map(shot => ({...shot, frame: reduced ? 2 : Math.min(5, Math.floor((this.clock - shot.at) / shot.duration * 6))}));
  }

  render(ctx: CanvasRenderingContext2D, world: World, reduced: boolean, project: (point: Vec, h: number) => { x:number; y:number }, locate: (rider: string) => Subject | undefined): void {
    if (!reduced) for (const scuffle of world.incidents.filter(event => event.status === 'active' && event.special?.kind === 'brawl' && event.special.stage === 'peak').slice(-1)) {
      const subjects = scuffle.special?.contestants?.flatMap(id => { const value = locate(id); return value ? [value] : []; }) ?? [];
      const projected = subjects.map(subject => project(subject.point, .45)).sort((a,b) => a.x-b.x);
      if (projected.length < 3) continue;
      const frame = Math.floor(this.clock * 12) % 6;
      const centre = projected.reduce((sum,p) => ({x:sum.x+p.x/projected.length, y:sum.y+p.y/projected.length}), {x:0,y:0});
      const span = projected.at(-1)!.x - projected[0].x;
      // The large screen-space cloud briefly covers the centre, opening around
      // individual actors again on the alternating dispersal keyframes.
      if (frame !== 0 && frame !== 5) {
        drawCartoonMark(ctx, 'cloud', centre.x, centre.y - 8, frame, Math.min(3.15, 1.6 + span / 55));
      }
      for (const [i, screen] of projected.entries()) if ((i + Math.floor(frame / 2)) % 3 !== 0) {
        drawCartoonMark(ctx, 'cloud', screen.x + (i % 2 ? 6 : -6), screen.y + 2, frame, .83 + projected.length * .11);
      }
      const first = projected[0], last = projected.at(-1)!;
      drawCartoonMark(ctx, 'star', first.x - 13, first.y - 17, (frame + 2) % 6, .85);
      drawCartoonMark(ctx, 'star', last.x + 13, last.y - 29, frame, 1.13);
      if (frame === 2 || frame === 3) drawCartoonMark(ctx, 'hit', centre.x + 13, centre.y - 35, frame, 1.18);
    }
    for (const shot of this.frames(reduced)) {
      const subject = shot.rider ? locate(shot.rider) : undefined;
      const h = subject && shot.height > 1.2 ? subject.height / 27 + .11 : shot.height;
      const point = project(subject?.point ?? shot.point, h);
      drawCartoonMark(ctx, shot.mark, point.x, point.y, shot.frame, shot.scale);
    }
  }
}

const ink = '#293643', vanilla = '#fff5cd', orange = '#e68154', gold = '#f5c259';
const drawFrames = [0.50, .87, 1, .92, .74, .52];
type Point = readonly [number, number];
const smokeShapes: readonly Point[][] = [
  [[-14,3],[-15,-2],[-11,-4],[-11,-9],[-6,-11],[-2,-8],[1,-12],[7,-11],[9,-7],[14,-6],[16,-2],[14,3],[8,4],[5,7],[-1,5],[-5,7],[-9,5]],
  [[-16,2],[-16,-4],[-11,-7],[-7,-6],[-7,-11],[-1,-13],[3,-8],[7,-10],[13,-8],[13,-4],[17,-2],[16,3],[12,5],[5,3],[1,6],[-5,5],[-10,7],[-14,5]],
  [[-15,3],[-16,-1],[-12,-6],[-7,-5],[-5,-10],[1,-11],[4,-7],[7,-12],[13,-9],[12,-6],[16,-3],[17,2],[12,6],[8,5],[1,7],[-5,3],[-10,6]],
];
function polygon(ctx: CanvasRenderingContext2D, points: readonly Point[], fill: string, edge = ink): void {
  ctx.beginPath();
  for (const [i, point] of points.entries()) i ? ctx.lineTo(point[0], point[1]) : ctx.moveTo(point[0], point[1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = 1.3; ctx.stroke(); }
}
function sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color = gold): void {
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(size,size);
  polygon(ctx, [[0,-7],[2,-2],[7,-2],[3,1],[4,6],[0,3],[-4,6],[-3,1],[-7,-2],[-2,-2]], color);
  ctx.restore();
}

/** Small hand-authored, indexed silhouettes at the same local pixel scale as the character rig. */
function paintFrame(ctx: CanvasRenderingContext2D, mark: Mark, x: number, y: number, frame: number, scale: number): void {
  ctx.save();
  ctx.translate(Math.round(x),Math.round(y));
  ctx.scale(scale,scale);
  ctx.lineJoin = 'miter';
  const spread = drawFrames[frame] ?? 1;
  if (mark === 'hit' || mark === 'burst') {
    ctx.scale(spread, spread);
    const blast: Point[] = [[-20,-2],[-12,-5],[-15,-14],[-5,-10],[-1,-20],[4,-10],[13,-15],[11,-6],[22,-3],[12,2],[17,11],[6,7],[1,17],[-3,8],[-14,13],[-11,3]];
    polygon(ctx, blast, mark === 'burst' ? orange : gold);
    ctx.scale(.65,.67); polygon(ctx, blast, vanilla, '');
    if (frame > 1) {
      sparkle(ctx,-26 - frame,4,.77);
      sparkle(ctx,25 + frame,-8,.88);
    }
  } else if (mark === 'smoke' || mark === 'cloud' || mark === 'steam') {
    const bump=mark === 'cloud' ? [.9,1.02,1.14,1.03,1.17,1][frame]! : spread;
    ctx.translate(0, mark === 'steam' ? -frame * 3 : -frame);
    ctx.scale(bump, mark === 'cloud' ? .79 : bump);
    const colors=mark === 'cloud' ? ['#c5a880','#d7bd93','#eee0bb'] : ['#9fabb3','#d1d9d4','#f0eee1'];
    if (frame < 4 || mark === 'cloud') {
      polygon(ctx,smokeShapes[frame % 3]!,colors[1]!);
      polygon(ctx,[[-13,3],[-8,1],[-4,3],[2,2],[6,4],[13,1],[13,4],[6,5],[2,7],[-4,5],[-9,6]],colors[0]!,'');
      polygon(ctx,[[-8,-6],[-6,-9],[-2,-8],[1,-5],[4,-9],[8,-9],[11,-6],[5,-6],[2,-3],[-2,-4]],colors[2]!,'');
    } else {
      for (const [i, side] of [-1,1].entries()) {
        ctx.save();ctx.translate(side*(10+frame*2), -i*7);ctx.scale(.42,.42);
        polygon(ctx,smokeShapes[(frame+i)%3]!,colors[1]!);ctx.restore();
      }
    }
  } else if (mark === 'star' || mark === 'orbit') {
    for(let i=0;i<3;i++) {
      const angle=i*2.1+frame*.62;
      const radius=mark==='orbit'?16:6+frame*3;
      sparkle(ctx,Math.round(Math.cos(angle)*radius),Math.round(Math.sin(angle)*radius*.59), i===1 ? .78 : .56, i===2 ? vanilla : gold);
    }
  } else if (mark === 'anger') {
    ctx.translate(0,-frame);
    for (const [dx,dy] of [[-1,-1],[1,-1],[-1,1],[1,1]]) {
      polygon(ctx,[[dx*2,dy*1],[dx*6,dy*3],[dx*11,dy*2],[dx*10,dy*6],[dx*6,dy*7],[dx*4,dy*11],[dx*1,dy*7],[dx*2,dy*4]],'#df7866');
    }
  } else if (mark === 'sweat' || mark === 'tired') {
    ctx.translate(0,frame * 2);
    polygon(ctx, [[-4,-9],[-1,-4],[4,1],[4,5],[1,8],[-3,8],[-6,5],[-6,1]],mark === 'sweat' ? '#9cc6d9' : '#f4e3be');
    polygon(ctx, [[-4,1],[-2,0],[0,2],[-2,4],[-4,3]], vanilla, '');
    if (mark === 'tired') polygon(ctx, [[7,1],[10,2],[13,5],[12,8],[7,7],[5,4]], '#e1ded2');
  } else if (mark === 'surprise' || mark === 'puzzled') {
    ctx.scale(spread,spread);ctx.translate(0,-frame);
    if (mark === 'surprise') {
      polygon(ctx,[[-4,-13],[4,-13],[3,0],[-2,2]],gold);
      polygon(ctx,[[-2,5],[3,5],[3,9],[-3,9]],vanilla);
      sparkle(ctx,10,-9,.49);
    } else {
      polygon(ctx,[[-7,-11],[-3,-14],[4,-14],[8,-9],[7,-4],[2,0],[1,2],[-3,2],[-3,-2],[3,-6],[3,-9],[0,-10],[-4,-7]],'#bdd5c7');
      polygon(ctx,[[-3,5],[2,5],[2,9],[-3,9]],vanilla);
    }
  } else {
    const count = mark === 'dash' ? 4 : 3;
    for(let i=0;i<count;i++) {
      const length=(19-i*3)*spread;
      ctx.translate(1,4);
      polygon(ctx,[[-length-i*2,-5],[3,-7],[11,-5],[7,-3],[-length/2,-2]],i===0 ? vanilla : '#a7b7bc', i===0 ? ink : '');
    }
  }
  ctx.restore();
}

const frameAtlas = new Map<string, HTMLCanvasElement>();
/** Rasterize every local keyframe at native character resolution, then scale without interpolation. */
export function drawCartoonMark(ctx: CanvasRenderingContext2D, mark: Mark, x: number, y: number, frame: number, scale: number): void {
  const key = mark + ':' + frame;
  let cell = frameAtlas.get(key);
  if (!cell) {
    cell = document.createElement('canvas');
    cell.width = 88;
    cell.height = 68;
    const pixels = cell.getContext('2d');
    if (!pixels) return;
    paintFrame(pixels, mark, 44, 34, frame, 1);
    frameAtlas.set(key, cell);
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(cell, Math.round(x - 44 * scale), Math.round(y - 34 * scale), 88 * scale, 68 * scale);
}
