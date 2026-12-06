import { ITEMS, TRAITS, isItemId, itemDefinition, type ItemId, type TraitId, type Trainee, type Training, type RiderStats } from './economy.ts';

// ===== SECTION: Shared realtime model contract =====
export type Vec = { x: number; z: number };
export type Tool = 'guide' | 'spark' | 'draft' | 'attention';
export const TOOL_RADIUS: Readonly<Record<Tool, number>> = {guide:3, spark:2.3, draft:2.4, attention:2.5};
export type PassengerKind = '若人' | '働人' | '老人' | '客人' | '休人';
export type Activity = 'idle' | 'phone' | 'read' | 'chat' | 'sleep' | 'bagadjust' | 'yield';
export type Intent = 'seat' | 'stand' | 'exit' | 'friend' | 'avoid';
export type PassengerState = 'boarding' | 'walking' | 'standing' | 'seated' | 'waiting' | 'exiting';
export type Appearance = { skin: string; hair: string; top: string; bottom: string; style: number };
type SeatAvoidance = {
  sourceId: string; sourceKind?: string; sourceActor?: string; point: Vec; radius: number; severity: number; since: number; lastSeen: number;
  origin?: string; leftSeverity?: number; failed: Vec[]; retryAt: number; moving: boolean;
  waypoint?: Vec; remaining?: number; progressedAt?: number;
};
export interface Passenger extends Vec {
  id: string; kind: PassengerKind; age: number; appearance: Appearance;
  profileId?: string; training?: Training; awakened?: boolean; itemResponse?: { id: string; until: number };
  valueActivity?: ValueActivity;
  seatAvoidance?: SeatAvoidance;
  seatedAt?: number;
  goalProgress?: { waypoint: Vec; remaining: number; at: number };
  rejectedSeat?: { id: string; until: number };
  priorityAttention?: { seatId: string; observedAt: number; sourceId: string; cohort?: string; remarked: boolean; left?: boolean };
  stress: number; fatigue: number; state: PassengerState; activity: Activity; intent: Intent;
  seatId: string | null; targetSeatId: string | null; luggage: boolean;
  bagMode: 'none' | 'back' | 'front' | 'feet'; destination: number; friendGroup: string | null;
  goal: Vec | null; path: Vec[]; facing: number; reaction: string; reactionUntil: number;
  speed: number; personalSpace: number; patience: number; sociability: number;
  nextDecision: number; activityUntil: number; goalUntil: number; blockedFor: number;
  boardedAt: number; walked: number; avoidPoint: Vec | null; avoidUntil: number;
  helpedPassengerIds: string[]; seatSeekingAfter: number;
  causalFieldId?: string;
  guideOrigin?: Vec;
  cue?: {kind: ReactionKind; target: Vec; until: number; promptedAt?:number; itemId?:string};
  lastStimulus: number; lastIncident: number; lastSparkAt: number; sparkExposure: number;
}
export type ValueActivity = { origin: number; direct: number; spread: number };
export type ValueRole = keyof ValueActivity;
export type PassengerValue = ValueActivity & { base: number; training: number; activity: number; total: number; reward: number };
export type DepartureReward = PassengerValue & Vec & { passengerId: string; profileId?: string; station: number; time: number };
export const VALUE_ACTIVITY_CAP = 150;
export const HIGH_DEPARTURE_REWARD = 18;
export function passengerValue(rider: { training?: Training; valueActivity?: ValueActivity } = {}): PassengerValue {
  const base = 4;
  const training = ([0, 14, 31, 57, 90][(rider.training?.level ?? 1) - 1] ?? 0) + (rider.training?.talent ? 5 : 0);
  const { origin = 0, direct = 0, spread = 0 } = rider.valueActivity ?? {};
  const activity = origin + direct + spread;
  const total = base + training + activity;
  return { base, training, origin, direct, spread, activity, total, reward: Math.max(1, Math.floor(total / 8)) };
}
export interface Seat extends Vec {
  id: string; priority: boolean; end: boolean; occupantId: string | null;
  reservedBy: string | null; reservedUntil: number;
}
export interface Field extends Vec {
  id: string; itemId?: string; tool: Tool; radius: number; strength: number; startsAt: number; expiresAt: number;
}
export type ReactionKind = 'look'|'surprise'|'complain'|'reply'|'calm'|'decline'|'shrug'|'bag'|'wake'|'withdraw'|'square-off'|'parry'|'retreat'|'stumble'|'pick-up';
export type SpecialKind = 'seat-rush'|'offer-wave'|'bag-wave'|'chat-circle'|'debate'|'heads-turn'|'faceoff'|'migration'|'climate'|'exit-rush'|'friends'|'silence'|'chaos'|'duel'|'brawl';
export interface SpecialState {kind:SpecialKind;stage:'omen'|'developing'|'peak'|'settling';roles:Record<string,string>;nextAt:number;expiresAt:number;steps:number;origin:Record<string,Vec>;evidence:number; actions?:Record<string,string>; links?:string[]; carrierId?:string; contestants?:string[]; result?:'dispersed'|'mediated'|'retreated';}
export interface Incident {
  id: string; type: string; title: string; detail: string; time: number; until: number;
  point: Vec; participants: string[]; sourceRefs: string[];
  status: 'active' | 'resolved'; parentId: string | null;
  special?: SpecialState;
  valueCredit?: Record<string, { role: ValueRole; paid: number }>;
  creditedRiders?: string[]; lineage?: {id:string;title:string;time:number;type:string;sourceRefs:string[]}[]; exposures?: Record<string,Vec>; affectedIds?: string[]; cause?: string; interventionId?: string; peakLevel?: number; radius?: number; earned?: number; repeatIndex?: number; countedLevel?:number; observedAt?:number;
}
export interface Metrics {
  stress: number; crowding: number; noise: number; flow: number; incidents: number;
  affected: number; blockedSeconds: number; boarded: number; alighted: number; missed: number;
  itemsApplied?:number; itemsCleared?:number; specialCount?:number;specialScore?:number;normalScore?:number; specialKinds?:number; chaosScore?: number; interventionScore?: number; troubleCount?: number; maxChain?: number; maxAffected?: number; level1?:number;level2?:number;level3?:number;level4?:number;level5?:number; [counter: `repeat_${string}`]: number | undefined;
}
export interface Outcome {
  label: string; summary: string; totalIncidents: number; distinctTypes: number;
  affected: number; delay: number; blockedSeconds: number;
}
export interface ActiveItem extends Vec {
  id: string; kind: ItemId; startsAt: number; expiresAt: number;
}
export type FormationRider = { rider: Trainee; board: number; alight: number };
export type RiderSchedule = {profileId: string; boardStation: number; exitStation: number; status: 'scheduled'|'boarded'|'missed'};
export interface World {
  version: 1; routeRevision: 2 | 3; seed: string; time: number; duration: number; delay: number; stationIndex: number;
  phase: 'boarding' | 'running' | 'arriving' | 'finished'; paused: boolean;
  riderActivity?: Record<string,RiderStats>; items?: ActiveItem[]; nextItemId?: number; crowdItemId?: string; roster?: Trainee[]; returnedProfiles?: string[]; rosterSchedule?: RiderSchedule[]; recoveredItems?: {id:string;kind:'bottle'|'luggage'}[];
  scoreHistoryStartsAt?:number; highlights?: Incident[];
  boardingPlan?: 2; departureRewards?: DepartureReward[];
  priorityObservations?: Record<string, { exposures: number; looks: number; remarks: number }>;
  passengers: Passenger[]; seats: Seat[]; fields: Field[]; incidents: Incident[];
  metrics: Metrics; outcome: Outcome | null;
  step: number; accumulator: number; rng: { spawn: number; behavior: number };
  nextId: number; nextIncidentId: number; nextFieldId: number; nextInterventionAt: number;
  stopStartedAt: number; boardingRemaining: number; nextBoardingAt: number;
  affectedIds: string[]; incidentTypes: string[]; checks: number;
}
export const CAR_LENGTH = 24;
export const CAR_WIDTH = 3.6;
export const AISLE_HALF_WIDTH = .7;
export const SEAT_ROW_Z = 1.44;
export const BODY_RADIUS = .24;
const INTERIOR_Z = 1.59;
const MIN_Z = -2.31;
const EXIT_Z = -2.22;
export const STATIONS = ['椿ヶ瀬', '赤鐘台', '雲雀原', '錦野中央', '茶ノ辻', '新鶴見坂', '天ノ川都心'] as const;
const TERMINAL = STATIONS.length - 1;
export const DOORS: readonly Vec[] = [-9, -3, 3, 9].map(x => ({ x, z: -CAR_WIDTH / 2 }));
const PREVIOUS_STOP_TIMES = [0, 510, 810, 1230, 1620, 1870, 2100];
const STOP_TIMES = PREVIOUS_STOP_TIMES.map((arrival, index) =>
  index === 0 ? 0 : (arrival + 90 + (index - 1) * 18) / 2);
const stopTimes = (world: World | null) => world?.routeRevision === 3 ? STOP_TIMES : PREVIOUS_STOP_TIMES;
const LEGACY_STOP_TIMES = [0, 210, 510, 810, 1230, 1620, 1870, 2100];
const LEGACY_BOARDINGS = [8, 10, 12, 12, 5, 2, 0];
const BOARDINGS = [9, 11, 13, 13, 6, 3, 0];
const STEP = 0.1;
const DOOR_BAY_DEPTH = 1.24;
const SEAT_LEASE_SECONDS = 6;

function doorBay(point: Vec): boolean {
  return Math.abs(point.z) > AISLE_HALF_WIDTH && DOORS.some(door => Math.abs(point.x - door.x) < .9);
}
function doorwayTraffic(w: World, point: Vec): boolean {
  return point.z < 0 && w.phase !== 'running' && doorBay(point);
}


// ===== SECTION: Deterministic generation and local perception =====
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.z - b.z);
const trait = (p: Passenger, key: TraitId) => Math.min(5, ((p.training?.traits[key] ?? 0) + (p.training?.talent===key ? 1 : 0)) * (p.awakened ? 1.25 : 1));
function hash(seed: string): number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h || 1;
}
function random(w: World, stream: 'spawn' | 'behavior' = 'behavior'): number {
  let v = w.rng[stream];
  v ^= v << 13; v ^= v >>> 17; v ^= v << 5;
  w.rng[stream] = v >>> 0;
  return (v >>> 0) / 4294967296;
}
function makeSeats(rowZ = SEAT_ROW_Z): Seat[] {
  const seats: Seat[] = [];
  for (const z of [-rowZ, rowZ]) {
    const xs = Array.from({ length: 29 }, (_, i) => -11.2 + i * 0.8)
      .filter(x => DOORS.every(door => Math.abs(x - door.x) > 1));
    for (let i = 0; i < xs.length; i++) seats.push({
      id: `s${seats.length}`, x: Math.round(xs[i] * 100) / 100, z,
      priority: Math.abs(xs[i]) > 9.5,
      end: i === 0 || i === xs.length - 1 || xs[i] - xs[i - 1] > 1 || xs[i + 1] - xs[i] > 1,
      occupantId: null, reservedBy: null, reservedUntil: 0,
    });
  }
  return seats;
}
function makePassenger(w: World, x: number, z: number, boarding: boolean): Passenger {
  const draw = random(w, 'spawn');
  const kind: PassengerKind = draw < .2 ? '若人' : draw < .6 ? '働人' : draw < .74 ? '老人' : draw < .9 ? '客人' : '休人';
  const ages = kind === '若人' ? [10, 20] : kind === '働人' ? [10, 20, 30, 40, 50, 60]
    : kind === '老人' ? [60, 70, 80, 90] : [10, 20, 30, 40, 50, 60, 70, 80, 90];
  const age = ages[Math.floor(random(w, 'spawn') * ages.length)];
  const luggage = random(w, 'spawn') < (kind === '客人' ? .55 : .23);
  const id = `p${w.nextId++}`;
  const destination = random(w, 'spawn') < .87 ? TERMINAL
    : Math.min(TERMINAL, w.stationIndex + 1 + Math.floor(random(w, 'spawn') * (TERMINAL - w.stationIndex)));
  const colors = ['#4b83ab', '#b85d4e', '#d7ad47', '#6b9b87', '#8b70ae', '#c58d72'];
  const person: Passenger = {
    id, kind, age, x, z, appearance: { skin: ['#e3b58d', '#c58f70', '#efc9a8'][Math.floor(random(w, 'spawn') * 3)],
      hair: age >= 60 ? '#aeb4b7' : ['#27303c', '#4c362b', '#76533e'][Math.floor(random(w, 'spawn') * 3)],
      top: colors[Math.floor(random(w, 'spawn') * colors.length)], bottom: '#26374a', style: Math.floor(random(w, 'spawn') * 4) },
    stress: 5 + random(w, 'spawn') * 14, fatigue: 15 + random(w, 'spawn') * 35 + (age >= 60 ? 18 : 0),
    state: boarding ? 'boarding' : 'standing', activity: random(w, 'spawn') < .55 ? 'phone' : 'idle', intent: 'stand',
    seatId: null, targetSeatId: null, luggage, bagMode: luggage ? 'back' : 'none', destination, friendGroup: null,
    goal: null, path: [], facing: 0, reaction: '', reactionUntil: 0,
    speed: .72 + random(w, 'spawn') * .35 - (age >= 70 ? .16 : 0),
    personalSpace: .6 + random(w, 'spawn') * .35, patience: .25 + random(w, 'spawn') * .7,
    sociability: random(w, 'spawn'), nextDecision: w.time + .4 + random(w, 'spawn') * 1.5,
    activityUntil: w.time + 8 + random(w, 'spawn') * 18, goalUntil: 0, blockedFor: 0,
    boardedAt: w.stationIndex, walked: 0, avoidPoint: null, avoidUntil: 0,
    helpedPassengerIds: [], seatSeekingAfter: 0, lastStimulus: -100, lastIncident: -100, lastSparkAt: -100, sparkExposure: 0,
  };
  const schedule = w.rosterSchedule?.find(entry=>entry.status==='scheduled'&&entry.boardStation===w.stationIndex);
  const member = schedule && w.roster?.find(rider=>rider.id===schedule.profileId);
  if (member && schedule) {
    schedule.status='boarded';
    person.profileId = member.id;
    recordRiderBoarded(w, member.id);
    person.kind = member.kind;
    person.age = member.age;
    person.appearance = { ...member.appearance };
    person.training = structuredClone(member.training);
    if (member.temperament) Object.assign(person,member.temperament);
    person.destination = schedule.exitStation;
    person.speed = clamp(person.speed - (member.age >= 70 ? .08 : 0), .52, 1.1);
    (w.returnedProfiles ??= []).push(member.id);
  }
  return person;
}
export function recordRiderBoarded(world: World, profileId: string): void {
  ((world.riderActivity ??= {})[profileId] ??= {}).rides = 1;
}
export function planRoster(seed:string, roster: readonly (Trainee|FormationRider)[]): RiderSchedule[] {
  return roster.slice(0,10).map((member,i)=>{
    if ('rider' in member) return {profileId:member.rider.id,boardStation:member.board,exitStation:member.alight,status:'scheduled'};
    const boardStation=i===0?0:1+hash(seed+member.id)%3;
    const exitStation=Math.min(TERMINAL,boardStation+2+hash(member.id+seed)%(TERMINAL-boardStation-1));
    return {profileId:member.id,boardStation,exitStation,status:'scheduled'};
  });
}
export function createWorld(seed: string, roster: readonly (Trainee|FormationRider)[] = []): World {
  const cleanSeed = String(seed).slice(0, 80) || 'train';
  const w: World = {
    version: 1, routeRevision: 3, seed: cleanSeed, time: 0, duration: STOP_TIMES[TERMINAL], delay: 0, stationIndex: 0, phase: 'boarding', paused: false,
    passengers: [], seats: makeSeats(), fields: [], incidents: [], boardingPlan: 2,
    ...(roster.length ? { roster: structuredClone(roster.slice(0, 10).map(member=>'rider' in member?member.rider:member)), returnedProfiles: [], rosterSchedule:planRoster(cleanSeed,roster) } : {}),
    metrics: { stress: 0, crowding: 0, noise: 0, flow: 100, incidents: 0, affected: 0, blockedSeconds: 0, boarded: 0, alighted: 0, missed: 0 },
    outcome: null, step: 0, accumulator: 0, rng: { spawn: hash(cleanSeed + ':spawn'), behavior: hash(cleanSeed + ':behavior') },
    nextId: 0, nextIncidentId: 0, nextFieldId: 0, nextInterventionAt: 0,
    stopStartedAt: 0, boardingRemaining: BOARDINGS[0], nextBoardingAt: 2,
    affectedIds: [], incidentTypes: [], checks: 0,
  };
  const count = Math.round((35 + Math.floor(random(w, 'spawn') * 11)) * 1.2);
  const ranked = [...w.seats].sort((a, b) => Number(b.end) - Number(a.end) || Math.abs(b.x) - Math.abs(a.x));
  for (let i = 0; i < count; i++) {
    const seated = i < Math.floor(count * .48);
    const standingIndex = i - Math.floor(count * .48);
    const p = makePassenger(w, seated ? ranked[i].x : -10.6 + (standingIndex % 15) * 1.51,
      seated ? ranked[i].z : (Math.floor(standingIndex / 15) % 2 ? .35 : -.35), false);
    if (seated) {
      p.state = 'seated'; p.seatId = ranked[i].id; p.intent = 'seat'; p.facing = p.z < 0 ? 0 : Math.PI;
      ranked[i].occupantId = p.id; p.bagMode = p.luggage ? 'feet' : 'none';
    }
    if (i % 12 < 2) p.friendGroup = `g${Math.floor(i / 12)}`;
    w.passengers.push(p);
  }
  updateMetrics(w);
  return w;
}

type Grid = Map<number, Map<number, Passenger[]>>;
function buildGrid(w: World): Grid {
  const grid: Grid = new Map();
  for (const p of w.passengers) {
    const x = Math.floor(p.x / 2), z = Math.floor(p.z / 2);
    let column = grid.get(x);
    if (!column) grid.set(x, column = new Map());
    let cell = column.get(z);
    if (!cell) column.set(z, cell = []);
    cell.push(p);
  }
  return grid;
}
function near(w: World, grid: Grid, point: Vec, radius: number, exclude?: string,
              result: Passenger[] = [], ranges?: number[]): Passenger[] {
  result.length = 0;
  if (ranges) ranges.length = 0;
  const range = Math.ceil(radius / 2), bx = Math.floor(point.x / 2), bz = Math.floor(point.z / 2);
  for (let x = bx - range; x <= bx + range; x++) {
    const column = grid.get(x);
    if (!column) continue;
    for (let z = bz - range; z <= bz + range; z++) {
      const cell = column.get(z);
      if (!cell) continue;
      w.checks += cell.length;
      for (const p of cell) {
        if (p.id === exclude) continue;
        const dx = point.x - p.x, dz = point.z - p.z;
        // Only reject outside the bounding square. Keep Math.hypot and its
        // original strict comparison for every possible circular match.
        if (Math.abs(dx) >= radius || Math.abs(dz) >= radius) continue;
        const distance = Math.hypot(dx, dz);
        if (!(distance < radius)) continue;
        result.push(p);
        if (ranges) ranges.push(distance);
      }
    }
  }
  return result;
}
// Search indexes describe the current incident array in its original order.
// A tick owns them; loading or editing snapshots between calls cannot stale them.
const incidentIndexes = new WeakMap<World, IncidentIndex>();
class IncidentIndex {
  readonly byId = new Map<string, Incident>();
  readonly byType = new Map<string, Incident[]>();
  readonly byParent = new Map<string, Incident[]>();

  constructor(events: Incident[]) {
    for (const event of events) this.add(event);
  }

  add(event: Incident): void {
    this.byId.set(event.id, event);
    this.append(this.byType, event.type, event);
    if (event.parentId) this.append(this.byParent, event.parentId, event);
  }

  remove(event: Incident): void {
    this.byId.delete(event.id);
    this.removeOldest(this.byType, event.type);
    if (event.parentId) this.removeOldest(this.byParent, event.parentId);
  }

  private append(buckets: Map<string, Incident[]>, key: string, event: Incident): void {
    const bucket = buckets.get(key);
    if (bucket) bucket.push(event);
    else buckets.set(key, [event]);
  }

  private removeOldest(buckets: Map<string, Incident[]>, key: string): void {
    const bucket = buckets.get(key)!;
    bucket.shift();
    if (!bucket.length) buckets.delete(key);
  }
}
function incidentsOfType(w: World, type: string): readonly Incident[] {
  const index = incidentIndexes.get(w);
  return index ? index.byType.get(type) ?? NO_INCIDENTS : w.incidents.filter(event => event.type === type);
}
function incidentById(w: World, id: string): Incident | undefined {
  const index = incidentIndexes.get(w);
  return index ? index.byId.get(id) : w.incidents.find(event => event.id === id);
}
const NO_INCIDENTS: readonly Incident[] = [];
function appendIncident(w: World, event: Incident): Incident | undefined {
  const index = incidentIndexes.get(w);
  w.incidents.push(event);
  index?.add(event);
  if (w.incidents.length <= 240) return;
  const oldest = w.incidents.shift()!;
  index?.remove(oldest);
  return oldest;
}
function react(w: World, p: Passenger, text: string, duration = 3): void {
  p.reaction = text; p.reactionUntil = w.time + duration;
}
function incident(w: World, type: string, title: string, detail: string, p: Passenger, others: Passenger[], refs: string[], duration = 10, parentId: string | null = null, itemCause?:string): Incident | undefined {
  if(!parentId && type==='blocked' && p.intent==='avoid')parentId=w.incidents.find(e=>['avoid','draft'].includes(e.type)&&e.status==='active'&&e.participants.includes(p.id))?.id??null;
  const sameType = incidentsOfType(w, type);
  const group = TROUBLE_TYPES.has(type) ? sameType.find(e=>!e.special&&w.time-e.time<76&&w.time-e.until<18&&distance(e.point,p)<2.2&&e.parentId===parentId&&(!itemCause||e.interventionId===itemCause)) : undefined;
  if(group){
    group.status='active';group.until=Math.max(group.until,Math.min(group.time+90,w.time+8));
    for(const person of [p,...others])if(!(group.affectedIds??group.participants).includes(person.id)){(group.affectedIds??(group.affectedIds=[...group.participants])).push(person.id);(group.exposures??={})[person.id]={x:person.x,z:person.z};group.radius=Math.max(group.radius??0,distance(group.point,person));}
    for(const id of group.affectedIds??group.participants)if(!w.affectedIds.includes(id))w.affectedIds.push(id);
    for (const person of [p, ...directValueActors(type,p,others)]) markValueActor(group, person.id, 'direct');
    if(group.valueCredit) awardPassengerValue(w,group,incidentLevel(group));
    p.lastIncident=w.time;return group;
  }
  const existing = sameType.find(event => event.participants[0] === p.id && (event.status === 'active' || w.time - event.time < 35));
  if (existing) return;
  const archived = appendIncident(w, { id: `e${w.nextIncidentId++}`, type, title, detail, time: w.time, until: w.time + duration,
    point: { x: p.x, z: p.z }, participants: [p.id, ...others.map(other => other.id)], sourceRefs: refs,
    status: 'active', parentId, exposures: Object.fromEntries([p,...others].map(o=>[o.id,{x:o.x,z:o.z}])), affectedIds: [p.id, ...others.map(other => other.id)], cause: parentId ? '乗客の反応による波及' : type,
    interventionId: itemCause ?? (type==='blocked' && (p.causalFieldId||others.some(o=>o.causalFieldId)) ? p.causalFieldId??others.find(o=>o.causalFieldId)?.causalFieldId : type==='draft' ? (()=>{const field=w.fields.find(f=>f.tool==='draft'&&distance(f,p)<f.radius);return field?.itemId??field?.id;})() : type==='noise-request' && others.some(o=>w.time-o.lastSparkAt<22&&o.activity==='chat') ? (()=>{const talker=others.find(o=>w.time-o.lastSparkAt<22&&o.activity==='chat')!;return talker.itemResponse&&itemKindOf(talker.itemResponse.id)==='topic'&&talker.itemResponse.until>=w.time?talker.itemResponse.id:`spark-${talker.id}-${talker.lastSparkAt}`;})() : undefined), observedAt: w.time, peakLevel: 1, radius: Math.max(0,...others.map(o=>distance(p,o))) });
  if (archived && (TROUBLE_TYPES.has(archived.type)||archived.special&&archived.special.stage!=='omen')) w.highlights=[...(w.highlights??[]),archived].sort((a,b)=>(b.earned??0)-(a.earned??0)).slice(0,6);
  const created=w.incidents.at(-1)!;
  if(parentId){const parent=incidentById(w,parentId);if(parent){created.lineage=[...parent.lineage??[],{id:parent.id,title:parent.title,time:parent.time,type:parent.type,sourceRefs:[...parent.sourceRefs]}].slice(-8);parent.until=Math.max(parent.until,Math.min(2500,parent.time+120,created.until));created.interventionId??=parent.interventionId;}}
  if (TROUBLE_TYPES.has(type) || type==='offer') {
    created.valueCredit = {};
    markValueActor(created, p.id, parentId ? 'spread' : 'origin');
    for (const person of directValueActors(type,p,others)) markValueActor(created, person.id, 'direct');
  }
  if(TROUBLE_TYPES.has(type)){created.repeatIndex=w.metrics[`repeat_${type}`]??0;w.metrics[`repeat_${type}`]=(created.repeatIndex??0)+1;w.metrics.troubleCount=(w.metrics.troubleCount??0)+1;}
  if (type==='offer') awardPassengerValue(w, created, 1);
  refreshScores(w,[created]);
  w.metrics.incidents++;
  for (const id of [p.id, ...others.map(other => other.id)]) if (!w.affectedIds.includes(id)) w.affectedIds.push(id);
  if (!w.incidentTypes.includes(type)) w.incidentTypes.push(type);
  if(TROUBLE_TYPES.has(type))p.lastIncident = w.time;
  return created;
}
function releaseSeat(w: World, p: Passenger): void {
  if (p.seatId) {
    if(p.priorityAttention) p.priorityAttention.left = true;
    const seat = w.seats.find(seat => seat.id === p.seatId);
    if (seat?.occupantId === p.id) seat.occupantId = null;
  }
  for (const seat of w.seats) if (seat.reservedBy === p.id) { seat.reservedBy = null; seat.reservedUntil = 0; }
  p.seatId = null;
}
function plan(w: World, p: Passenger, goal: Vec, intent: Intent): void {
  if (p.seatId || p.intent === 'seat' || p.seatAvoidance?.moving) releaseSeat(w, p);
  if (p.seatAvoidance) p.seatAvoidance.moving = false;
  if (intent !== 'seat') p.targetSeatId = null;
  p.causalFieldId=undefined;p.guideOrigin=undefined;
  delete p.goalProgress;
  p.goal = { x: goal.x, z: goal.z }; p.intent = intent; p.goalUntil = w.time + 24; p.blockedFor = 0;
  p.state = intent === 'exit' ? 'exiting' : 'walking';
  const lane = p.z < 0 ? -.35 : .35;
  p.path = [];
  if (intent === 'exit') {
    // Once a rider reaches a door approach, keep moving outward. Sending them
    // back to the central aisle on every replan reverses the head of the queue.
    if (w.phase === 'boarding' && w.stationIndex === TERMINAL) {
      // Two approach lanes fit inside the open doorway. Keeping riders on
      // their side avoids jams when both lines aim for the same point.
      const mouth = goal.x + (p.x < goal.x ? -.48 : .48);
      const exitLane = p.z < -.12 ? -.48 : .32;
      if (Math.abs(p.x - mouth) > .65) {
        if (Math.abs(p.z - exitLane) > .2) p.path.push({x: p.x, z: exitLane});
        p.path.push({x: mouth, z: exitLane});
      }
      p.path.push({x: mouth, z: goal.z});
      return;
    }
    if (Math.abs(goal.x - p.x) > .9) {
      const exitLane = goal.x > p.x ? -.6 : .15;
      if (Math.abs(p.z - exitLane) > .2) p.path.push({ x: p.x, z: exitLane });
      p.path.push({ x: goal.x, z: exitLane });
    }
    p.path.push({ x: goal.x, z: goal.z });
    return;
  }
  p.path = aislePath(p, goal, lane, intent === 'seat', false);
  if (intent === 'seat' && p.targetSeatId) {
    const seat = w.seats.find(seat => seat.id === p.targetSeatId);
    if (seat && !seat.occupantId && !seat.reservedBy) {
      seat.reservedBy = p.id;
      seat.reservedUntil = w.time + SEAT_LEASE_SECONDS;
    }
  }
}
function aislePath(p: Vec, goal: Vec, lane: number, seat: boolean, changeLane = true): Vec[] {
  const path: Vec[] = [];
  if (Math.abs(p.z) > .93 || Math.abs(p.z) > AISLE_HALF_WIDTH && doorBay(p) && Math.abs(goal.x - p.x) > .7 || changeLane && Math.abs(p.z - lane) > .35 && Math.abs(goal.x - p.x) > .8) path.push({ x: p.x, z: lane });
  if (Math.abs(goal.x - p.x) > .8) path.push({ x: goal.x, z: lane });
  if (seat) path.push({ x: goal.x, z: Math.sign(goal.z) * .9 });
  path.push({ x: goal.x, z: goal.z });
  return path;
}
function bayGoals(w: World, p: Vec, reach: number): Vec[] {
  const candidates: Vec[] = [];
  for (const door of DOORS) {
    if (Math.abs(door.x - p.x) > reach) continue;
    for (const x of [door.x - .34, door.x + .34]) {
      candidates.push({ x, z: DOOR_BAY_DEPTH });
      if (w.phase === 'running') candidates.push({ x, z: -DOOR_BAY_DEPTH });
    }
  }
  return candidates;
}
function standGoal(w: World, p: Passenger, grid: Grid, away?: Vec, choice?: {field: Field; changed?: boolean}): Vec {
  const candidates: Vec[] = [{ x: p.x, z: clamp(p.z, -AISLE_HALF_WIDTH, AISLE_HALF_WIDTH) }];
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    candidates.push({ x: clamp(p.x + Math.cos(angle) * 1.3, -11.4, 11.4), z: clamp(p.z + Math.sin(angle) * .7, -AISLE_HALF_WIDTH, AISLE_HALF_WIDTH) });
  }
  for (const point of bayGoals(w, p, 3)) candidates.push(point);
  let best = candidates[0], bestValue = -Infinity;
  let withoutField = best, withoutFieldValue = -Infinity;
  for (const point of candidates) {
    let value = -near(w, grid, point, .85, p.id).length * 2 - distance(point, p) * .3;
    if (away) value += Math.min(3, distance(point, away)) * 1.6;
    if (doorBay(point)) value -= .35;
    let selectedInfluence=0;
    for (const field of w.fields) {
      const influence = Math.max(0, 1 - distance(point, field) / field.radius);
      const preference=influence*(field.tool==='guide'?2.6+p.sociability*2:field.tool==='draft'?-4:0);
      if(field===choice?.field)selectedInfluence=preference;
      value+=preference;
    }
    if (p.avoidPoint && p.avoidUntil > w.time) value += Math.min(3, distance(point, p.avoidPoint));
    value += random(w) * .08;
    if (value > bestValue) { best = point; bestValue = value; }
    if(value-selectedInfluence>withoutFieldValue){withoutField=point;withoutFieldValue=value-selectedInfluence;}
  }
  if(choice)choice.changed=distance(best,withoutField)>.2;
  return best;
}

// ===== SECTION: Seated avoidance and progress recovery =====
const CONFRONTATION_TYPES = ['special:brawl', 'special:duel'] as const;
type SeatThreat = { id: string; kind: string; actor?: string; point: Vec; radius: number; severity: number; draft?: Field; event?: Incident };

function activeSeatThreat(w: World, sourceId: string): boolean {
  return w.fields.some(field => field.id === sourceId)
    || incidentById(w, sourceId)?.status === 'active'
    || (incidentIndexes.get(w)?.byParent.get(sourceId) ?? NO_INCIDENTS)
      .some(event => event.type === 'complaint' && event.status === 'active');
}

function seatThreat(w: World, p: Passenger, draft?: Field, disturbance?: Incident): SeatThreat | undefined {
  for (const kind of CONFRONTATION_TYPES) {
    const event = incidentsOfType(w, kind).find(event => event.status === 'active' && event.special?.stage !== 'omen'
      && distance(event.point, p) < 2.4);
    if (event) return { id: event.id, kind: event.type, point: event.point, radius: 2.4, severity: 100, event };
  }
  const wind = draft ? 20 + 34 * (1 - distance(draft, p) / draft.radius) * draft.strength : 0;
  const noise = disturbance ? 22 + 30 * (1 - distance(disturbance.point, p) / 2.4) : 0;
  if (draft && wind >= noise) return { id: draft.id, kind: 'draft', point: draft, radius: draft.radius, severity: wind, draft };
  if (disturbance) return { id: disturbance.parentId ?? disturbance.id, kind: 'complaint', actor: disturbance.participants[0], point: disturbance.point, radius: 2.4, severity: noise, event: disturbance };
}

function pointToSegment(point: Vec, from: Vec, to: Vec): number {
  const dx = to.x - from.x, dz = to.z - from.z;
  const amount = clamp(((point.x - from.x) * dx + (point.z - from.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(point.x - from.x - amount * dx, point.z - from.z - amount * dz);
}

function stationaryAisleLimits(w: World, p: Passenger, grid: Grid): { left: number; right: number } {
  // A single stationary rider is a local steering problem. Only a transverse
  // wall of bodies can rule out the rest of the aisle before we stand up.
  const stationary = near(w, grid, p, 7.7, p.id).filter(other => !other.goal && !other.seatId
    && Math.abs(other.z) <= AISLE_HALF_WIDTH + BODY_RADIUS * 2);
  const diameter = BODY_RADIUS * 2;
  const blocked = (x: number) => {
    const doorBay = DOORS.some(door => Math.abs(door.x - x) < .9);
    let edge = doorBay ? -INTERIOR_Z : -AISLE_HALF_WIDTH;
    const farEdge = doorBay ? INTERIOR_Z : AISLE_HALF_WIDTH;
    const intervals: { start: number; end: number }[] = [];
    for (const rider of stationary) {
      const offset = Math.abs(rider.x - x);
      if (offset >= diameter) continue;
      const half = Math.sqrt(diameter * diameter - offset * offset);
      intervals.push({ start: rider.z - half, end: rider.z + half });
    }
    intervals.sort((a, b) => a.start - b.start);
    for (const interval of intervals) {
      if (interval.start >= edge) return false;
      edge = Math.max(edge, interval.end);
      if (edge > farEdge) return true;
    }
    return false;
  };
  const limits = { left: -Infinity, right: Infinity };
  if (stationary.length < 2) return limits;
  for (const direction of [-1, 1]) {
    for (let offset = .5; offset <= 7; offset += .25) {
      const x = p.x + direction * offset;
      if (Math.abs(x) > 11.7) break;
      if (blocked(x)) {
        if (direction < 0) limits.left = x;
        else limits.right = x;
        break;
      }
    }
  }
  return limits;
}

function startSeatAvoidance(w: World, p: Passenger, grid: Grid, memory: SeatAvoidance): boolean {
  const away = memory.point;
  const required = Math.max(memory.radius + .15, distance(away, p) + (p.seatId ? .55 : -.25));
  const props = w.items?.filter(item => item.kind === 'luggage' || item.kind === 'puddle') ?? [];
  const confrontations = CONFRONTATION_TYPES.flatMap(kind => incidentsOfType(w, kind).filter(event =>
    event.status === 'active' && event.special?.stage !== 'omen'));
  const locals = near(w, grid, p, 1.7, p.id);
  const limits = stationaryAisleLimits(w, p, grid);
  type Destination = { goal: Vec; seat?: Seat; path: Vec[]; score: number };
  let best: Destination | undefined;
  const consider = (goal: Vec, seat?: Seat) => {
    const separation = distance(goal, away), travel = distance(goal, p);
    if (separation < required || travel < .55 || travel > 7 || goal.x <= limits.left || goal.x >= limits.right
      || memory.failed.some(point => distance(point, goal) < .65)) return;
    if (w.fields.some(field => field.tool === 'draft' && distance(field, goal) < field.radius)
      || confrontations.some(event => distance(event.point, goal) < 2.55)) return;
    const neighbors = near(w, grid, goal, 1, p.id);
    if (neighbors.some(other => distance(goal, other) < clearance(p, other) + clearance(other, goal))) return;
    for (const lane of p.z < 0 ? [-.43, .43] : [.43, -.43]) {
      const path = aislePath(p, goal, lane, !!seat);
      const first = path[0];
      const length = distance(p, first);
      const ratio = Math.min(1, .48 / (length || 1));
      const entry = { x: p.x + (first.x - p.x) * ratio, z: p.z + (first.z - p.z) * ratio };
      if (locals.some(other => pointToSegment(other, p, entry) < clearance(p, other) + clearance(other, entry)
        && distance(entry, other) < distance(p, other))) continue;
      let from: Vec = p, blocked = false;
      for (const next of path) {
        if (props.some(item => pointToSegment(item, from, next) < (item.kind === 'luggage' ? .46 : .36)
          && (from !== p || distance(item, from) > pointToSegment(item, from, next) + .0001))) { blocked = true; break; }
        from = next;
      }
      if (blocked) continue;
      const aisle = path.find(point => Math.abs(point.x - p.x) > .8);
      const load = aisle ? near(w, grid, { x: (aisle.x + p.x) / 2, z: lane }, .85, p.id).length : 0;
      const score = Math.min(6, separation) * 1.25 - travel * .65 - neighbors.length * .8 - load * .5
        + (seat ? 1.8 + p.fatigue * .022 + (seat.priority && needsPrioritySeat(p) ? .45 : 0) : 0);
      if (!best || score > best.score) best = { goal, seat, path, score };
    }
  };
  if (p.destination - w.stationIndex > 1) {
    for (const seat of w.seats) {
      if (seat.id !== memory.origin && !seat.occupantId && (!seat.reservedBy || seat.reservedBy === p.id)) consider(seat, seat);
    }
  }
  for (const offset of [1.25, -1.25, 2.6, -2.6, 4, -4, 5.5, -5.5]) {
    const x = clamp(p.x + offset, -11.4, 11.4);
    for (const z of [-.52, .52]) consider({ x, z });
  }
  const destination = best as { goal: Vec; seat?: Seat; path: Vec[] } | undefined;
  if (!destination) return false;
  releaseSeat(w, p);
  p.targetSeatId = destination.seat?.id ?? null;
  plan(w, p, destination.goal, destination.seat ? 'seat' : 'avoid');
  p.path = destination.path;
  memory.moving = true;
  delete memory.waypoint;
  memory.progressedAt = w.time;
  return true;
}

function avoidWhileSeated(w: World, p: Passenger, grid: Grid, threat: SeatThreat | undefined): boolean {
  if (!threat) return false;
  let memory = p.seatAvoidance;
  const equivalent = memory && (memory.sourceId === threat.id || threat.severity < 85 && memory.sourceKind === threat.kind
    && memory.sourceActor === threat.actor && distance(memory.point, threat.point) < 1.25);
  const worsening = memory && equivalent && threat.severity >= (memory.leftSeverity ?? memory.severity) + 18;
  if (!memory || !equivalent || w.time - memory.lastSeen > 4) {
    const repeating = memory && equivalent && !!memory.origin && w.time - memory.lastSeen < 30;
    memory = p.seatAvoidance = { sourceId: threat.id, point: { x: threat.point.x, z: threat.point.z },
      radius: threat.radius, severity: threat.severity, since: w.time, lastSeen: w.time,
      failed: repeating ? memory!.failed : [], retryAt: 0, moving: false,
      ...(repeating ? { origin: memory!.origin, leftSeverity: memory!.leftSeverity } : {}) };
  }
  memory.sourceId = threat.id;
  memory.sourceKind = threat.kind;
  if (threat.actor) memory.sourceActor = threat.actor;
  memory.lastSeen = w.time;
  memory.severity = threat.severity;
  const recentlySeated = p.seatedAt !== undefined && w.time - p.seatedAt < 10;
  const patience = p.patience * 12 + trait(p, 'stubborn') * 2.5;
  const threshold = 37 + patience + p.fatigue * .055 + (1 - p.personalSpace) * 10 + (recentlySeated ? 12 : 0);
  const pressure = threat.severity + Math.min(16, (w.time - memory.since) * 1.8) + p.stress * .1;
  const emergency = threat.severity >= 85 || worsening && pressure >= threshold + 10;
  if ((memory.origin && !worsening) || (!emergency && (w.time - memory.since < 3 || pressure < threshold)) ||
      memory.retryAt > w.time) return false;
  memory.retryAt = w.time + 3;
  const origin = p.seatId!;
  const previousOrigin = memory.origin;
  memory.origin = origin;
  if (!startSeatAvoidance(w, p, grid, memory)) {
    if (previousOrigin) memory.origin = previousOrigin;
    else delete memory.origin;
    return false;
  }
  memory.leftSeverity = threat.severity;
  p.avoidPoint = memory.point;
  p.avoidUntil = w.time + 5;
  react(w, p, threat.draft ? '風を避けよう' : '少し離れよう');
  if (threat.draft) incident(w, 'draft', '風を避ける', '不快な風を避けた先で、別の人の動線に近づいた。', p, [], ['T230', 'T100']);
  if (threat.event) incident(w, 'avoid', '周囲も距離を取る', '騒ぎが続く場所から、離れたところへ移動した。', p, [], ['T407', 'T418'], 14, threat.event.id);
  return true;
}

function recoverSeatAvoidance(w: World, p: Passenger, grid: Grid, memory: SeatAvoidance): boolean {
  const target = p.targetSeatId && w.seats.find(seat => seat.id === p.targetSeatId);
  const lostSeat = target && (target.occupantId && target.occupantId !== p.id || target.reservedBy !== p.id);
  const stalled = w.time - (memory.progressedAt ?? w.time) > 3;
  if (memory.moving && p.goal && !lostSeat && !stalled && p.blockedFor < 2.5 && p.goalUntil > w.time) return true;
  if (memory.moving && p.goal) {
    memory.failed.push(p.goal);
    if (memory.failed.length > 4) memory.failed.shift();
    releaseSeat(w, p);
    p.goal = null; p.path = []; p.targetSeatId = null; p.blockedFor = 0; p.state = 'waiting';
    delete p.goalProgress;
    memory.moving = false;
  }
  if (p.intent !== 'avoid' && p.intent !== 'seat') return false;
  if (distance(p, memory.point) > memory.radius + .15 && (Math.abs(p.z) <= AISLE_HALF_WIDTH + .08 || doorBay(p) && !doorwayTraffic(w, p))) {
    p.state = 'standing'; p.intent = 'stand';
    return false;
  }
  if (memory.retryAt <= w.time) {
    memory.retryAt = w.time + 2.5;
    if (startSeatAvoidance(w, p, grid, memory)) return true;
    // Back off between unavailable routes, including when facing a jam at the seat exit.
    if (memory.failed.length) memory.failed.shift();
  }
  return true;
}

function rememberedSeatAvoidance(w: World, p: Passenger): SeatAvoidance | undefined {
  const memory = p.seatAvoidance;
  if (memory?.origin && (w.time - memory.lastSeen <= 15 || activeSeatThreat(w, memory.sourceId))) return memory;
}

function safeAfterAvoidance(seat: Seat, memory?: SeatAvoidance): boolean {
  return !memory || seat.id !== memory.origin && distance(seat, memory.point) >= memory.radius + .15
    && !memory.failed.some(point => distance(seat, point) < .65);
}

// ===== SECTION: Decisions, movement and stimuli =====
function seekSeat(w: World, p: Passenger, grid: Grid): boolean {
  const remaining = p.destination - w.stationIndex;
  const needsSeat = needsPrioritySeat(p);
  if (p.seatSeekingAfter > w.time || remaining <= 1 || p.avoidUntil > w.time) return false;
  const memory = rememberedSeatAvoidance(w, p);
  const crowded = near(w, grid, p, 1.6, p.id).length;
  const vacancies = w.seats.filter(seat => !seat.occupantId && !seat.reservedBy).length;
  if (!vacancies) return false;
  const threshold = clamp(33 - Math.min(9, vacancies * .6) + crowded * .55 - (needsSeat ? 10 : 0)
    - (remaining - 2) * 1.8 + (p.personalSpace - .7) * 7 + (p.patience - .5) * 5, 16, 47);
  if (!memory && p.fatigue <= threshold) return false;
  const reach = clamp(4 + remaining * .5 + p.fatigue * .024 + (needsSeat ? .7 : 0) - crowded * .15, 3.6, 8);
  const visible = w.seats.filter(seat => !seat.occupantId && (!seat.reservedBy || seat.reservedBy === p.id)
    && !(p.rejectedSeat?.id === seat.id && p.rejectedSeat.until > w.time)
    && distance(seat, p) < reach && safeAfterAvoidance(seat, memory));
  if (!visible.length) return false;
  const limits = stationaryAisleLimits(w, p, grid);
  let target: Seat | undefined;
  let best = -Infinity;
  for (const seat of visible) {
    if (seat.x <= limits.left || seat.x >= limits.right) continue;
    const approach = { x: seat.x, z: Math.sign(seat.z) * .78 };
    if (w.items?.some(item => (item.kind === 'luggage' || item.kind === 'puddle') && distance(approach, item) < .46)) continue;
    const standing = near(w, grid, approach, .75, p.id).filter(other => !other.seatId).length;
    const score = (seat.end ? .7 : 0) + (seat.priority && needsSeat ? 1.25 : 0) - distance(seat, p) * .9 - standing * .75;
    if (score > best) { target = seat; best = score; }
  }
  if (!target) return false;
  p.targetSeatId = target.id; plan(w, p, target, 'seat'); react(w, p, 'あの席へ');
  return true;
}

function cancelJourney(w: World, p: Passenger): void {
  if (p.targetSeatId || p.intent === 'seat' || p.seatAvoidance?.moving) releaseSeat(w, p);
  if (p.seatAvoidance) p.seatAvoidance.moving = false;
  delete p.goalProgress;
  p.goal = null; p.path = []; p.targetSeatId = null; p.blockedFor = 0;
  p.causalFieldId = undefined; p.guideOrigin = undefined;
  p.intent = 'stand'; p.state = 'standing';
}

const stalledJourney = (w: World, p: Passenger): boolean =>
  p.blockedFor > 3 || !!p.goalProgress && w.time - p.goalProgress.at > 4;

function nearSeatClaim(w: World, p: Passenger): boolean {
  if (!p.targetSeatId || !p.goal) return false;
  const seat = w.seats.find(seat => seat.id === p.targetSeatId);
  return !!seat && seat.reservedBy === p.id && distance(seat, p) < 1.5;
}
function trafficRightOfWay(w: World, p: Passenger): number {
  if (p.intent === 'exit') return 3;
  if (p.seatAvoidance?.moving && p.seatAvoidance.severity >= 85) return 2;
  return nearSeatClaim(w, p) ? 1 : 0;
}

function decide(w: World, p: Passenger, grid: Grid): void {
  p.nextDecision = w.time + .65 + random(w) * 1.1;
  const locals = near(w, grid, p, 2.2, p.id);
  if (p.destination <= w.stationIndex && w.phase === 'boarding' || p.destination === w.stationIndex + 1 && w.phase === 'arriving') {
    if (p.activity === 'sleep' || p.activity === 'phone') {
      if (w.phase === 'arriving' && w.time < stopTimes(w)[w.stationIndex + 1] + w.delay - 18) return;
      react(w, p, p.activity === 'sleep' ? 'あ、次で降りる' : '次の駅を確認');
      incident(w, 'notice', '降車に気づく', '眠りや画面から顔を上げ、出口を確かめた。', p, [], [p.activity === 'sleep' ? 'T170' : 'T158']);
      p.activity = 'idle';
    }
    if (p.intent !== 'exit' || !p.goal || p.blockedFor > 3) {
      p.targetSeatId = null;
      const terminal=w.phase==='boarding'&&w.stationIndex===TERMINAL;
      const cost=(door:Vec)=>{
        const nearby=near(w,grid,door,1.5).length*.5;
        // A queue extends well beyond the doorway. Count assigned riders
        // before admitting another from the rear of a stalled terminal queue.
        const queued=terminal?w.passengers.filter(rider=>rider.id!==p.id&&rider.intent==='exit'&&rider.goal?.x===door.x).length*.62:0;
        // A stalled rider needs an alternative to the same jammed approach.
        // Comparable to walking one doorway further along the car.
        const sameDoor = terminal && p.goal?.x === door.x && p.intent === 'exit';
        const reassignment = sameDoor ? (p.blockedFor > 3 ? DOORS[1].x - DOORS[0].x : -.7) : 0;
        return distance(door,p) + nearby + queued + reassignment;
      };
      const door=[...DOORS].map(door=>({door,cost:cost(door)})).sort((a,b)=>a.cost-b.cost)[0].door;
      plan(w, p, { x: door.x, z: w.phase === 'boarding' ? EXIT_Z : -1.05 }, 'exit');
      react(w, p, '出口へ');
    }
    if (w.phase === 'boarding' && p.goal && p.goal.z > -CAR_WIDTH / 2) plan(w, p, { x: p.goal.x, z: EXIT_Z }, 'exit');
    return;
  }
  if (p.intent === 'exit') cancelJourney(w, p);
  if (!p.seatId && (p.goal && doorwayTraffic(w, p.goal) || !p.goal && p.state !== 'boarding' && doorwayTraffic(w, p))) {
    const refuge = standGoal(w, p, grid, { x: p.x, z: -INTERIOR_Z });
    // Leave room for the walking arrival tolerance at the aisle boundary.
    if (refuge.z < -AISLE_HALF_WIDTH + .09) refuge.z = -AISLE_HALF_WIDTH + .09;
    plan(w, p, refuge, 'stand');
    return;
  }
  const avoidance = p.seatAvoidance;
  if (!p.seatId && avoidance?.origin && (avoidance.moving || !p.goal && (p.intent === 'avoid' || p.intent === 'seat'))) {
    const sourceActive = activeSeatThreat(w, avoidance.sourceId);
    if (sourceActive) avoidance.lastSeen = w.time;
    if ((avoidance.moving || sourceActive) && recoverSeatAvoidance(w, p, grid, avoidance)) return;
  }
  const focus=p.cue;
  if(focus?.promptedAt!==undefined&&focus.until>w.time&&(p.activity==='read'||p.activity==='phone')&&!p.goal&&p.patience<.76){
    // The old incident is unchanged. A newly interrupted reader gives others
    // an actual new stimulus to notice and an independent causal record.
    p.activity='idle';p.activityUntil=w.time+6;
    incident(w,'watch','読んでいた手が止まる','周囲の様子に気づき、手元から視線を上げた。',p,[],['T312'],8);
    const noticed=w.incidents.at(-1);
    if(noticed?.type==='watch'&&noticed.participants[0]===p.id&&noticed.time===w.time)noticed.interventionId=focus.itemId??`attention-${p.id}-${focus.promptedAt}`;
    p.cue={kind:'look',target:focus.target,until:focus.until};
    return;
  }
  const draft = w.fields.find(field => field.tool === 'draft' && distance(field, p) < field.radius);
  const disturbance = incidentsOfType(w,'complaint').find(event => event.status === 'active' && distance(event.point, p) < 2.4 && !event.participants.includes(p.id));
  if (p.seatId && avoidWhileSeated(w, p, grid, seatThreat(w, p, draft, disturbance))) return;
  const nearClaim = nearSeatClaim(w, p);
  const stalled = stalledJourney(w, p);
  if (!p.seatId && (draft || disturbance) && (!p.goal || p.intent !== 'avoid' || stalled)
      && !(p.goal && !stalled && (nearClaim || trait(p, 'stubborn') >= 1))) {
    const away = (draft ?? disturbance?.point)!;
    p.avoidPoint = { x: away.x, z: away.z }; p.avoidUntil = w.time + 24;
    plan(w, p, standGoal(w, p, grid, p.avoidPoint), 'avoid');
    react(w, p, draft ? '風を避けよう' : '少し離れよう');
    if (draft) incident(w, 'draft', '風を避ける', '不快な風を避けた先で、別の人の動線に近づいた。', p, [], ['T230', 'T100']);
    if (disturbance) incident(w, 'avoid', '周囲も距離を取る', '声の方を見た乗客が、事情を知らないまま離れた。', p, [], ['T407', 'T418'], 14, disturbance.id);
    return;
  }
  const exitingNeighbor = p.state !== 'seated' && locals.find(other => other.intent === 'exit' && distance(other, p) < 1.1);
  if (exitingNeighbor && p.patience > .35 + trait(p, 'nuisance') * .05 && p.activity !== 'yield' && (!nearClaim || stalled || w.phase === 'boarding' && doorwayTraffic(w, p))) {
    p.targetSeatId = null; p.activity = 'yield';
    plan(w, p, standGoal(w, p, grid, exitingNeighbor), 'stand'); p.activityUntil = w.time + 3;
    react(w, p, '先にどうぞ');
    incident(w, 'yield', '道を空ける', '出口へ向かう相手に気づき、半歩よけた。', p, [exitingNeighbor], ['T017', 'T140']);
    return;
  }
  if (p.goal && p.goalUntil > w.time && !stalled) return;
  if (!p.seatId && (p.goal || stalled)) {
    const previousSeat = p.targetSeatId, previousGoal = p.goal;
    if (previousSeat) p.rejectedSeat = { id: previousSeat, until: w.time + 12 };
    cancelJourney(w, p);
    if (previousSeat && seekSeat(w, p, grid)) return;
    if (stalled) {
      const alternative = standGoal(w, p, grid, previousGoal ?? undefined);
      if (distance(p, alternative) > .5) plan(w, p, alternative, 'stand');
      react(w, p, 'ここは通れない');
      return;
    }
    react(w, p, 'いったん待とう');
  }
  if (p.state === 'seated') {
    const offeredSeat = w.seats.find(seat => seat.id === p.seatId)!;
    const priority = offeredSeat.priority;
    const needy = locals.find(other => (other.age >= 70 || priority && needsPrioritySeat(other)) && other.state !== 'seated' && other.intent !== 'exit'
      && !(other.targetSeatId && w.seats.find(seat => seat.id === other.targetSeatId)?.reservedBy === other.id)
      && other.destination > w.stationIndex + 1 && !p.helpedPassengerIds.includes(other.id)
      && other.fatigue > p.fatigue + (priority ? 9 : 15) && safeAfterAvoidance(offeredSeat, rememberedSeatAvoidance(w, other)));
    if (needy && p.age < 65 && p.patience > .5 && (!priority || !needsPrioritySeat(p))) {
      releaseSeat(w, p); p.targetSeatId = null; p.activity = 'yield';
      p.helpedPassengerIds.push(needy.id); p.seatSeekingAfter = w.time + 30;
      // The offer is a handoff: the recipient commits, while the giver makes room.
      releaseSeat(w, needy);
      const giverGoal = standGoal(w, p, grid, offeredSeat);
      plan(w, p, giverGoal, 'stand'); react(w, p, 'どうぞ');
      needy.targetSeatId = offeredSeat.id; plan(w, needy, offeredSeat, 'seat');
      if (distance(needy, offeredSeat) < 1.6 && Math.abs(needy.x - offeredSeat.x) < .48) {
        const side = giverGoal.x >= offeredSeat.x ? -1 : 1;
        needy.path.unshift({ x: clamp(offeredSeat.x + side * 1.02, -11.4, 11.4), z: clamp(needy.z, -.58, .58) });
      }
      needy.nextDecision = w.time + 1; react(w, needy, 'ありがとう');
      incident(w, 'offer', '席を譲る', '立っている乗客の様子を見て、席を空けた。', p, [needy], ['T140']);
      return;
    }
    if (w.time >= p.activityUntil) chooseActivity(w, p, locals);
    return;
  }
  if (seekSeat(w, p, grid)) return;
  if (p.luggage && p.bagMode === 'back' && locals.filter(other => distance(other, p) < 1).length >= 2) {
    p.activity = 'bagadjust'; p.activityUntil = w.time + 2; react(w, p, '荷物を前へ'); return;
  }
  const friend = p.friendGroup ? w.passengers.find(other => other.id !== p.id && other.friendGroup === p.friendGroup) : undefined;
  if (friend && distance(friend, p) > 2.7 && distance(friend, p) < 7 && p.sociability > .35) {
    p.targetSeatId = null;
    plan(w, p, { x: clamp(friend.x + (p.x < friend.x ? -.8 : .8), -11.4, 11.4), z: clamp(friend.z, -AISLE_HALF_WIDTH, AISLE_HALF_WIDTH) }, 'friend');
    incident(w, 'apart', '同行者とはぐれる', '離れた相手を探し、間の通路へ近づこうとする。', p, [friend], ['T313']);
    return;
  }
  if (p.state === 'boarding' || Math.abs(p.z) > AISLE_HALF_WIDTH + .1 && !doorBay(p) || p.intent === 'avoid' && !p.goal) {
    p.targetSeatId = null; plan(w, p, standGoal(w, p, grid), 'stand'); return;
  }
  if (locals.some(other => other.intent === 'exit' && distance(other, p) < 1.25) && p.patience > .35 + trait(p, 'nuisance') * .05) {
    p.targetSeatId = null; p.activity = 'yield'; plan(w, p, standGoal(w, p, grid), 'stand'); react(w, p, '先にどうぞ');
    incident(w, 'yield', '道を空ける', '出口へ向かう相手に気づき、半歩よけた。', p, [], ['T017', 'T140']); return;
  }
  if (w.time >= p.activityUntil) {
    chooseActivity(w, p, locals);
    if (w.phase==='running' && p.activity==='idle' && p.fatigue>38 && p.stress>12 &&
        locals.some(other=>distance(other,p)<.95) && !p.goal) {
      const next = standGoal(w,p,grid);
      if (distance(next,p)>.65) {
        plan(w,p,next,'stand');cue(w,p,'look',next,3);
        incident(w,'resettle','立ち位置を変える','近くの人との間隔を見ながら、立ち位置を選び直した。',p,[],['T100'],8);
        return;
      }
    }
  }
  p.state = 'standing';
}
function chooseActivity(w: World, p: Passenger, locals: Passenger[]): void {
  p.activityUntil = w.time + 12 + random(w) * 22;
  const friend = locals.find(other => p.friendGroup && other.friendGroup === p.friendGroup);
  if (p.state === 'seated' && p.fatigue > 55 && p.stress < 45) {
    if (p.activity !== 'sleep') {
      p.activity = 'sleep'; react(w, p, 'うとうと');
      incident(w, 'sleep', '席でうとうと', '座って一息つくうちに、まぶたが重くなった。', p, [], ['T169']);
    }
  } else if (friend && p.sociability > .45) {
    p.activity = 'chat'; react(w, p, 'そういえば');
    if (distance(friend, p) > 1.6) incident(w, 'chat', '通路越しの会話', '離れた同行者に届くよう、声が少し大きくなる。', p, [friend], ['T189', 'T192']);
  } else {
    const draw = random(w); p.activity = draw < .58 ? 'phone' : draw < .8 ? 'read' : 'idle';
    if (p.stress > 50 && p.activity === 'idle') react(w, p, 'ふう…');
  }
}
function clearance(a: Passenger, b: Vec): number {
  if (!a.luggage || a.bagMode === 'feet') return BODY_RADIUS;
  const dot = (b.x - a.x) * Math.sin(a.facing) + (b.z - a.z) * Math.cos(a.facing);
  return BODY_RADIUS + .01 + (a.bagMode === 'front' && dot > 0 || a.bagMode === 'back' && dot < 0 ? .15 : .02);
}
function walk(w: World, p: Passenger, grid: Grid, dt: number): void {
  if (!p.goal || !p.path.length) return;
  const avoidance = p.intent !== 'exit' && p.seatAvoidance?.moving ? p.seatAvoidance : undefined;
  if (avoidance && (p.blockedFor >= 2.5 || w.time - (avoidance.progressedAt ?? w.time) > 3)) {
    p.nextDecision = w.time;
    return;
  }
  if (p.targetSeatId) {
    const seat = w.seats.find(seat => seat.id === p.targetSeatId)!;
    if (avoidance && (seat.occupantId && seat.occupantId !== p.id || seat.reservedBy !== p.id)) {
      p.nextDecision = w.time;
      return;
    }
    const unavailableTo = seat.occupantId ?? seat.reservedBy;
    if (unavailableTo && unavailableTo !== p.id) {
      incident(w, 'seat-taken', '先に確保された', '目指した空席には先に向かっていた乗客がいた。', p,
        w.passengers.filter(other => other.id === unavailableTo || other.id !== p.id && other.targetSeatId === seat.id).slice(0, 4), ['T030']);
      p.rejectedSeat = { id: seat.id, until: w.time + 12 };
      cancelJourney(w, p);
      p.state = 'waiting'; p.nextDecision = w.time + .15; react(w, p, '別の場所にしよう'); return;
    }
    if (!seat.reservedBy) { seat.reservedBy = p.id; seat.reservedUntil = w.time + SEAT_LEASE_SECONDS; }
  }
  const target = p.path[0], length = distance(p, target);
  const progress = p.goalProgress;
  if (p.intent !== 'exit' && (!progress || progress.waypoint.x !== target.x || progress.waypoint.z !== target.z || length + .16 < progress.remaining)) {
    p.goalProgress = { waypoint: target, remaining: length, at: w.time };
    if (p.targetSeatId) {
      const seat = w.seats.find(seat => seat.id === p.targetSeatId);
      if (seat?.reservedBy === p.id) seat.reservedUntil = w.time + SEAT_LEASE_SECONDS;
    }
    p.goalUntil = Math.max(p.goalUntil, w.time + SEAT_LEASE_SECONDS);
  }
  if (avoidance && (avoidance.waypoint?.x !== target.x || avoidance.waypoint.z !== target.z
      || length + .16 < (avoidance.remaining ?? Infinity))) {
    avoidance.waypoint = target;
    avoidance.remaining = length;
    avoidance.progressedAt = w.time;
  }
  const amount = Math.min(length, p.speed * dt * (p.activity === 'phone' ? .72 : 1));
  // Corridor waypoints describe a passage, not a single-file standing spot.
  // Requiring two approaching riders to occupy the exact same point deadlocks
  // them even when the next segment is empty.
  if (length < (p.path.length > 1 ? .4 : .08)) {
    p.path.shift();
    if (!p.path.length) {
      if (p.intent === 'seat' && p.targetSeatId) {
        const seat = w.seats.find(seat => seat.id === p.targetSeatId)!;
        if (!seat.occupantId && (!seat.reservedBy || seat.reservedBy === p.id)) {
          p.x = seat.x; p.z = seat.z; p.seatId = seat.id; seat.occupantId = p.id;
          seat.reservedBy = null; seat.reservedUntil = 0; p.state = 'seated'; p.facing = seat.z < 0 ? 0 : Math.PI; p.bagMode = p.luggage ? 'feet' : 'none';
          p.seatedAt = w.time; p.activityUntil = w.time + 6; react(w, p, 'ひと息');
          if (seat.end) incident(w, 'end-seat', '端の席へ', '隣との距離を取りやすい、端の席が選ばれた。', p, [], ['T025']);
        } else { p.state = 'waiting'; react(w, p, '先にどうぞ'); }
      } else if (p.intent !== 'exit') p.state = 'standing';
      if (avoidance) {
        avoidance.moving = false;
        if (!p.seatId && p.intent === 'avoid') p.intent = 'stand';
      }
      if(p.guideOrigin&&p.causalFieldId&&distance(p,p.guideOrigin)>.55){
        const nearby=near(w,grid,p,.9,p.id);
        if(nearby.length){
          const source=itemKindOf(p.causalFieldId)??w.items?.find(i=>i.id===p.causalFieldId)?.kind;
          const type=source&&isPlacedProp(source)?'prop-block':'guided-flow';
          incident(w,type,type==='prop-block'?'足元をよける':'居場所が重なる','移動先で、先にいた人の近くへ着いた。',p,nearby.slice(0,2),['T100'],12,null,p.causalFieldId);
          const arrived=w.incidents.at(-1);
          if(arrived?.type===type&&arrived.time===w.time&&arrived.participants[0]===p.id)arrived.interventionId=p.causalFieldId;
        }
      }
      p.goal=null;p.targetSeatId=null;p.causalFieldId=undefined;p.guideOrigin=undefined;delete p.goalProgress;
    }
    return;
  }
  const direction = { x: (target.x - p.x) / length, z: (target.z - p.z) / length };
  p.facing = Math.atan2(direction.x, direction.z);
  const nearby = near(w, grid, p, 1.25, p.id);
  const obstacles=p.intent!=='exit'?w.items?.filter(item=>
    (item.kind==='luggage'||item.kind==='puddle')&&distance(item,p)<1.2):undefined;
  const obstruction=(point:Vec) => obstacles?.find(item=>{
    const radius=item.kind==='luggage'?.46:.36;
    return distance(point,item)<radius&&distance(point,item)<=distance(p,item)+.0001;
  });
  const valid = (point: Vec) => !obstruction(point) && Math.abs(point.x) <= 11.7 && point.z <= INTERIOR_Z && point.z >= (p.intent === 'exit' && w.phase === 'boarding' || p.z < -INTERIOR_Z && point.z >= p.z ? MIN_Z : -INTERIOR_Z)
    && (Math.abs(point.z) <= AISLE_HALF_WIDTH
      || doorBay(point)
      || p.intent === 'seat' && !!p.targetSeatId && Math.abs(point.x - w.seats.find(seat => seat.id === p.targetSeatId)!.x) < .42
      || Math.abs(p.z) > AISLE_HALF_WIDTH && Math.abs(p.z) - Math.abs(point.z) > Math.abs(point.x - p.x) - 1e-6)
    && nearby.every(other => {
      const required = clearance(p, other) + clearance(other, point);
      return distance(point, other) >= required || distance(p, other) < required && distance(point, other) > distance(p, other) + 1e-5;
    });
  let proposed = { x: p.x + direction.x * amount, z: p.z + direction.z * amount };
  if (!valid(proposed)) {
    const item=obstruction(proposed);
    if(item&&p.itemResponse?.id!==item.id){
      p.itemResponse={id:item.id,until:w.time+12};
      cue(w,p,'withdraw',item);
      const witness=nearby.find(other=>distance(other,proposed)<.85);
      if(witness)incident(w,'prop-block','足元の渋滞','床をよけようとした先で、別の乗客が通ろうとしている。',p,[witness],['T081','T100'],12,null,item.id);
    }
    const opposite = Math.abs(direction.x) > .55 ? nearby.find(other => other.path.length > 0
      && (other.path[0].x - other.x) * direction.x < -.2 && (other.x - p.x) * direction.x > 0) : undefined;
    const order = opposite ? trafficRightOfWay(w, p) - trafficRightOfWay(w, opposite) : 0;
    const yieldFirst = opposite && (order < 0 || order === 0
      && (p.goalUntil > opposite.goalUntil || p.goalUntil === opposite.goalUntil && p.id > opposite.id));
    const sign = opposite ? 1 : Number(p.id.slice(1)) % 2 ? 1 : -1;
    const alternatives = [sign, -sign].map(side => ({
      x: p.x + direction.x * amount * .35 - direction.z * amount * .85 * side,
      z: p.z + direction.z * amount * .35 + direction.x * amount * .85 * side,
    }));
    // A head-on pair may need a sideways step with no forward component before
    // either can advance; diagonal-only steering leaves both permanently stuck.
    alternatives.push(...[sign, -sign].map(side => ({
      x: p.x - direction.z * amount * side, z: p.z + direction.x * amount * side,
    })));
    // Oncoming walkers step to their right, with the lower-priority rider
    // preferring one lateral step before moving forward in the yielding lane.
    if (yieldFirst) alternatives.unshift(alternatives[2]);
    const detour = alternatives.find(point => valid(point));
    if (detour) proposed = detour;
    else {
      p.blockedFor += dt; p.state = 'waiting';
      if (p.blockedFor > 2) { p.activity = 'yield'; p.nextDecision = Math.min(p.nextDecision, w.time + .3); }
      if (p.blockedFor > 4) incident(w, 'blocked', '足元の渋滞', '進みたい方向に人が重なり、立ち止まって進路を探している。', p, nearby.filter(other=>distance(proposed,other)<clearance(p,other)+clearance(other,proposed)).slice(0,2), ['T081']);
      return;
    }
  }
  p.walked += distance(p, proposed); p.x = proposed.x; p.z = proposed.z; p.blockedFor = Math.max(0, p.blockedFor - dt * .5);
  p.state = p.intent === 'exit' ? 'exiting' : 'walking';
}
function stimulus(w: World, p: Passenger, grid: Grid, dt: number,
                  locals: Passenger[], ranges: number[], close: Passenger[]): void {
  near(w, grid, p, 2.6, p.id, locals, ranges);
  close.length = 0;
  let noise = 0, contact: Passenger | undefined;
  for (let i = 0; i < locals.length; i++) {
    const other = locals[i], range = ranges[i];
    if (range < p.personalSpace) {
      close.push(other);
      if (!contact && p.luggage && p.bagMode !== 'feet' && range < .68
        && clearance(p, other) >= BODY_RADIUS + .15) contact = other;
    }
    if (other.activity === 'chat') noise += .19 * Math.max(0, 1 - range / 2.6);
  }
  const crowd = Math.max(0, close.length - 1) * .12;
  noise *= w.phase === 'running' ? .6 : 1.25;
  const ambientAir = w.phase === 'running' && Math.abs(p.x) > 8 ? .035 : 0;
  let wind = 0;
  for (const field of w.fields) {
    if (field.tool !== 'draft') continue;
    const range = distance(field, p);
    if (range < field.radius) wind += .65 * (1 - range / field.radius);
  }
  const nearbyArgument = incidentsOfType(w,'complaint').some(event => event.status === 'active' && distance(event.point, p) < 2.5) ? .14 : 0;
  const hold = w.items?.find(item => item.kind === 'hold');
  const irritation = (crowd + noise + wind + ambientAir + nearbyArgument) * (1 - trait(p,'thickSkin') * .08)
    + (p.blockedFor > .5 ? .16 : 0) + (hold ? .2 : 0);
  p.stress = clamp(p.stress + (irritation - (p.state === 'seated' ? .13 : .085)) * dt, 0, 100);
  p.fatigue = clamp(p.fatigue + (p.state === 'seated' ? -.019 : .014) * dt, 0, 100);
  if (irritation > .1) p.lastStimulus = w.time;
  if (p.activity === 'bagadjust' && w.time >= p.activityUntil) {
    const changed = p.bagMode === 'back';
    if (changed) p.bagMode = 'front';
    p.activity = 'idle'; p.activityUntil = w.time + 12;
    if (changed) incident(w, 'bag-front', '荷物を前へ', '背中の接触を避けて抱え直した。今度は前の余裕が小さくなる。', p, close, ['T111', 'T112', 'T123']);
  }
  if (contact && w.time - p.lastIncident > 30) {
    incident(w, p.bagMode === 'back' ? 'bag-touch' : 'front-tight', p.bagMode === 'back' ? 'リュックが当たる' : '前抱えの窮屈さ', '荷物の向きと近さが、相手の動ける余地を狭めている。', p, [contact], [p.bagMode === 'back' ? 'T111' : 'T123']);
  }
  if (p.stress > 48 + p.patience * 30 - 7 * trait(p,'temper') && irritation > .18 && (close.length || noise > .1) && w.time - p.lastIncident > 35) {
    react(w, p, 'ちょっと、通れません');
    incident(w, 'complaint', '不満が声になる', '接触や通りにくさが続き、近くへ声が届いた。', p, (close.length ? close : locals.filter(other => other.activity === 'chat')).slice(0, 2), ['T093', 'T338'], 18 + trait(p,'competitive') * 3);
    if(hold&&irritation-.2<=.18){const e=w.incidents.at(-1);if(e?.type==='complaint'&&e.time===w.time&&e.participants[0]===p.id)e.interventionId??=hold.id;}
  }
  if (noise > .15 && p.patience < .5 && p.activity !== 'chat' && w.time - p.lastIncident > 32) {
    react(w,p,'少し静かに…');
    incident(w,'noise-request','声が気になる','会話に集中できず、声の方へ注意が向いた。',p,locals.filter(o=>o.activity==='chat').slice(0,3),['T189','T192'],16);
    if (p.sociability < .4 && !p.seatId && p.intent !== 'exit') {p.avoidPoint={x:p.x,z:p.z};p.avoidUntil=w.time+12;p.nextDecision=w.time;}

  }
}

// ===== SECTION: Priority-seat encounters =====
function needsPrioritySeat(p: Passenger): boolean {
  return p.fatigue >= 65 || p.age >= 65 && p.fatigue >= 45;
}

function evolvePrioritySeats(w: World, grid: Grid): void {
  if (w.phase !== 'running') return;
  for (const seat of w.seats) {
    if (!seat.priority || !seat.occupantId) continue;
    const rider = w.passengers.find(person => person.id === seat.occupantId);
    if (!rider || rider.age >= 60 || rider.intent === 'exit') continue;
    const history = rider.priorityAttention;
    if (history?.seatId === seat.id && !history.left && (history.remarked || w.time - history.observedAt > 20) ||
        history && (history.left || history.seatId !== seat.id) && w.time - history.observedAt < 110) continue;
    const locals = near(w, grid, seat, 2.35, rider.id).filter(person =>
      person.intent !== 'exit' && person.activity !== 'sleep' && person.activity !== 'bagadjust');
    const needy = locals.find(person => !person.seatId && needsPrioritySeat(person));
    const ownNeed = needsPrioritySeat(rider);
    const pressure = (rider.age < 30 ? .12 : 0) + (needy ? .21 : 0) + Math.min(.12, locals.length * .018) - (ownNeed ? .20 : 0);
    if (!history || history.left || history.seatId !== seat.id) {
      if (!locals.length) continue;
      const key = [rider.age < 30 ? 'young' : 'adult', needy ? 'need' : 'normal', ownNeed ? 'seated-need' : 'seated-no-need'].join(':');
      const totals = (w.priorityObservations ??= {})[key] ??= { exposures:0,looks:0,remarks:0 };
      totals.exposures++;
      const observer = locals.find(person => person.patience + person.sociability * .15 + pressure > .85);
      const event = observer ? incident(w, 'priority-look', '優先席に視線', 'まわりの乗客が優先席に目を向けた。', observer, [rider], ['T136','T141'], 24) : undefined;
      // Observe each actual occupation once even when everyone ignores it.
      rider.priorityAttention = { seatId: seat.id, observedAt: w.time, sourceId: event?.id ?? '', cohort: key, remarked:false };
      if (event && observer) { totals.looks++;cue(w, observer, 'look', rider, 3); }
      continue;
    }
    if (!history.sourceId || w.time - history.observedAt < 6 || !needy || ownNeed) continue;
    const comment = locals.find(person => !person.seatId && person.id !== needy.id &&
      person.stress + trait(person,'temper') * 10 + pressure * 50 > 42 + person.patience * 42 &&
      person.patience < .62 && w.time - person.lastIncident > 35);
    if (!comment) continue;
    history.remarked = true;
    cue(w, comment, 'complain', rider, 5);
    react(w, comment, 'お席、必要ですか');
    if (rider.activity !== 'sleep' && rider.patience < .56 && trait(rider,'thickSkin') < 2) {
      cue(w, rider, 'surprise', comment, 4);
      rider.stress = Math.min(100, rider.stress + 2);
    }
    const event = incident(w, 'priority-remark', '優先席を巡る声', '座席を必要とする乗客に気づいた人が、事情を確かめるように声をかけた。', comment, [rider], ['T141','T142'], 18, history.sourceId);
    if (event) {
      const totals = history.cohort ? w.priorityObservations?.[history.cohort] : undefined;
      if(totals) totals.remarks++;
    }
  }
}

// ===== SECTION: Causal reactions, measured scale and bounded score =====
const TROUBLE_TYPES = new Set(['bag-touch','front-tight','blocked','complaint','avoid','noise-request','seat-taken','prop-block','priority-remark']);
export function incidentLevel(event: Incident): number {
  if(event.special?.kind==='chaos'&&event.special.evidence>=3&&event.peakLevel===5)return 5;
  if(event.special&&['peak','settling'].includes(event.special.stage)&&event.special.evidence>=4&&(event.affectedIds??event.participants).length>=6)return 4;
  const count = new Set(event.affectedIds ?? event.participants).size;
  const radius = event.radius ?? 0;
  const duration=Math.max(0,(event.observedAt??event.time)-event.time);
  return count >= 12 && radius >= 3 && duration>=20 ? 4 : count >= 5 ? 3 : count >= 2 ? 2 : 1;
}
// The existing incident participants may include people noted only as context.
function directValueActors(type: string, actor: Passenger, others: Passenger[]): Passenger[] {
  switch(type) {
    case 'bag-touch': case 'front-tight': case 'blocked': case 'offer': return others;
    case 'seat-taken': return others.filter(person=>Boolean(person.seatId)&&person.seatId===actor.targetSeatId);
    case 'noise-request': return others.filter(person=>person.activity==='chat');
    case 'priority-remark': return others.filter(person=>person.cue?.kind==='surprise'&&
      distance(person.cue.target,actor)<.05);
    default: return [];
  }
}

function markValueActor(event: Incident, id: string, role: ValueRole): void {
  if (event.valueCredit && !event.valueCredit[id]) event.valueCredit[id] = { role, paid: 0 };
}

function awardPassengerValue(w: World, event: Incident, level: number): void {
  if (!event.valueCredit) return;
  if (event.special) {
    for (const id of event.affectedIds ?? []) {
      const isDirect = event.special.contestants?.includes(id) || !event.special.contestants && event.participants.includes(id);
      markValueActor(event, id, id === event.participants[0] ? 'origin' : isDirect ? 'direct' : 'spread');
    }
  }
  const weight = event.special?.kind==='chaos' ? 4 : event.special?.contestants ? 3 : event.special ? 2 : 1;
  const decay = Math.sqrt(1 + Math.floor((event.repeatIndex ?? 0) / 3));
  for (const [id, entry] of Object.entries(event.valueCredit)) {
    const role = entry.role === 'origin' ? 3 : entry.role === 'direct' ? 2 : 1;
    const owed = Math.floor(role * weight * level / decay);
    if (owed <= entry.paid) continue;
    const rider = w.passengers.find(person => person.id === id);
    if (rider) {
      const activity = rider.valueActivity ??= { origin: 0, direct: 0, spread: 0 };
      const effort = Math.min(VALUE_ACTIVITY_CAP - activity.origin - activity.direct - activity.spread,
        Math.round((owed - entry.paid) * (1 + ((rider.training?.level ?? 1) - 1) * .24)));
      activity[entry.role] += effort;
    }
    entry.paid = owed;
  }
}

function refreshScores(w:World, events: Incident[] = w.incidents):void {
  for(const e of events){
    if((!TROUBLE_TYPES.has(e.type)&&!e.special)||e.special?.stage==='omen'||e.status==='resolved'&&e.countedLevel&&e.observedAt===e.until)continue;
    if (e.special && w.riderActivity) {
      const affected = e.affectedIds ?? e.participants;
      for (const person of w.passengers) {
        const id = person.profileId;
        if (!id || !affected.includes(person.id) || e.creditedRiders?.includes(id)) continue;
        const stats = w.riderActivity[id] ??= { rides: 1 };
        stats.specialties = Math.min(1000, (stats.specialties ?? 0) + 1);
        if (e.special.contestants?.includes(person.id)) {
          if (e.special.kind === 'duel') stats.duels = Math.min(1000, (stats.duels ?? 0) + 1);
          if (e.special.kind === 'brawl') stats.brawls = Math.min(1000, (stats.brawls ?? 0) + 1);
        }
        (e.creditedRiders ??= []).push(id);
      }
    }
    e.observedAt=Math.min(w.time,e.until);
    const level=Math.max(e.countedLevel??1,incidentLevel(e));
    if(e.countedLevel!==level){if(e.countedLevel){const key=`level${e.countedLevel}` as 'level1';w.metrics[key]=Math.max(0,(w.metrics[key]??0)-1);}const key=`level${level}` as 'level1';w.metrics[key]=(w.metrics[key]??0)+1;e.countedLevel=level;}
    awardPassengerValue(w, e, level);
    const count=new Set(e.affectedIds??e.participants).size;
    let depth=0,parent=e.parentId;const visited=new Set([e.id]);let attributed=Boolean(e.interventionId);
    while(parent && depth<8 && !visited.has(parent)){visited.add(parent);const source=incidentById(w,parent);if(!source)break;attributed ||= Boolean(source.interventionId);parent=source.parentId;depth++;}
    const value=e.special ? (Math.round((e.special.kind==='chaos'?450:e.special.kind==='brawl'?240:e.special.kind==='duel'?165:120)*(e.special.stage==='peak'?2.2:e.special.stage==='settling'?1.3:1)*(1+Math.min(count,30)*.035)/Math.sqrt(1+(e.repeatIndex??0)))) : Math.round([1,2,5,12,28][level-1]*(1+Math.min(count,40)*.02)/Math.sqrt(1+(e.repeatIndex??0)));
    const delta=Math.max(0,value-(e.earned??0));e.earned=(e.earned??0)+delta;
    w.metrics.chaosScore=(w.metrics.chaosScore??0)+delta;
    if(e.special){w.metrics.specialScore=(w.metrics.specialScore??0)+delta;}else w.metrics.normalScore=(w.metrics.normalScore??((w.metrics.chaosScore??0)-delta-(w.metrics.specialScore??0)))+delta;
    if(attributed)w.metrics.interventionScore=(w.metrics.interventionScore??0)+delta;
    w.metrics.maxChain=Math.max(w.metrics.maxChain??0,depth);w.metrics.maxAffected=Math.max(w.metrics.maxAffected??0,count);
  }
}
export function journeyScore(w: World): {score:number; troubles:number; levels:number[]; maxAffected:number; chain:number; interventionScore:number; types:number;specials:number;specialTypes:number;specialScore:number;normalScore:number} {
 const levels=[1,2,3,4,5].map(n=>w.metrics[`level${n}` as 'level1']??0);
 return {score:Math.round(w.metrics.chaosScore??0),troubles:w.metrics.troubleCount??0,levels,maxAffected:w.metrics.maxAffected??0,chain:w.metrics.maxChain??0,interventionScore:Math.round(w.metrics.interventionScore??0),types:w.incidentTypes.filter(t=>TROUBLE_TYPES.has(t)||t.startsWith('special:')).length,specials:w.metrics.specialCount??0,specialTypes:w.incidentTypes.filter(t=>t.startsWith('special:')).length,specialScore:w.metrics.specialScore??0,normalScore:w.metrics.normalScore??Math.max(0,(w.metrics.chaosScore??0)-(w.metrics.specialScore??0))};
}
function evolveIncidents(w:World,grid:Grid):void {
  for(const event of w.incidents){
    if(event.status!=='active'||!TROUBLE_TYPES.has(event.type))continue;
    const affected=event.affectedIds??(event.affectedIds=[...event.participants]);
    // Propagation is caused by a visible vocal reaction; background contacts cannot broadcast.
    if(['complaint','noise-request','priority-remark'].includes(event.type))for(const p of near(w,grid,event.point,2.6 + .35 * ((actor=>actor?trait(actor,'influence'):0)(w.passengers.find(actor=>actor.id===event.participants[0]))))){
      if(affected.includes(p.id)||p.activity==='sleep'||p.patience>.8)continue;
      markValueActor(event, p.id, 'spread');
      affected.push(p.id);if(!w.affectedIds.includes(p.id))w.affectedIds.push(p.id);(event.exposures??={})[p.id]={x:p.x,z:p.z};event.radius=Math.max(event.radius??0,distance(p,event.point));react(w,p,p.patience>.5?'落ち着いて':'何があった？',5);
      if(p.patience>.5){p.stress=Math.max(0,p.stress-2);continue;}
      p.stress=clamp(p.stress+2,0,100);
      if(p.activity==='chat'&&p.sociability>.55&&w.time-p.lastIncident>35){
        incident(w,'complaint','声が重なる','注意への返事に周囲も反応し、会話が広がった。',p,[],['T189','T338'],18,event.id);
      }
    }
    const index = incidentIndexes.get(w);
    const children = index ? index.byParent.get(event.id) ?? NO_INCIDENTS : w.incidents.filter(child => child.parentId === event.id);
    for(const child of children)for(const id of child.affectedIds??child.participants)if(!affected.includes(id))affected.push(id);
    for(const child of children){event.until=Math.max(event.until,Math.min(2500,event.time+120,child.until));}
    for(const child of children)for(const [id,point] of Object.entries(child.exposures??{})){if(!(event.exposures??={})[id])event.exposures[id]={...point};event.radius=Math.max(event.radius??0,distance(point,event.point));}
    event.peakLevel=Math.max(event.peakLevel??1,incidentLevel(event));
  }
  refreshScores(w);
}

// ===== SECTION: Observable special episodes, roles and autonomous outcomes =====
export const SPECIAL_EVENTS: Readonly<Record<SpecialKind,{title:string;detail:string;refs:string[]}>> = {
 'seat-rush':{title:'空席争奪戦',detail:'同じ空席へ向かった人たちが、着席と次の席探しを繰り返す。',refs:['T030']},
 'offer-wave':{title:'席譲りの連鎖',detail:'譲る人、遠慮する人、座る人。その周りでも姿勢が変わる。',refs:['T140']},
 'bag-wave':{title:'荷物持ち替えラッシュ',detail:'荷物を抱え直すたび、隣の人も居場所を探す。',refs:['T111','T123']},
 'chat-circle':{title:'車内井戸端会議',detail:'話す人、聞く人、抜ける人。会話の輪が通路へ広がる。',refs:['T185','T189']},
 debate:{title:'大論争',detail:'注意への返答に、仲裁と傍観が入り交じる。',refs:['T189','T338']},
 'heads-turn':{title:'一斉振り向き',detail:'何があった？　視線が次の人へ順に伝わる。',refs:['T312','T407']},
 faceoff:{title:'お見合い状態',detail:'反対から来た二人が同じ側へよけ、後ろの人も立ち止まる。',refs:['T081','T140']},
 migration:{title:'車内の大移動',detail:'居場所を変える流れが重なり、通路の分布が変わる。',refs:['T100','T407']},
 climate:{title:'空調を巡る攻防',detail:'風が気になる人と、その先にいた人の居場所が競合する。',refs:['T230','T100']},
 'exit-rush':{title:'慌ただしい降車準備',detail:'立つ、荷物を整える、道を空ける。出口へ動きが集まる。',refs:['T017','T158','T170']},
 friends:{title:'同行者のすれ違い',detail:'合流したい人と、その間を通る人の目的が交差する。',refs:['T313']},
 silence:{title:'気まずい沈黙',detail:'注意のあと、会話が止まり、視線だけが行き来する。',refs:['T189','T192']},
 duel:{title:'決闘',detail:'小さな摩擦から二人が対峙した。周りの乗客は見守るか、なだめるか。',refs:['T338']},
 brawl:{title:'乱闘',detail:'同じ場所の不満が重なり、複数人が声と身振りで応酬する。',refs:['T338','T407']},
 chaos:{title:'車内カオス',detail:'別々の混乱をつないだ人の流れが、車両の複数区画へ波及する。',refs:['T407','T418']},
};
function cue(w:World,p:Passenger,kind:ReactionKind,target:Vec,seconds=4):void {p.cue={kind,target:{x:target.x,z:target.z},until:w.time+seconds};}
function affect(w:World,event:Incident,p:Passenger):void {
 const affected=event.affectedIds??(event.affectedIds=[...event.participants]);if(!affected.includes(p.id))affected.push(p.id);
 (event.exposures??={})[p.id]??={x:p.x,z:p.z};event.radius=Math.max(event.radius??0,distance(event.point,p));if(!w.affectedIds.includes(p.id))w.affectedIds.push(p.id);
}
function startSpecial(w:World,kind:SpecialKind,people:Passenger[],parent?:Incident):Incident | undefined {
 if(people.length<2||!['chaos','duel','brawl'].includes(kind)&&!parent?.special&&w.incidents.some(e=>e.special&&e.special.stage!=='omen'&&w.time-e.time<(parent?.interventionId?80:210))||w.incidents.some(e=>e.special?.kind===kind&&
   (parent?.special?e.parentId===parent.id||e.status==='active'&&distance(e.point,people[0])<2:w.time-e.time<(e.special.stage==='omen'?40:210))))return;
 const carrier=parent&&w.incidents.find(e=>e.special?.stage!=='omen'&&e.special&&e.special.kind!==kind&&e.status==='active'&&e.time<parent!.time&&parent!.participants.some(id=>{const pos=e.exposures?.[id],start=e.special!.origin[id];return pos&&start&&distance(start,pos)>.32&&distance(parent!.point,pos)<1.4;}));
 const definition=SPECIAL_EVENTS[kind],participants=[...new Map(people.map(p=>[p.id,p])).values()].slice(0,32),origin=Object.fromEntries(participants.map(p=>[p.id,{x:p.x,z:p.z}]));
 const event:Incident={id:`e${w.nextIncidentId++}`,type:`special:${kind}`,title:definition.title,detail:definition.detail,time:w.time,until:w.time+48,point:{x:participants[0].x,z:participants[0].z},participants:participants.map(p=>p.id),affectedIds:[],exposures:{},sourceRefs:[...definition.refs],status:'active',parentId:parent?.id??null,cause:parent?.title??'乗客それぞれの目的が重なった',interventionId:parent?.interventionId,observedAt:w.time,earned:0,repeatIndex:w.metrics[`repeat_special:${kind}`]??0,valueCredit:{},special:{kind,stage:'omen',roles:Object.fromEntries(participants.map((p,i)=>[p.id,i===0?'initiator':kind==='offer-wave'&&i===1?'responder':p.patience>.6?'mediator':i%2?'responder':'observer'])),nextAt:w.time+3,expiresAt:w.time+48,steps:0,origin,evidence:0,actions:{},carrierId:carrier?.id}};
 if(carrier && parent){event.interventionId??=carrier.interventionId;event.cause=carrier.title+'から移動した乗客';}
 if(parent)event.lineage=[...parent.lineage??[],{id:parent.id,title:parent.title,type:parent.type,time:parent.time,sourceRefs:parent.sourceRefs}].slice(-8);
 // A rider may already be seeking a replacement by the time the seat-loss
 // incident creates this special. Track that causal plan as pending movement;
 // evolveSpecials still requires physical displacement before counting it.
 if(kind==='seat-rush'){
  for(const person of participants){
   const replacement=w.seats.find(seat=>seat.id===person.targetSeatId);
   if(parent?.participants.includes(person.id)&&!person.seatId&&person.intent==='seat'&&person.goal&&replacement&&!replacement.occupantId){
    event.special!.actions![person.id]='move';
   }
  }
 }
 const archived = appendIncident(w, event);
 if(archived&&(archived.special||TROUBLE_TYPES.has(archived.type)))w.highlights=[...(w.highlights??[]),archived].sort((a,b)=>(b.earned??0)-(a.earned??0)).slice(0,6);
 w.metrics.incidents++;
 return event;
}

function respondToSpecial(w:World,event:Incident,p:Passenger,people:Passenger[],grid:Grid):boolean {
 const state=event.special!, role=state.roles[p.id], target=event.point;
 if(p.intent==='exit'&&state.kind!=='exit-rush') return false;
 switch(state.kind){
  case 'seat-rush':
    if(p.seatId||p.goal||p.fatigue<28||!seekSeat(w,p,grid))return false;
    cue(w,p,'look',p.goal??target);return true;
  case 'offer-wave':
    // The reserved recipient completes the existing handoff. Witnesses make
    // room only after the seat is actually occupied by that recipient.
    if(role==='responder'&&p.seatId){cue(w,p,'look',target);return true;}
    if(p.seatId||p.goal||p.activity==='yield'||!people.some(o=>state.roles[o.id]==='responder'&&o.seatId))return false;
    p.activity='yield';p.activityUntil=w.time+4;cue(w,p,'decline',target);return true;
  case 'bag-wave':
    if(!p.luggage||p.bagMode!=='back'||p.activity==='bagadjust'||p.activity==='sleep')return false;
    p.activity='bagadjust';p.activityUntil=w.time+2;cue(w,p,'bag',target);return true;
  case 'chat-circle':
    if(p.sociability<.48||p.activity==='chat'||p.activity==='sleep'||p.goal)return false;
    p.activity='chat';p.activityUntil=w.time+13;cue(w,p,'reply',target);return true;
  case 'debate':
    if(p.activity==='sleep'||p.goal)return false;
    if(role==='mediator'&&p.stress>2){p.stress-=2;cue(w,p,'calm',target);return true;}
    if(role==='observer'||p.activity!=='chat')return false;
    p.activityUntil=w.time+8;cue(w,p,'complain',target);return true;
  case 'heads-turn': {
    if(p.activity==='sleep'||p.goal||p.patience>.83||p.cue?.kind==='look'&&p.cue.until>w.time)return false;
    const prior=people.find(o=>state.actions?.[o.id]&&distance(o,p)<2.6);
    if(state.evidence>0&&!prior)return false;
    if (event.special?.carrierId && p.id === event.participants[0]) return false;
    const occupied = p.activity === 'phone' || p.activity === 'read';
    if (occupied && p.patience > .65 && !prior) return false;
    if (occupied && (prior || p.stress > 25)) {
      p.activity = 'idle'; p.activityUntil = w.time + 5;
      react(w, p, '手を止めて振り向く');
    } else {
      react(w, p, occupied ? '横目でうかがう' : prior ? 'つられて振り向く' : '音の方を見る', 2);
    }
    cue(w,p,'look',prior??target);return true;
  }
  case 'faceoff': {
    if(!p.goal||!p.path.length||p.seatId||p.blockedFor<1)return false;
    const opposing=people.find(o=>o.id!==p.id&&o.goal&&distance(o,p)<1.4&&(p.goal!.x-p.x)*(o.goal.x-o.x)<0);
    if(!opposing)return false;
    const side=p.id.localeCompare(opposing.id)<0?-.53:.53;
    if(Math.abs(p.z-side)<.22||p.path.length>=8)return false;
    p.path.unshift({x:p.x,z:side});p.activity='yield';p.activityUntil=w.time+3;
    cue(w,p,'decline',opposing);return true;
  }
  case 'migration': {
    if(p.goal||p.seatId||p.activity==='sleep'||p.personalSpace<.75)return false;
    // After repeated local detours, choose a genuinely quieter bay.
    const direction=p.x>=target.x?1:-1;
    const options=[1.3,2.6,3.9].map(offset=>({x:clamp(p.x+direction*offset,-11.3,11.3),z:p.z<0?-.45:.45}));
    const goal=options.map(point=>({point,load:near(w,grid,point,1.4,p.id).length+distance(p,point)*.38}))
     .sort((a,b)=>a.load-b.load)[0].point;
    if(distance(goal,p)<.55)return false;
    plan(w,p,goal,'avoid');cue(w,p,'withdraw',target);return true;
  }
  case 'climate': {
    if(p.seatId||p.goal||p.activity==='sleep')return false;
    const field=w.fields.find(f=>(f.itemId??f.id)===event.interventionId&&f.tool==='draft');
    if(!field||distance(p,field)>=field.radius)return false;
    const leave=p.personalSpace>.74||p.patience<.55;
    const goal=leave?standGoal(w,p,grid,field):{x:field.x,z:clamp(field.z,-.55,.55)};
    if(distance(goal,p)<.5)return false;
    plan(w,p,goal,leave?'avoid':'stand');p.causalFieldId=field.itemId??field.id;
    cue(w,p,leave?'withdraw':'shrug',field);return true;
  }
  case 'exit-rush':
    if(p.destination!==w.stationIndex+1||w.phase!=='arriving')return false;
    if(p.activity==='sleep'||p.activity==='phone'){
     p.activity='idle';p.nextDecision=w.time;cue(w,p,'wake',target);return true;
    }
    if(p.intent==='exit'&&p.luggage&&p.bagMode==='back'){
     p.bagMode='front';cue(w,p,'bag',target);return true;
    }
    return false;
  case 'friends': {
    if(p.seatId||p.goal||!p.friendGroup||p.sociability<.35)return false;
    const friend=people.find(o=>o.id!==p.id&&o.friendGroup===p.friendGroup);
    if(!friend||distance(p,friend)<2)return false;
    const goal={x:clamp(friend.x+(p.x<friend.x?-.8:.8),-11.4,11.4),z:clamp(friend.z,-.55,.55)};
    plan(w,p,goal,'friend');cue(w,p,'look',friend);return true;
  }
  case 'silence':
    if(p.activity!=='chat')return false;
    p.activity='idle';p.activityUntil=w.time+10;cue(w,p,'decline',target);return true;
  case 'duel': case 'brawl': return false; // handled by developConfrontation
  case 'chaos': {
    if(p.seatId||p.goal||p.activity==='sleep'||p.patience>.75)return false;
    const linked=w.incidents.filter(e=>state.links?.includes(e.id));
    const local=linked.find(e=>distance(e.point,p)<2.7);
    if(!local)return false;
    if(p.activity==='phone'||p.activity==='read'){
      p.activity='idle';p.activityUntil=w.time+6;cue(w,p,'surprise',local.point);return true;
    }
    const goal=standGoal(w,p,grid,local.point);if(distance(goal,p)<.55)return false;
    plan(w,p,goal,'avoid');cue(w,p,'withdraw',local.point);return true;
  }
 }
}

// ===== SECTION: Comic confrontations =====
const isContest = (event: Incident) => event.special?.kind === 'duel' || event.special?.kind === 'brawl';
const canContest = (p: Passenger) => p.intent !== 'exit' && !p.seatId && (!p.goal || p.blockedFor>1.5) && p.activity !== 'sleep';
const resolvePressure = (p: Passenger) => p.stress - p.fatigue * .24 - p.patience * 19 + trait(p,'competitive') * 6 + trait(p,'temper') * 4;

function developConfrontation(w: World, event: Incident, people: Passenger[]): void {
  const state = event.special!;
  const contestants = people.filter(p => state.contestants?.includes(p.id) && canContest(p) && distance(p,event.point) < 2.2);
  const atLeast = state.kind === 'duel' ? 2 : 3;
  const mediator = state.steps > 2 ? people.find(p => !state.contestants?.includes(p.id) &&
    p.intent !== 'exit' && p.patience > .72 && p.stress < 65 && distance(p,event.point) < 1.8) : undefined;
  if (contestants.length < atLeast || state.steps >= 6 || mediator) {
    state.result = mediator ? 'mediated' : contestants.length < atLeast ? 'dispersed' : 'retreated';
    if (mediator) {
      cue(w,mediator,'calm',event.point);
      affect(w,event,mediator);
    }
    const withdrawing = [...contestants].sort((a,b)=>resolvePressure(a)-resolvePressure(b))[0];
    for (const p of contestants) {
      p.stress = Math.max(0,p.stress-(p===withdrawing?13:8));
      cue(w,p,p===withdrawing ? 'retreat' : 'shrug',event.point);
    }
    if (state.stage !== 'omen') state.stage = 'settling';
    event.until = w.time;
    event.status = 'resolved';
    return;
  }
  for (const [index,p] of contestants.entries()) {
    const other = contestants[(index+1)%contestants.length];
    cue(w,p,state.steps===1?'square-off':state.steps%2===index%2?'parry':'square-off', other);
    if(state.steps>1) {
      p.fatigue = Math.min(100,p.fatigue+1.4);
      p.stress = Math.max(0,p.stress-.75);
      affect(w,event,p);
    }
  }
  if (state.steps===1) return;
  for (const p of people) {
    if (state.contestants?.includes(p.id)||event.affectedIds?.includes(p.id)||p.intent==='exit'||
        distance(p,event.point)>2.6||p.activity==='sleep'||p.patience>.9) continue;
    cue(w,p,p.patience>.67?'calm':'surprise',event.point);
    if (p.activity==='phone'||p.activity==='read') {
      p.activity='idle';
      p.activityUntil=w.time+6;
    } else if (p.activity==='chat'&&p.patience>.56) {
      p.activity='idle';
      p.activityUntil=w.time+5;
    } else continue; // Glancing alone doesn't add to the event's impact.
    affect(w,event,p);
  }
  state.evidence=event.affectedIds?.length??0;
  if(state.stage==='omen'){
    state.stage='developing';
    w.metrics.specialCount=(w.metrics.specialCount??0)+1;
    w.metrics.troubleCount=(w.metrics.troubleCount??0)+1;
    w.metrics[`repeat_special:${state.kind}`]=(event.repeatIndex??0)+1;
    if(!w.incidentTypes.includes(event.type))w.incidentTypes.push(event.type);
  } else if (state.steps>=3) state.stage='peak';
}
function findConfrontations(w: World, grid: Grid): void {
  const active=w.incidents.find(e=>isContest(e)&&e.status==='active');
  if (active?.special?.kind==='brawl'||w.phase==='boarding'||w.phase==='arriving') return;
  const cooldown=w.incidents.some(e=>isContest(e)&&e.status==='resolved'&&w.time-e.time<130);
  if(!active&&cooldown)return;
  const accept=(p:Passenger)=>canContest(p)&&resolvePressure(p)>26;
  const recent=w.incidents.filter(e=>w.time-e.time<24&&['complaint','noise-request','seat-taken','bag-touch','front-tight','blocked','prop-block','priority-remark'].includes(e.type));
  if (active?.special?.contestants) {
    if(active.special.stage==='omen') return;
    const members=w.passengers.filter(p=>active.special?.contestants?.includes(p.id)&&accept(p));
    const response=recent.find(e=>e.time>active.time&&distance(e.point,active.point)<2&&
      members.some(member=>e.participants.includes(member.id))&&
      e.participants.some(id=>!members.some(member=>member.id===id)&&
        near(w,grid,active.point,1.9).some(p=>p.id===id&&accept(p))));
    const newMembers=response?near(w,grid,active.point,1.9).filter(p=>!members.includes(p)&&accept(p)&&
      response.participants.includes(p.id)):[];
    if(members.length===2&&newMembers.length){
      const group=[...members,...newMembers].slice(0,6);
      const event=startSpecial(w,'brawl',[...group,...near(w,grid,active.point,2.5).filter(p=>!group.includes(p)).slice(0,8)],active);
      if(event?.special){
        event.special.contestants=group.map(p=>p.id);
        event.special.links=[active.id,response!.id];
        event.special.expiresAt=w.time+20;event.until=w.time+20;
        active.special.result='dispersed';
        active.special.stage='settling'; active.status='resolved'; active.until=w.time;
      }
    }
    return;
  }
  for (const base of recent.slice(-14).reverse()) {
    const related=w.passengers.filter(p=>base.participants.includes(p.id)&&accept(p)&&distance(p,base.point)<2);
    if(related.length<2)continue;
    const relatedReport=recent.find(e=>e.id!==base.id&&distance(e.point,base.point)<1.8&&
      related.some(p=>e.participants.includes(p.id))&&
      e.participants.some(id=>!base.participants.includes(id)&&w.passengers.some(p=>p.id===id&&accept(p)&&distance(p,base.point)<2)));
    const all=relatedReport?[...new Set([...related,...w.passengers.filter(p=>relatedReport.participants.includes(p.id)&&accept(p)&&distance(p,base.point)<2)])]:related;
    const kind=all.length>=3?'brawl':'duel';
    if(kind==='duel'&&resolvePressure(related[0])+resolvePressure(related[1])<66)continue;
    const members=all.slice(0,kind==='duel'?2:6);
    const witnesses=near(w,grid,base.point,2.5).filter(p=>!members.includes(p)).slice(0,8);
    const event=startSpecial(w,kind,[...members,...witnesses],base);
    if(event?.special){
      event.special.contestants=members.map(p=>p.id);
      if(relatedReport&&kind==='brawl')event.special.links=[base.id,relatedReport.id];
      event.special.expiresAt=w.time+20;event.until=w.time+20;
      break;
    }
  }
}

function evolveSpecials(w:World,grid:Grid):void {
 for(const event of w.incidents.filter(e=>e.special&&e.status==='active')){
  const state=event.special!;
  if(w.time<state.nextAt)continue;
  state.nextAt=w.time+3;state.steps++;
  const people=event.participants.map(id=>w.passengers.find(p=>p.id===id)).filter((p):p is Passenger=>Boolean(p));
  if(people.length<2||w.time>=state.expiresAt||state.steps>=10){
   event.status='resolved';event.until=w.time;
   if(state.stage!=='omen')state.stage='settling';
   continue;
  }
  if(isContest(event)){developConfrontation(w,event,people);continue;}
  const actions=state.actions??={};
  // Confirm observable results for physical actions. A requested plan or
  // an animation cue alone never counts as a moved or re-equipped rider.
  for(const p of people){
   if(actions[p.id]==='move'&&state.origin[p.id]&&distance(state.origin[p.id],p)>.32||actions[p.id]==='bag'&&p.bagMode==='front'){
    actions[p.id]='done';affect(w,event,p);
   }
  }
  let responses=0;
  for(const p of people){
   if(actions[p.id]||responses>=2||!respondToSpecial(w,event,p,people,grid))continue;
   responses++;state.origin[p.id]={x:p.x,z:p.z};
   if(state.kind==='bag-wave')actions[p.id]='bag';
   else if(['seat-rush','faceoff','migration','climate','friends','chaos'].includes(state.kind)&&p.goal)actions[p.id]='move';
   else {actions[p.id]='done';affect(w,event,p);}
  }
  state.evidence=Object.values(actions).filter(action=>action==='done').length;
  if(state.stage==='omen'&&state.evidence>=2){
   const directHandoff=Boolean(state.carrierId)||state.kind==='chaos';
   const sharedCooldown=w.incidents.some(other=>other.id!==event.id&&other.special&&other.special.stage!=='omen'&&
    w.time-other.time<(event.interventionId?80:210));
   if(sharedCooldown&&!directHandoff){event.status='resolved';event.until=w.time;continue;}
   state.stage='developing';
   w.metrics.specialCount=(w.metrics.specialCount??0)+1;
   w.metrics.troubleCount=(w.metrics.troubleCount??0)+1;
   w.metrics[`repeat_special:${state.kind}`]=(event.repeatIndex??0)+1;
   if(!w.incidentTypes.includes(event.type))w.incidentTypes.push(event.type);
  }
  if(state.stage==='developing'&&state.evidence>=Math.min(people.length,4)&&state.steps>=3){
   state.stage='peak';
   if(state.kind==='chaos'){
    const spread=Object.values(event.exposures??{}).map(point=>point.x);
    if(Math.max(...spread)-Math.min(...spread)>=5)event.peakLevel=5;
   }
  }
  if(state.stage==='omen'&&state.steps>=5){event.status='resolved';event.until=w.time;}
  if(state.kind==='chaos'&&state.stage==='peak'&&state.evidence>=4){
   const spread=Object.values(event.exposures??{}).map(point=>point.x);
   if(Math.max(...spread)-Math.min(...spread)>=4.8)event.peakLevel=5;
  }
  if(state.stage==='peak'&&state.steps>=7){state.stage='settling';event.until=Math.min(event.until,w.time+5);}
 }
 if(w.step%30!==0||w.phase==='finished'||w.stationIndex===0&&w.phase==='boarding')return;
 findConfrontations(w,grid);
 const recent=w.incidents.filter(e=>!e.special&&e.status==='active'&&w.time-e.time<20);
 for(const base of recent.slice(-12)){
  const p=w.passengers.find(p=>p.id===base.participants[0]);if(!p)continue;
  const local=near(w,grid,p,3.2).filter(p=>p.intent!=='exit');
  const related=w.passengers.filter(o=>base.participants.includes(o.id));
  const bags=local.filter(p=>p.luggage),chat=local.filter(p=>p.activity==='chat'),moving=local.filter(p=>p.goal);
  const conditions:[SpecialKind,boolean,Passenger[]][]=[
   ['seat-rush',base.type==='seat-taken'&&related.length>=2,[...related,...local.filter(o=>!related.includes(o)&&!o.goal&&!o.seatId&&o.fatigue>40)].slice(0,5)],
   ['offer-wave',base.type==='offer'&&local.filter(p=>p.age>=60||p.activity==='yield').length>=2,[...related,...local.filter(p=>!p.seatId&&!related.includes(p))].slice(0,6)],
   ['bag-wave',['bag-touch','front-tight','bag-front'].includes(base.type)&&bags.length>=3,bags.slice(0,8)],
   ['chat-circle',['chat','attention','noise-request'].includes(base.type)&&chat.length>=3,local.filter(p=>p.sociability>.35).slice(0,10)],
   ['debate',(base.type==='priority-remark'&&related.length>=2||['noise-request','complaint'].includes(base.type)&&chat.length>=2)&&local.some(p=>p.patience>.6),[...related,...local.filter(p=>!related.includes(p))].slice(0,10)],
   ['heads-turn',['watch','service-watch','priority-look'].includes(base.type)||['complaint','noise-request'].includes(base.type)&&(base.affectedIds?.length??0)>=5,local.slice(0,10)],
   ['faceoff',base.type==='blocked'&&moving.length>=2&&moving.some(a=>moving.some(b=>a.id!==b.id&&distance(a,b)<1.4&&(a.goal!.x-a.x)*(b.goal!.x-b.x)<0)),moving.slice(0,6)],
   ['migration',['guided-flow','prop-block'].includes(base.type)&&local.length>=5||moving.filter(p=>p.intent==='avoid').length>=3,[...related,...local.filter(o=>!related.includes(o))].slice(0,10)],
   ['climate',base.type==='draft'&&local.filter(p=>p.intent==='avoid').length>=2,local.filter(p=>p.intent==='avoid'||p.blockedFor>1).slice(0,8)],
   ['friends',base.type==='apart'&&local.some(p=>p.blockedFor>1),local.filter(o=>o.friendGroup&&related.some(p=>p.friendGroup===o.friendGroup)).slice(0,6)],
   ['silence',['noise-request','priority-remark'].includes(base.type)&&chat.length>=2&&local.filter(p=>p.patience>.6).length>=2,local.slice(0,8)],
  ];
  for(const [kind,valid,people]of conditions)if(valid)startSpecial(w,kind,people,base);
 }
 if(w.phase==='arriving'){
  const exiting=w.passengers.filter(p=>p.destination===w.stationIndex+1&&p.intent==='exit');if(exiting.length>=4)startSpecial(w,'exit-rush',exiting.slice(0,16),recent.find(e=>e.type==='notice'));
 }
 // Two developed episodes can meet when a rider whose movement we
 // confirmed in one carries the change into the other episode's site.
 const developed=w.incidents.filter(e=>e.special&&e.special.kind!=='chaos'&&e.special.stage!=='omen'&&w.time-e.until<8);
 for(const b of developed){
  const a=developed.find(e=>e.id===b.special!.carrierId)??developed.find(e=>e.time<b.time&&e.special!.kind!==b.special!.kind&&b.affectedIds?.some(id=>{
   const entry=e.special!.origin[id], exit=e.exposures?.[id];
   return entry&&exit&&distance(entry,exit)>.34&&distance(exit,b.point)<2.6&&distance(entry,b.point)>distance(exit,b.point)+.3;
  }));
  if(!a||Math.abs(a.point.x-b.point.x)<2.45||w.incidents.some(e=>e.special?.kind==='chaos'&&w.time-e.time<260))continue;
  const area=w.passengers.filter(p=>distance(p,a.point)<2.7||distance(p,b.point)<2.7);
  if(area.length<8)continue;
  const event=startSpecial(w,'chaos',area,b);
  if(event){event.special!.links=[a.id,b.id];event.interventionId??=a.interventionId;}
  break;
 }
 for(const source of developed){
  if(!['migration','climate','friends','seat-rush'].includes(source.special!.kind))continue;
  for(const [id,from] of Object.entries(source.special!.origin)){
   const carrier=w.passengers.find(p=>p.id===id);
   if(!carrier||source.special!.actions?.[id]!=='done'||distance(from,carrier)<1.4
       ||Math.abs(carrier.x-source.point.x)<2.7)continue;
   const others=near(w,grid,carrier,2.6,carrier.id).filter(p=>!source.participants.includes(p.id)&&!p.goal&&p.intent!=='exit');
   if(others.length<2||!others.some(p=>['read','phone'].includes(p.activity)))continue;
   const next=startSpecial(w,'heads-turn',[carrier,...others],source);
   if(next){next.special!.carrierId=source.id;next.cause=source.title+'から近づいた乗客';}
   break;
  }
 }
 refreshScores(w);
}

// ===== SECTION: Automatic route, fixed-step clock and intervention =====
function updateMetrics(w: World): void {
  const count = w.passengers.length;
  w.metrics.stress = count ? w.passengers.reduce((sum, p) => sum + p.stress, 0) / count : 0;
  w.metrics.crowding = count / 76 * 100;
  w.metrics.noise = clamp(w.passengers.filter(p => p.activity === 'chat').length * 5, 0, 100);
  w.metrics.flow = count ? 100 * (1 - w.passengers.filter(p => p.blockedFor > 1).length / count) : 100;
  w.metrics.affected = w.affectedIds.length;
}
function finish(w: World): void {
  for(const item of w.items??[]) recoverPlacement(w,item);
  if(w.items)w.items=[];
  for(const p of w.passengers)delete p.awakened;
  for(const entry of w.rosterSchedule??[])if(entry.status==='scheduled')entry.status='missed';
  w.crowdItemId=undefined;
  w.phase = 'finished'; w.fields = []; w.accumulator=0;
  const types = w.incidentTypes.length;
  const result=journeyScore(w);
  const label = result.levels[4] ? '前代未聞の車内' : result.levels[3] ? '大混乱' : w.metrics.blockedSeconds > 250 || w.delay > 120 ? '足止めの続いた車内'
    : w.metrics.incidents > 50 && types > 6 ? '落ち着かない車内' : 'それぞれの通勤';
  w.outcome = { label, summary: `${result.score}点 · トラブル${result.troubles}件、${result.types}種類。最大${result.maxAffected}人へ広がりました。`,
    totalIncidents: w.metrics.incidents, distinctTypes: types, affected: w.metrics.affected,
    delay: w.delay, blockedSeconds: w.metrics.blockedSeconds };
}
function route(w: World, grid: Grid): void {
  if (w.time >= w.duration + 300) { finish(w); return; }
  if (w.phase === 'running' || w.phase === 'arriving') {
    const arrival = stopTimes(w)[w.stationIndex + 1] + w.delay;
    if (w.time >= arrival - 36) w.phase = 'arriving';
    if (w.time >= arrival) {
      w.stationIndex++; w.phase = 'boarding'; w.stopStartedAt = w.time;
      w.boardingRemaining = (w.boardingPlan === 2 ? BOARDINGS : LEGACY_BOARDINGS)[w.stationIndex] + (w.stationIndex!==TERMINAL&&w.crowdItemId?6:0);
      if(w.stationIndex!==TERMINAL&&w.crowdItemId){
        w.items=w.items?.filter(item=>item.id!==w.crowdItemId);
        w.crowdItemId=undefined;
      }
      w.nextBoardingAt = w.time + 3;
      for (const p of w.passengers) {
        p.nextDecision = Math.min(p.nextDecision, w.time + random(w) * 2);
        if (w.stationIndex === TERMINAL) p.destination = TERMINAL;
      }
    }
    return;
  }
  if (w.stationIndex === TERMINAL) {
    if (!w.passengers.length || w.time - w.stopStartedAt > 80) finish(w);
    return;
  }
  if (w.boardingRemaining && w.time >= w.nextBoardingAt) {
    const start = Math.floor(random(w, 'spawn') * DOORS.length);
    const alternatives = w.boardingPlan === 2 ? DOORS.length : 1;
    let door: Vec | undefined;
    for (let offset = 0; offset < alternatives; offset++) {
      const candidate = DOORS[(start + offset) % DOORS.length];
      if (near(w, grid, { x: candidate.x, z: -1.5 }, .9).length < 2) {
        door = candidate;
        break;
      }
    }
    if (door && w.passengers.length < 120) {
      const p = makePassenger(w, door.x, -1.56, true);
      if (w.nextId % 7 < 2) p.friendGroup = `b${w.stationIndex}-${Math.floor(w.nextId / 7)}`;
      w.passengers.push(p); w.metrics.boarded++; w.boardingRemaining--; w.nextBoardingAt = w.time + (w.boardingPlan === 2 ? 1.45 : 1.7);
    } else w.nextBoardingAt = w.time + 1.3;
  }
  // A migrated Chiyoda dwell has index zero but still retains its intermediate timing.
  const originDwell = w.stationIndex === 0 && w.stopStartedAt === 0;
  const dwell = originDwell ? 90 : 18;
  const maximumDwell = originDwell ? 110 : 25;
  const elapsedTicks = w.step - Math.round(w.stopStartedAt * 10);
  if (elapsedTicks >= dwell * 10) {
    const waitingExits = w.passengers.some(p => p.destination <= w.stationIndex);
    if ((waitingExits || w.boardingRemaining) && elapsedTicks < maximumDwell * 10) { w.delay = Math.round((w.delay + STEP) * 10) / 10; return; }
    w.metrics.missed += w.boardingRemaining; w.boardingRemaining = 0;
    for(const entry of w.rosterSchedule??[])if(entry.status==='scheduled'&&entry.boardStation===w.stationIndex)entry.status='missed';
    for (const p of w.passengers.filter(p => p.destination <= w.stationIndex)) {
      p.destination = Math.min(TERMINAL, w.stationIndex + 1); cancelJourney(w, p);
      w.metrics.missed++; react(w, p, '次で降りよう');
    }
    w.phase = 'running';
  }
}
function stepWorld(w: World): void {
  w.step++; w.time = w.step / 10; w.checks = 0;
  const grid = buildGrid(w);
  w.fields = w.fields.filter(field => field.expiresAt > w.time);
  if(w.items?.length){
    for(const item of w.items)if(item.expiresAt<=w.time)recoverPlacement(w,item);
    w.items=w.items.filter(item=>item.expiresAt>w.time);
    if(w.crowdItemId&&!w.items.some(item=>item.id===w.crowdItemId))w.crowdItemId=undefined;
    if(w.step%10===0)evolveItems(w,grid);
  }
  for (const event of w.incidents) if (event.until <= w.time) event.status = 'resolved';
  if (w.step % 10 === 0) {evolvePrioritySeats(w,grid);evolveIncidents(w, grid);evolveSpecials(w,grid);}
  for (const seat of w.seats) if (seat.reservedBy && seat.reservedUntil <= w.time) { seat.reservedBy = null; seat.reservedUntil = 0; }
  route(w, grid);
  if (w.phase === 'finished') return;
  // Neighborhood observations are consumed synchronously by each rider.
  const locals: Passenger[] = [], ranges: number[] = [], close: Passenger[] = [];
  for (const p of w.passengers) {
    stimulus(w, p, grid, STEP, locals, ranges, close);
    if (w.time >= p.nextDecision && p.activity !== 'bagadjust') decide(w, p, grid);
    walk(w, p, grid, STEP);
    if (p.blockedFor > .5) w.metrics.blockedSeconds += STEP;
  }
  w.passengers = w.passengers.filter(p => {
    if (p.intent === 'exit' && p.z <= -2.1 && w.phase === 'boarding') {
      releaseSeat(w, p);
      (w.departureRewards ??= []).push({ passengerId: p.id, profileId: p.profileId, station: w.stationIndex,
        time: w.time, x: p.x, z: p.z, ...passengerValue(p) });
      w.metrics.alighted++;
      return false;
    }
    return true;
  });
  updateMetrics(w);
}
export function tick(world: World, dt: number): void {
  if (world.paused || world.phase === 'finished' || !Number.isFinite(dt) || dt <= 0 || dt > 1) return;
  world.accumulator += dt;
  // No game callbacks can run while the index is installed.
  incidentIndexes.set(world, new IncidentIndex(world.incidents));
  try {
    while (world.accumulator + 1e-9 >= STEP) {
      if ((world.phase as World['phase']) === 'finished') break;
      world.accumulator = Math.round(Math.max(0, world.accumulator - STEP) * 1e9) / 1e9;
      stepWorld(world);
    }
  } finally {
    incidentIndexes.delete(world);
  }
}
export function intervene(w: World, tool: Tool, point: Vec, targetId?: string): { applied: boolean; message: string } {
  if (w.paused || w.phase === 'finished') return { applied: false, message: '停止中は介入できません。' };
  if (!['guide', 'spark', 'draft','attention'].includes(tool) || !point || !Number.isFinite(point.x) || !Number.isFinite(point.z)
    || Math.abs(point.x) > 11.7 || Math.abs(point.z) > INTERIOR_Z) return { applied: false, message: '車内の場所を選んでください。' };
  if (w.time < w.nextInterventionAt) return { applied: false, message: '周囲の反応を少し待ちましょう。' };
  const selected = targetId ? w.passengers.find(p => p.id === targetId) : undefined;
  if (targetId && !selected) return { applied: false, message: 'その乗客はすでに降車しています。' };
  const location = selected ? { x: selected.x, z: selected.z } : { x: point.x, z: point.z };
  const grid=buildGrid(w);
  const locals = near(w, grid, location, TOOL_RADIUS[tool]);
  if (tool === 'spark' && !locals.length) return { applied: false, message: '近くに乗客がいません。' };
  w.nextInterventionAt = w.time + 3;
  if (tool === 'attention') {
    const source=w.incidents.filter(e=>e.status==='active'&&distance(e.point,location)<3).sort((a,b)=>Number(Boolean(b.special))-Number(Boolean(a.special)))[0];
    let reacted=0;for(const p of locals){if(p.intent==='exit'||p.activity==='sleep'||p.patience>.85||p.cue?.kind==='look'&&p.cue.until>w.time)continue;cue(w,p,'look',source?.point??location,5);p.cue!.promptedAt=w.time;reacted++;}
    return {applied:reacted>0,message:reacted?`${reacted}人が周囲の様子に気づきました。`:'今は周囲を見る余裕がありません。'};
  }
  if (tool === 'spark') {
    for (const p of locals) {
      if (p.intent === 'exit' || p.state === 'exiting' || p.activity === 'sleep' || p.stress > 85) continue;
      p.sparkExposure = w.time - p.lastSparkAt < 40 ? p.sparkExposure + 1 : 0; p.lastSparkAt = w.time;
      if (p.sparkExposure > 2 || p.sociability < .2) { react(w, p, '今はちょっと'); continue; }
      p.activity = p.sociability > .45 ? 'chat' : 'idle'; p.activityUntil = w.time + 10 + p.sociability * 10;
      p.nextDecision = Math.max(p.nextDecision, w.time + 3); react(w, p, p.activity === 'chat' ? 'その話、聞いた？' : '何だろう');
      p.lastStimulus = w.time;
      incident(w, 'attention', '話題が広がる', '話しかけるきっかけに気づき、近くへ声や視線が向いた。', p, [], ['T185', 'T312']);
    }
  } else {
    const repeated = w.fields.find(f => f.tool === tool && distance(f,location)<1.5);
    if (repeated) return {applied:false,message:'同じ場所の反応が続いています。別の様子を観察しましょう。'};
    if (w.fields.length >= 8) w.fields.shift();
    w.fields.push({ id: `f${w.nextFieldId++}`, tool, ...location, radius: TOOL_RADIUS[tool],
      strength: 1, startsAt: w.time, expiresAt: w.time + (tool === 'guide' ? 18 : 24) });
    const field=w.fields.at(-1)!;
    for (const p of locals) {
      if(p.intent==='exit'||p.intent==='seat'||p.seatId||p.activity==='sleep'||p.activity==='bagadjust')continue;
      if(tool==='guide'){
        if(p.goal||p.sociability<.32)continue;
        const choice:{field:Field;changed?:boolean}={field};
        const goal=standGoal(w,p,grid,undefined,choice);
        if(choice.changed&&distance(goal,p)>.35){plan(w,p,goal,'stand');p.causalFieldId=field.id;p.guideOrigin={x:p.x,z:p.z};cue(w,p,'look',goal);}
      }else if(!p.goal) p.nextDecision=Math.min(p.nextDecision,w.time+.5);
    }
  }
  return { applied: true, message: tool === 'guide' ? '周囲の移動先を目立たせました。' : tool === 'spark' ? '話題のきっかけを作りました。' : '局所的な風が生まれました。' };
}

// ===== SECTION: Item effects (purchase and inventory belong to the profile) =====
export function itemKindOf(id:string):ItemId | undefined {
  const name=/^i\d+-([a-z]+)$/.exec(id)?.[1];
  return isItemId(name)?name:undefined;
}
function recoverPlacement(w:World,item:ActiveItem):void {
  if(item.kind==='bottle'||item.kind==='luggage'||item.kind==='can') {
    (w.recoveredItems ??= []).push({id:item.id,kind:item.kind==='can'?'bottle':item.kind});
  }
}
const isPlacedProp = (kind:ItemId) => kind==='can'||kind==='bottle'||kind==='puddle'||kind==='luggage';
const failItem = (message:string) => ({applied:false as const,message});

type ItemPreview = {applied:false;message:string}|{applied:true;message:string;point:Vec};
export function previewItem(w: World, kind: ItemId, point: Vec, targetId?: string): ItemPreview {
  if(!Object.hasOwn(ITEMS,kind)) return failItem('アイテムを選んでください。');
  if(kind==='manual'||kind==='badge')return failItem('登録乗客の育成画面を開いてください。');
  if(kind==='drink') {
    if(w.phase==='finished')return failItem('運行中の登録乗客を選んでください。');
    const selected=w.passengers.find(p=>p.id===targetId);
    if(!selected?.training||selected.awakened||selected.intent==='exit')return failItem('強化中ではない乗車中の登録乗客が対象です。');
    return {applied:true,message:'使用できます。',point:{x:selected.x,z:selected.z}};
  }
  if(w.paused||w.phase==='finished') return failItem('運行を再開してから使用してください。');
  if(w.time<w.nextInterventionAt) return failItem('周囲の反応を少し待ちましょう。');
  const selected=targetId?w.passengers.find(p=>p.id===targetId):undefined;
  if(targetId&&!selected)return failItem('対象の乗客はすでに降車しました。');
  const location=itemDefinition(kind).category==='placed'?point:selected??point;
  if(!location||!Number.isFinite(location.x)||!Number.isFinite(location.z)||
      Math.abs(location.x)>11.7||Math.abs(location.z)>INTERIOR_Z)return failItem('車内を選んでください。');
  if(itemDefinition(kind).category==='placed'){
    if(Math.abs(location.z)>AISLE_HALF_WIDTH || DOORS.some(d=>Math.abs(d.x-location.x)<.48))
      return failItem('扉を避け、通路の床を選んでください。');
    const clearance=kind==='luggage'?.55:.32;
    if(w.passengers.some(p=>distance(p,location)<clearance))return failItem('乗客の足元には配置できません。');
  }
  const item=itemDefinition(kind);
  const active=w.items??[];
  if(active.length>=12||item.category==='placed'&&active.filter(a=>isPlacedProp(a.kind)).length>=4)return failItem('配置は4個までです。');
  if(active.some(a=>a.kind===kind&&(item.category!=='placed'||distance(a,location)<1)))return failItem('同じ効果が続いています。');
  if(isPlacedProp(kind)&&active.some(a=>isPlacedProp(a.kind)&&distance(a,location)<.4))return failItem('そこには別の物があります。');
  if(kind==='shake'&&w.phase!=='running')return failItem('揺れは走行中に使えます。');
  if(kind==='hold'&&(w.phase!=='running'||w.delay+item.duration>280||w.time+item.duration>w.duration+280))
    return failItem('この区間では見合わせられません。');
  if(kind==='crowd'&&(w.phase==='boarding'||w.stationIndex>=TERMINAL-1||w.crowdItemId))
    return failItem('次に乗車がある駅の手前で使えます。');
  return {applied:true,message:'使用できます。',point:{x:location.x,z:location.z}};
}
export const checkItemPlacement = previewItem;
export function applyItem(w: World, kind: ItemId, point: Vec, targetId?: string): {applied:boolean;message:string;itemId?:string} {
  const preview=previewItem(w,kind,point,targetId);
  if(!preview.applied)return preview;
  const location=preview.point;
  const item=itemDefinition(kind);
  const active=w.items??[];
  const id=`i${w.nextItemId??0}-${kind}`;
  const expiresAt=Math.min(w.duration + 340,kind==='crowd'?stopTimes(w)[w.stationIndex+1]+w.delay+1:w.time+item.duration);
  if(kind==='hold'){
    w.delay=Math.round((w.delay+item.duration)*10)/10;
  } else if(kind==='crowd'){
    w.crowdItemId=id;
  } else if(kind==='drink'){
    const selected=w.passengers.find(p=>p.id===targetId)!;
    selected.awakened=true;
    w.metrics.itemsApplied=(w.metrics.itemsApplied??0)+1;
    react(w,selected,'やる気が出た');
    return {applied:true,message:'運行中の能力が一時的に上がりました。'};
  }

  w.nextItemId=(w.nextItemId??0)+1;
  w.nextInterventionAt=w.time+Math.max(3,item.cooldown);
  w.metrics.itemsApplied=(w.metrics.itemsApplied??0)+1;
  w.items=[...active,{id,kind,x:location.x,z:location.z,startsAt:w.time,expiresAt}];
  return {applied:true,itemId:id,message:`${item.label}を${item.category==='placed'?'配置':'使用'}しました。`};
}
export function removeItem(w:World,id:string):boolean{
  if(w.phase==='finished')return false;
  const item=w.items?.find(value=>value.id===id&&value.expiresAt>w.time&&(value.kind==='bottle'||value.kind==='luggage'||value.kind==='can'));
  if(!item)return false;
  w.items=w.items!.filter(value=>value!==item);
  w.fields=w.fields.filter(field=>field.itemId!==id);
  w.metrics.itemsCleared=(w.metrics.itemsCleared??0)+1;
  return true;
}
function evolveItems(w:World,grid:Grid):void {
  const items=w.items!;
  const shaking=items.find(item=>item.kind==='shake');
  for(const item of items){
    if(isPlacedProp(item.kind)&&(item.kind==='can'||item.kind==='bottle')&&w.phase==='running'){
      const direction=parseInt(item.id.slice(1),10)%2?1:-1;
      const shift=(shaking?.kind==='shake'?.24:.035)*direction*Math.sin((w.time-item.startsAt)*.8);
      item.x=clamp(item.x+shift,-11.65,11.65);
    } else if(item.kind==='hold'){
      for(const p of w.passengers){
        if(p.intent==='exit'||p.goal||p.activity==='sleep'||p.itemResponse?.id===item.id)continue;
        p.itemResponse={id:item.id,until:item.expiresAt};
        const changed=p.activity==='idle'||p.activity==='chat';
        if(changed&&p.patience<.58){
          p.activity='phone';p.activityUntil=Math.min(item.expiresAt,w.time+12);
          p.fatigue=Math.min(100,p.fatigue+.6);
          cue(w,p,'shrug',p,3);
          incident(w,'service-watch','運行状況を確認','運転見合わせの案内を受け、会話や待機から画面確認に切り替えた。',p,[],['T158'],8,null,item.id);
        }
      }
      continue;
    } else if(!isPlacedProp(item.kind)&&item.kind!=='shake')continue;
    const locals=item.kind==='shake'?w.passengers:near(w,grid,item,itemDefinition(item.kind)!.radius);
    for(const p of locals){
      if(p.intent==='exit'||p.activity==='sleep'||p.itemResponse?.id===item.id&&p.itemResponse.until>w.time)continue;
      if(item.kind==='shake'){
        p.itemResponse={id:item.id,until:w.time+6};
        cue(w,p,p.seatId?'surprise':'stumble',p,2);
        if(!p.seatId&&!p.goal&&p.luggage&&p.bagMode==='back'){
          p.activity='bagadjust';p.activityUntil=w.time+2;
        }
        continue;
      }
      if(p.seatId||p.goal||p.patience> .86)continue;
      const proximity=distance(p,item);
      p.itemResponse={id:item.id,until:w.time+12};
      if(item.kind==='bottle'&&proximity<.65&&p.patience>.68){
        cue(w,p,'pick-up',item);
        recoverPlacement(w,item);
        w.items=w.items!.filter(value=>value!==item);
        w.metrics.itemsCleared=(w.metrics.itemsCleared??0)+1;
        break;
      }
      if((item.kind==='can'||item.kind==='bottle')&&p.patience>.5){
        cue(w,p,'look',item,3);
        if(p.activity==='read'||p.activity==='phone'){
          p.cue!.promptedAt=w.time;p.cue!.itemId=item.id;
        }
        continue;
      }
      if(proximity>.95)continue;
      const goal=standGoal(w,p,grid,item);
      if(distance(goal,p)<.35)continue;
      plan(w,p,goal,'avoid');
      p.causalFieldId=item.id;
      p.guideOrigin={x:p.x,z:p.z};
      react(w,p,item.kind==='puddle'?'足元に水がある':'足元を避けよう');
      cue(w,p,'withdraw',item);

    }
  }
}

// ===== SECTION: Versioned, validated interruption saves =====
export function serializeWorld(world: World): string { return JSON.stringify(world); }
function decodeWorld(raw: string, legacy = false, oldRoute = false): World | null {
  if (typeof raw !== 'string' || raw.length > 2_000_000) return null;
  try {
    const w = JSON.parse(raw) as World;
    const terminal = oldRoute ? 7 : TERMINAL;
    const times = oldRoute ? LEGACY_STOP_TIMES : stopTimes(w);
    const duration = times[terminal];
    const finite = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
    const integer = (v: unknown, min: number, max: number) => finite(v, min, max) && Number.isInteger(v);
    const text = (v: unknown, max = 120) => typeof v === 'string' && v.length <= max;
    const point = (v: unknown): v is Vec => !!v && typeof v === 'object' && finite((v as Vec).x, -11.7, 11.7) && finite((v as Vec).z, legacy ? -3.85 : MIN_Z, legacy ? 2.65 : INTERIOR_Z);
    const nullablePoint = (v: unknown) => v === null || point(v);
    if (!w || typeof w !== 'object' || w.version !== 1 || !text(w.seed, 80) || !w.seed
      || (oldRoute ? w.routeRevision !== undefined : w.routeRevision !== 2 && w.routeRevision !== 3)
      || !integer(w.step, 0, (duration + 300) * 10) || w.time !== w.step / 10 || w.duration !== duration
      || !finite(w.delay, 0, 300) || !integer(w.stationIndex, 0, terminal)
      || !['boarding', 'running', 'arriving', 'finished'].includes(w.phase) || typeof w.paused !== 'boolean'
      || !finite(w.accumulator, 0, .10000001) || !w.rng || !integer(w.rng.spawn, 1, 4294967295) || !integer(w.rng.behavior, 1, 4294967295)
      || !integer(w.nextId, 0, 10000) || !integer(w.nextIncidentId, 0, 100000) || !integer(w.nextFieldId, 0, 10000)
      || !finite(w.nextInterventionAt, 0, 2410) || !finite(w.stopStartedAt, 0, w.time)
      || !integer(w.boardingRemaining, 0, 20) || !finite(w.nextBoardingAt, 0, 2500) || !integer(w.checks, 0, 10_000_000)
      || (w.boardingPlan !== undefined && w.boardingPlan !== 2)
      || !Array.isArray(w.passengers) || w.passengers.length > 180 || !Array.isArray(w.seats)
      || !Array.isArray(w.fields) || w.fields.length > 8 || !Array.isArray(w.incidents) || w.incidents.length > 240
      || !Array.isArray(w.affectedIds) || w.affectedIds.length > 10000 || !w.affectedIds.every(id => /^p\d+$/.test(id))
      || !Array.isArray(w.incidentTypes) || w.incidentTypes.length > 80 || !w.incidentTypes.every(type => text(type, 40))) return null;
    const ids = new Set<string>();
    const seats = makeSeats(legacy ? 2.4 : SEAT_ROW_Z);
    if (w.seats.length !== seats.length) return null;
    for (let i = 0; i < seats.length; i++) {
      const seat = w.seats[i], expected = seats[i];
      if (!seat || seat.id !== expected.id || seat.x !== expected.x || seat.z !== expected.z || seat.priority !== expected.priority || seat.end !== expected.end
        || !(seat.occupantId === null || /^p\d+$/.test(seat.occupantId)) || !(seat.reservedBy === null || /^p\d+$/.test(seat.reservedBy))
        || !finite(seat.reservedUntil, 0, 2500)) return null;
    }
    const seatIds = new Set(seats.map(seat => seat.id));
    for (const p of w.passengers) {
      if (!p || !text(p.id, 12) || !/^p\d+$/.test(p.id) || ids.has(p.id) || Number(p.id.slice(1)) >= w.nextId || !point(p)
        || !['若人', '働人', '老人', '客人', '休人'].includes(p.kind) || !integer(p.age, 10, 90) || p.age % 10 !== 0
        || p.kind === '若人' && p.age > 20 || p.kind === '働人' && p.age > 60 || p.kind === '老人' && p.age < 60
        || !p.appearance || ![p.appearance.skin, p.appearance.hair, p.appearance.top, p.appearance.bottom].every(color => typeof color === 'string' && /^#[a-fA-F0-9]{6}$/.test(color))
        || !integer(p.appearance.style, 0, 3) || !finite(p.stress, 0, 100) || !finite(p.fatigue, 0, 100)
        || !['boarding', 'walking', 'standing', 'seated', 'waiting', 'exiting'].includes(p.state)
        || !['idle', 'phone', 'read', 'chat', 'sleep', 'bagadjust', 'yield'].includes(p.activity)
        || !['seat', 'stand', 'exit', 'friend', 'avoid'].includes(p.intent)
        || !(p.seatId === null || seatIds.has(p.seatId)) || !(p.targetSeatId === null || seatIds.has(p.targetSeatId))
        || typeof p.luggage !== 'boolean' || !['none', 'back', 'front', 'feet'].includes(p.bagMode) || p.luggage === (p.bagMode === 'none')
        || !integer(p.destination, 1, terminal) || !(p.friendGroup === null || text(p.friendGroup, 40))
        || !nullablePoint(p.goal) || !Array.isArray(p.path) || p.path.length > 8 || !p.path.every(point)
        || !finite(p.facing, -Math.PI, Math.PI) || !text(p.reaction, 80) || !finite(p.reactionUntil, 0, 2500)
        || !finite(p.speed, .3, 1.5) || !finite(p.personalSpace, .4, 1.2) || !finite(p.patience, 0, 1) || !finite(p.sociability, 0, 1)
        || !finite(p.nextDecision, 0, 2500) || !finite(p.activityUntil, 0, 2500) || !finite(p.goalUntil, 0, 2500)
        || !finite(p.blockedFor, 0, 2500) || !integer(p.boardedAt, 0, terminal) || !finite(p.walked, 0, 10000)
        || !nullablePoint(p.avoidPoint) || !finite(p.avoidUntil, 0, 2500) || !finite(p.lastStimulus, -100, 2500)
        || !oldRoute && (!Array.isArray(p.helpedPassengerIds) || p.helpedPassengerIds.length > 180 || !p.helpedPassengerIds.every(id => /^p\d+$/.test(id) && Number(id.slice(1)) < w.nextId) || new Set(p.helpedPassengerIds).size !== p.helpedPassengerIds.length || !finite(p.seatSeekingAfter, 0, 2500))
        || !finite(p.lastIncident, -100, 2500) || !finite(p.lastSparkAt, -100, 2500) || !integer(p.sparkExposure, 0, 10000)) return null;
      if (p.goalProgress !== undefined && (!p.goalProgress || !p.goal || !p.path.length || !point(p.goalProgress.waypoint)
        || !finite(p.goalProgress.remaining, 0, 30) || !finite(p.goalProgress.at, 0, w.time))) return null;
      if (p.rejectedSeat !== undefined && (!p.rejectedSeat || !seatIds.has(p.rejectedSeat.id) || !finite(p.rejectedSeat.until, 0, 2500))) return null;
      if (p.seatedAt !== undefined && !finite(p.seatedAt, 0, w.time)) return null;
      const avoidance = p.seatAvoidance;
      if (avoidance !== undefined && (!avoidance || !text(avoidance.sourceId, 40) || !point(avoidance.point)
        || avoidance.sourceKind !== undefined && !['draft', 'complaint', ...CONFRONTATION_TYPES].includes(avoidance.sourceKind)
        || avoidance.sourceActor !== undefined && !/^p\d+$/.test(avoidance.sourceActor)
        || !finite(avoidance.radius, 1, 4) || !finite(avoidance.severity, 0, 100)
        || !finite(avoidance.since, 0, w.time) || !finite(avoidance.lastSeen, avoidance.since, w.time)
        || avoidance.origin !== undefined && !seatIds.has(avoidance.origin)
        || avoidance.leftSeverity !== undefined && !finite(avoidance.leftSeverity, 0, 100)
        || !Array.isArray(avoidance.failed) || avoidance.failed.length > 4 || !avoidance.failed.every(point)
        || !finite(avoidance.retryAt, 0, 2500) || typeof avoidance.moving !== 'boolean'
        || avoidance.waypoint !== undefined && !point(avoidance.waypoint)
        || avoidance.remaining !== undefined && !finite(avoidance.remaining, 0, 30)
        || avoidance.progressedAt !== undefined && !finite(avoidance.progressedAt, 0, w.time)
        || avoidance.moving && (!avoidance.origin || p.seatId || !p.goal || !p.path.length
          || p.intent !== 'avoid' && p.intent !== 'seat' || avoidance.progressedAt === undefined))) return null;
      ids.add(p.id);
      if (p.seatId && (p.state !== 'seated' || w.seats.find(seat => seat.id === p.seatId)!.occupantId !== p.id
        || distance(p, w.seats.find(seat => seat.id === p.seatId)!) > .01)) return null;
      if (p.state === 'seated' && !p.seatId) return null;
    }
    for (const seat of w.seats) {
      if (seat.occupantId && (!ids.has(seat.occupantId) || w.passengers.find(p => p.id === seat.occupantId)!.seatId !== seat.id)
        || seat.reservedBy && !ids.has(seat.reservedBy)) return null;
    }
    const unique = (values: string[]) => new Set(values).size === values.length;
    const itemId = (id:unknown): id is string => typeof id==='string'&&(/^i\d+$/.test(id)||!!itemKindOf(id))&&parseInt(id.slice(1),10)<(w.nextItemId??0);
    const training = (value:unknown): value is Training => {
      if(!value||typeof value!=='object')return false;
      const v=value as Training;
      if(v.talent!==undefined&&(!Object.hasOwn(TRAITS,v.talent)||v.level<3||!Object.hasOwn(v.traits??{},v.talent))||!integer(v.level,2,5)||!v.traits||typeof v.traits!=='object'||Array.isArray(v.traits))return false;
      const entries=Object.entries(v.traits);
      return entries.every(([key,n])=>Object.hasOwn(TRAITS,key)&&integer(n,1,4))
        &&entries.reduce((sum,[,n])=>sum+n,0)===v.level-1;
    };
    const profileId = (value:unknown): value is string => typeof value==='string'&&/^rider-[1-9]\d{0,8}$/.test(value);
    if (w.riderActivity !== undefined && (
      !w.riderActivity || typeof w.riderActivity !== 'object' || Array.isArray(w.riderActivity) ||
      Object.keys(w.riderActivity).length > 1000 ||
      Object.entries(w.riderActivity).some(([id, stats]) => !profileId(id) || !stats ||
        typeof stats !== 'object' || Array.isArray(stats) ||
        Object.entries(stats).some(([key, value]) => !['rides', 'specialties', 'duels', 'brawls'].includes(key) ||
          !integer(value, 0, key === 'rides' ? 1 : 1000))))) return null;
    const appearance = (value:Appearance) => value&&[value.skin,value.hair,value.top,value.bottom].every(color=>typeof color==='string'&&/^#[a-fA-F0-9]{6}$/.test(color))&&integer(value.style,0,3);
    if(w.nextItemId!==undefined&&!integer(w.nextItemId,0,10000)||w.crowdItemId!==undefined&&!itemId(w.crowdItemId))return null;
    if(w.items!==undefined&&(!Array.isArray(w.items)||w.items.length>12||w.items.some(i=>!i||!itemId(i.id)||!isItemId(i.kind)||itemKindOf(i.id)!==undefined&&itemKindOf(i.id)!==i.kind||
      !point(i)||!finite(i.startsAt,0,w.time)||!finite(i.expiresAt,w.time,2440)||i.expiresAt>i.startsAt+(i.kind==='crowd'?530:itemDefinition(i.kind)!.duration))||
      !unique(w.items.map(i=>i.id))))return null;
    // A crowd boost is a promise for the next station, tied to one pending item.
    const pendingCrowd = w.items?.filter(item => item.kind === 'crowd') ?? [];
    if (pendingCrowd.length > 1 || pendingCrowd[0]?.id !== w.crowdItemId
        || pendingCrowd.length > 0 && (w.phase === 'boarding' || w.phase === 'finished' || w.stationIndex >= terminal - 1)) return null;
    if(w.roster!==undefined&&(!Array.isArray(w.roster)||w.roster.length>30||w.roster.some(r=>!r||!profileId(r.id)||!training(r.training)||
      !appearance(r.appearance)||!['若人','働人','老人','客人','休人'].includes(r.kind)||!integer(r.age,10,90)||r.age%10!==0||
      r.kind==='若人'&&r.age>20||r.kind==='働人'&&r.age>60||r.kind==='老人'&&r.age<60)||!unique(w.roster.map(r=>r.id))))return null;
    if(w.returnedProfiles!==undefined&&(!Array.isArray(w.returnedProfiles)||w.returnedProfiles.length>30||
      !unique(w.returnedProfiles)||w.returnedProfiles.some(id=>!profileId(id)||!w.roster?.some(r=>r.id===id))))return null;
    if(w.rosterSchedule!==undefined&&(!Array.isArray(w.rosterSchedule)||w.rosterSchedule.length>10||
       !unique(w.rosterSchedule.map(entry=>entry?.profileId))||w.rosterSchedule.some(entry=>!entry||!w.roster?.some(rider=>rider.id===entry.profileId)||
        !integer(entry.boardStation,0,TERMINAL-1)||!integer(entry.exitStation,entry.boardStation+1,TERMINAL)||
        !['scheduled','boarded','missed'].includes(entry.status)||(entry.status==='boarded')!==!!w.returnedProfiles?.includes(entry.profileId))))return null;
    if(w.recoveredItems!==undefined&&(!Array.isArray(w.recoveredItems)||w.recoveredItems.length>1000||
      w.recoveredItems.some(item=>!item||!itemId(item.id)||itemKindOf(item.id)!==item.kind&&!(item.kind==='bottle'&&itemKindOf(item.id)==='can')||
        !['bottle','luggage'].includes(item.kind)||w.items?.some(active=>active.id===item.id))||
      !unique(w.recoveredItems.map(item=>item.id)))) return null;
    for(const p of w.passengers) {
      if(p.awakened!==undefined&&(typeof p.awakened!=='boolean'||!p.training||w.phase==='finished')||p.training!==undefined&&(!training(p.training)||!profileId(p.profileId))||
        p.profileId!==undefined&&!profileId(p.profileId)||
        p.itemResponse!==undefined&&(!p.itemResponse||!itemId(p.itemResponse.id)||!finite(p.itemResponse.until,0,2440))||
        p.cue?.itemId!==undefined&&!itemId(p.cue.itemId))return null;
    }
    const validActivity = (value: ValueActivity | undefined): boolean => !!value &&
      [value.origin, value.direct, value.spread].every(n=>integer(n,0,VALUE_ACTIVITY_CAP)) &&
      value.origin+value.direct+value.spread<=VALUE_ACTIVITY_CAP;
    for(const rider of w.passengers) {
      if(rider.valueActivity!==undefined&&!validActivity(rider.valueActivity))return null;
      const h=rider.priorityAttention;
      if(h!==undefined&&(!h||!w.seats.some(seat=>seat.id===h.seatId&&seat.priority)||
        !finite(h.observedAt,0,w.time)||typeof h.remarked!=='boolean'||h.cohort!==undefined&&!/^(young|adult):(need|normal):seated-(need|no-need)$/.test(h.cohort)||h.left!==undefined&&typeof h.left!=='boolean'||
        !(h.sourceId===''||/^e\d+$/.test(h.sourceId)&&Number(h.sourceId.slice(1))<w.nextIncidentId)))return null;
    }
    const departures=w.departureRewards;
    if(departures!==undefined) {
      if(!Array.isArray(departures)||departures.length>250||departures.length>w.metrics?.alighted||
         !unique(departures.map(d=>d?.passengerId)))return null;
      let lastTime=0;
      let lastStation=0;
      for(const d of departures){
        if(!d||!/^p(?:0|[1-9]\d{0,3})$/.test(d.passengerId)||Number(d.passengerId.slice(1))>=w.nextId||
          ids.has(d.passengerId)||d.profileId!==undefined&&!profileId(d.profileId)||
          !integer(d.station,lastStation,w.stationIndex)||!finite(d.time,lastTime,w.time)||!point(d)||d.z> -2.1||
          !validActivity(d)||d.base!==4||!integer(d.training,0,95)||d.activity!==d.origin+d.direct+d.spread||
          d.total!==d.activity+d.base+d.training||d.reward!==Math.max(1,Math.floor(d.total/8)))return null;
        lastTime=d.time;lastStation=d.station;
      }
    }
    if(w.priorityObservations!==undefined&&(!w.priorityObservations||typeof w.priorityObservations!=='object'||
       Array.isArray(w.priorityObservations)||Object.entries(w.priorityObservations).some(([key,row])=>
          !/^(young|adult):(need|normal):seated-(need|no-need)$/.test(key)||!row||
          !integer(row.exposures,1,10000)||!integer(row.looks,0,row.exposures)||!integer(row.remarks,0,row.looks))))return null;
    if(!unique(w.passengers.filter(p=>p.profileId).map(p=>p.profileId!)))return null;
    if (!unique(w.fields.map(field => field.id)) || !unique(w.incidents.map(event => event.id))) return null;
    for (const field of w.fields) if (field.itemId!==undefined&&!itemId(field.itemId)||!point(field) || !/^f\d+$/.test(field.id) || Number(field.id.slice(1)) >= w.nextFieldId || !['guide', 'draft'].includes(field.tool)
      || !finite(field.radius, 1, 4) || !finite(field.strength, .1, 2) || !finite(field.startsAt, 0, w.time) || !finite(field.expiresAt, w.time, w.time + (field.itemId?40:25))) return null;
    if(w.highlights!==undefined&&(!Array.isArray(w.highlights)||w.highlights.length>6))return null;
    for (const event of [...w.incidents,...w.highlights??[]]) if (!event || !/^e\d+$/.test(event.id) || Number(event.id.slice(1)) >= w.nextIncidentId || !text(event.type, 40) || !text(event.title, 80)
      || !text(event.detail, 240) || !finite(event.time, 0, w.time) || !finite(event.until, 0, 2500) || !point(event.point)
      || !Array.isArray(event.participants) || event.participants.length > 180 || !event.participants.every(id => /^p\d+$/.test(id))
      || !Array.isArray(event.sourceRefs) || event.sourceRefs.length > 8 || !event.sourceRefs.every(ref => /^T\d{3}$/.test(ref))
      || !['active', 'resolved'].includes(event.status) || !(event.parentId === null || /^e\d+$/.test(event.parentId))) return null;
    for(const p of w.passengers){if(p.causalFieldId!==undefined&&!/^f\d+$/.test(p.causalFieldId)&&!itemId(p.causalFieldId)||p.guideOrigin!==undefined&&!point(p.guideOrigin))return null;if(p.cue!==undefined&&(!p.cue||!['look','surprise','complain','reply','calm','decline','shrug','bag','wake','withdraw','square-off','parry','retreat','stumble','pick-up'].includes(p.cue.kind)||!point(p.cue.target)||!finite(p.cue.until,0,2500)||p.cue.promptedAt!==undefined&&!finite(p.cue.promptedAt,0,w.time)))return null;}
    for (const event of [...w.incidents,...w.highlights??[]]) {
      if(event.special!==undefined){const st=event.special;
      if(st?.kind==='duel'||st?.kind==='brawl'){
        const contestants=st.contestants;
        if(!Array.isArray(contestants)||!unique(contestants)||!contestants.every(id=>event.participants.includes(id))||
          (st.kind==='duel'?contestants.length!==2:contestants.length<3||contestants.length>6)||
          st.result!==undefined&&!['dispersed','mediated','retreated'].includes(st.result))return null;
      }else if(st?.contestants!==undefined||st?.result!==undefined)return null;
      if(st?.carrierId!==undefined&&(!/^e\d+$/.test(st.carrierId)||Number(st.carrierId.slice(1))>=Number(event.id.slice(1))))return null;if(st?.actions!==undefined&&(!st.actions||typeof st.actions!=='object'||Array.isArray(st.actions)||Object.keys(st.actions).length>32||!Object.entries(st.actions).every(([id,action])=>event.participants.includes(id)&&['move','bag','done'].includes(action)&&(action!=='move'||!!st.origin?.[id]))))return null;if(st?.links!==undefined&&(!Array.isArray(st.links)||st.links.length!==2||new Set(st.links).size!==2||!st.links.every(id=>/^e\d+$/.test(id)&&Number(id.slice(1))<Number(event.id.slice(1)))))return null;if(!st||!Object.hasOwn(SPECIAL_EVENTS,st.kind)||!['omen','developing','peak','settling'].includes(st.stage)||!finite(st.nextAt,event.time,2500)||!finite(st.expiresAt,event.time,2500)||!integer(st.steps,0,100)||!integer(st.evidence,0,180)||!st.roles||typeof st.roles!=='object'||Array.isArray(st.roles)||Object.keys(st.roles).length>180||!Object.entries(st.roles).every(([id,role])=>/^p\d+$/.test(id)&&typeof role==='string'&&['initiator','mediator','responder','observer'].includes(role))||!st.origin||typeof st.origin!=='object'||Array.isArray(st.origin)||Object.keys(st.origin).length>180||!Object.entries(st.origin).every(([id,pos])=>/^p\d+$/.test(id)&&point(pos)))return null;}
      if(event.valueCredit!==undefined&&(!event.valueCredit||typeof event.valueCredit!=='object'||
        Array.isArray(event.valueCredit)||Object.entries(event.valueCredit).length>180||
        Object.entries(event.valueCredit).some(([id,entry])=>!/^p\d+$/.test(id)||!entry||
          !['origin','direct','spread'].includes(entry.role)||!integer(entry.paid,0,60))))return null;
      if (event.creditedRiders !== undefined && (!Array.isArray(event.creditedRiders) ||
          event.creditedRiders.length > 180 || !unique(event.creditedRiders) ||
          !event.creditedRiders.every(profileId))) return null;
      if(event.observedAt!==undefined&&!finite(event.observedAt,event.time,Math.min(w.time,event.until)))return null;
      if(event.lineage!==undefined&&(!Array.isArray(event.lineage)||event.lineage.length>8||!event.lineage.every(e=>!!e&&/^e\d+$/.test(e.id)&&text(e.title,80)&&text(e.type,40)&&finite(e.time,0,event.time)&&Array.isArray(e.sourceRefs)&&e.sourceRefs.length<=8&&e.sourceRefs.every(ref=>/^T\d{3}$/.test(ref)))))return null;
      if(event.exposures!==undefined&&(typeof event.exposures!=='object'||event.exposures===null||Array.isArray(event.exposures)||Object.keys(event.exposures).length>180||!Object.entries(event.exposures).every(([id,pos])=>/^p\d+$/.test(id)&&point(pos))))return null;
      if(event.affectedIds !== undefined && (!Array.isArray(event.affectedIds)||event.affectedIds.length>180||!event.affectedIds.every(id=>/^p\d+$/.test(id))||new Set(event.affectedIds).size!==event.affectedIds.length))return null;
      if(event.cause!==undefined&&!text(event.cause,120)||event.interventionId!==undefined&&!text(event.interventionId,100))return null;
      for(const key of ['peakLevel','radius','earned','repeatIndex','countedLevel','observedAt'] as const)if(event[key]!==undefined&&!finite(event[key],0,key==='peakLevel'||key==='countedLevel'?5:10000000))return null;
    }
    if (!w.metrics || !Object.values(w.metrics).every(value => finite(value, 0, 10_000_000))
      || !['stress', 'crowding', 'noise', 'flow', 'incidents', 'affected', 'blockedSeconds', 'boarded', 'alighted', 'missed'].every(key => key in w.metrics)
      || w.metrics.stress > 100 || w.metrics.noise > 100 || w.metrics.flow > 100 || w.metrics.incidents !== w.nextIncidentId) return null;
    if (w.phase === 'finished') {
      if (w.time < duration || w.time < duration + 300 && (w.stationIndex !== terminal || w.time < duration + w.delay)) return null;
      if (!w.outcome || !text(w.outcome.label, 80) || !text(w.outcome.summary, 200)
        || ![w.outcome.totalIncidents, w.outcome.distinctTypes, w.outcome.affected, w.outcome.delay, w.outcome.blockedSeconds].every(value => finite(value, 0, 10_000_000))
        || w.outcome.totalIncidents !== w.metrics.incidents || w.outcome.distinctTypes !== w.incidentTypes.length
        || w.outcome.affected !== w.metrics.affected || w.outcome.delay !== w.delay || w.outcome.blockedSeconds !== w.metrics.blockedSeconds) return null;
    } else if (w.outcome !== null || w.stationIndex === terminal && w.phase !== 'boarding' || w.time < times[w.stationIndex]) return null;
    if(w.scoreHistoryStartsAt!==undefined&&!finite(w.scoreHistoryStartsAt,0,w.time))return null;
    if(w.metrics.troubleCount===undefined){
      const retained=w.incidents.filter(e=>TROUBLE_TYPES.has(e.type)||e.special&&e.special.stage!=='omen');
      if(retained.length){
        w.metrics.troubleCount=retained.length;
        w.metrics.specialCount=retained.filter(e=>e.special).length;
        w.scoreHistoryStartsAt=retained[0].time;
        for(const e of retained){
          e.earned=0;e.countedLevel=undefined;
          e.repeatIndex=w.metrics[`repeat_${e.type}`]??0;
          w.metrics[`repeat_${e.type}`]=e.repeatIndex+1;
        }
        refreshScores(w,retained);
      }
    }
    return w;
  } catch { return null; }
}

/** Validate historical saves before migrating their route and car coordinates. */
export function restoreWorld(raw: string): World | null {
  for (const oldRoute of [false, true]) for (const wide of [false, true]) {
    const world = decodeWorld(raw, wide, oldRoute);
    if (!world) continue;
    if (!wide && !oldRoute) return world;
    if (wide) {
      const scale = (point: Vec | null) => { if (point) point.z *= .6; };
      for (const p of world.passengers) {
        scale(p); scale(p.goal); scale(p.avoidPoint); p.path.forEach(scale);
        if (p.goalProgress) scale(p.goalProgress.waypoint);
        if (p.seatAvoidance) { scale(p.seatAvoidance.point); scale(p.seatAvoidance.waypoint ?? null); p.seatAvoidance.failed.forEach(scale); }
        if (p.seatId) p.facing = p.z < 0 ? 0 : Math.PI;
      }
      world.seats.forEach(scale); world.fields.forEach(scale);
      world.incidents.forEach(event => scale(event.point));
    }
    if (oldRoute) {
      world.routeRevision = 2;
      // Chiyoda was an extra stop: preserve progress and move its destinations
      // to the next express stop, without deleting riders or a pending queue.
      world.stationIndex = Math.max(0, world.stationIndex - 1);
      if (world.stationIndex === 0 && world.phase === 'arriving' && world.time < PREVIOUS_STOP_TIMES[1] + world.delay - 36) world.phase = 'running';
      for (const p of world.passengers) {
        p.destination = Math.max(1, p.destination - 1);
        p.boardedAt = Math.max(0, p.boardedAt - 1);
        if (p.intent === 'exit' && p.destination > world.stationIndex && (world.phase === 'boarding' || world.phase === 'running')) {
          // A rider headed out at removed Chiyoda now travels to Kongo.
          // Replace the outward path before the first movement/removal pass,
          // including riders already across the interior door threshold.
          plan(world, p, { x: p.x, z: -.6 }, 'stand');
        }
        p.helpedPassengerIds = [...new Set(world.incidents.filter(event => event.type === 'offer' && event.participants[0] === p.id)
          .flatMap(event => event.participants.slice(1)))];
        p.seatSeekingAfter = 0;
      }
    }
    return decodeWorld(JSON.stringify(world));
  }
  return null;
}
