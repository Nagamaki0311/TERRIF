import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWorld, tick, intervene, serializeWorld, restoreWorld, STATIONS, DOORS, CAR_LENGTH, CAR_WIDTH, AISLE_HALF_WIDTH, SEAT_ROW_Z, BODY_RADIUS } from '../src/sim.ts';
import type { World, Passenger } from '../src/sim.ts';

function advance(w: World, seconds: number): void { for (let i = 0; i < Math.round(seconds * 10); i++) tick(w, .1); }
function legal(w: World): void {
  assert.equal(new Set(w.passengers.map(p => p.id)).size, w.passengers.length);
  const occupants = new Set<string>();
  for (const seat of w.seats) {
    if (!seat.occupantId) continue;
    assert.ok(!occupants.has(seat.occupantId)); occupants.add(seat.occupantId);
    const p = w.passengers.find(p => p.id === seat.occupantId)!;
    assert.ok(p); assert.equal(p.seatId, seat.id); assert.equal(p.state, 'seated');
    assert.equal(p.x, seat.x); assert.equal(p.z, seat.z);
    assert.equal(Math.abs(seat.z), SEAT_ROW_Z);
    assert.equal(p.facing, seat.z < 0 ? 0 : Math.PI, 'seated riders face the aisle');
  }
  for (const p of w.passengers) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z));
    assert.ok(Math.abs(p.x) <= CAR_LENGTH / 2 && p.z >= -3.85 && p.z <= CAR_WIDTH / 2);
    assert.ok(p.stress >= 0 && p.stress <= 100 && p.fatigue >= 0 && p.fatigue <= 100);
    assert.ok(p.path.every(point => Math.abs(point.x) <= 12 && point.z >= -3.85 && point.z <= 3));
  }
}
function isolated(): { w: World; p: Passenger } {
  const w = createWorld('isolated');
  const p = w.passengers.find(p => !p.seatId)!;
  for (const seat of w.seats) { seat.occupantId = null; seat.reservedBy = null; seat.reservedUntil = 0; }
  Object.assign(p, { x: 0, z: 0, goal: null, path: [], seatId: null, targetSeatId: null, state: 'standing',
    activity: 'idle', intent: 'stand', stress: 10, fatigue: 15, destination: 6, nextDecision: 0, friendGroup: null });
  w.passengers = [p]; w.boardingRemaining = 0;
  return { w, p };
}

test('seeded passengers and physical seats are reproducible with valid age ranges', () => {
  for (const seed of ['morning', 'rain', 'train']) {
    const w = createWorld(seed);
    assert.deepEqual(w, createWorld(seed));
    assert.ok(w.passengers.length >= 42 && w.passengers.length <= 54);
    assert.equal(w.duration, 1140); assert.equal(STATIONS.length, 7); assert.equal(DOORS.length, 4);
    assert.equal(STATIONS[0], '椿ヶ瀬'); assert.equal(STATIONS[6], '天ノ川都心');
    for (const p of w.passengers) {
      const bounds = p.kind === '若人' ? [10, 20] : p.kind === '働人' ? [10, 60] : p.kind === '老人' ? [60, 90] : [10, 90];
      assert.ok(p.age >= bounds[0] && p.age <= bounds[1]);
    }
    legal(w);
  }
  assert.notDeepEqual(createWorld('morning').passengers, createWorld('rain').passengers);
});

test('unattended passengers walk, choose seats and change activities without player input', () => {
  const w = createWorld('observing');
  const before = new Map(w.passengers.map(p => [p.id, { x: p.x, z: p.z, activity: p.activity }]));
  advance(w, 90);
  assert.ok(w.passengers.some(p => p.walked > 1));
  assert.ok(w.passengers.some(p => before.has(p.id) && Math.hypot(p.x - before.get(p.id)!.x, p.z - before.get(p.id)!.z) > .5));
  assert.ok(w.passengers.some(p => before.has(p.id) && p.activity !== before.get(p.id)!.activity));
  assert.ok(w.metrics.boarded > 0); assert.ok(w.metrics.incidents > 0);
  assert.ok(w.incidents.every(event => event.sourceRefs.length > 0));
  legal(w);
});

test('fixed substeps reproduce time independently of rendering and pause prevents queued interventions', () => {
  const a = createWorld('fixed'), b = createWorld('fixed');
  for (let i = 0; i < 100; i++) { tick(a, .1); tick(b, .05); tick(b, .05); }
  assert.equal(serializeWorld(a), serializeWorld(b));
  a.paused = true;
  const saved = serializeWorld(a);
  tick(a, .1); tick(a, 300);
  assert.equal(intervene(a, 'draft', { x: 0, z: 0 }).applied, false);
  assert.equal(serializeWorld(a), saved);
  a.paused = false;
  const before = a.time; tick(a, 300); assert.equal(a.time, before, 'background time cannot run a catch-up loop');
});

test('interventions change perceived conditions and later choices without teleporting passengers', () => {
  const { w, p } = isolated();
  p.sociability = .8;
  const before = { x: p.x, z: p.z, stress: p.stress };
  assert.equal(intervene(w, 'spark', p, p.id).applied, true);
  assert.equal(p.activity, 'chat'); assert.equal(p.stress, before.stress);
  assert.deepEqual({ x: p.x, z: p.z }, { x: before.x, z: before.z });
  assert.equal(intervene(w, 'draft', p).applied, false, 'shared cooldown prevents piled-up actions');
  advance(w, 3.1);
  assert.equal(intervene(w, 'draft', p).applied, true);
  const atWind = { x: p.x, z: p.z };
  assert.equal(p.x, atWind.x); assert.equal(p.z, atWind.z);
  advance(w, 8);
  assert.ok(Math.hypot(p.x - atWind.x, p.z - atWind.z) > .3);
  assert.ok(w.incidents.some(event => event.type === 'draft'));
  assert.ok(p.avoidUntil > w.time);
  legal(w);
  const baseline = isolated(); advance(baseline.w, 11.1);
  assert.notDeepEqual({ x: p.x, z: p.z, activity: p.activity }, { x: baseline.p.x, z: baseline.p.z, activity: baseline.p.activity });
});

test('repeated attention develops habituation while invalid targets and coordinates are refused', () => {
  const { w, p } = isolated(); p.sociability = .8; p.nextDecision = 100;
  for (let i = 0; i < 4; i++) {
    assert.equal(intervene(w, 'spark', p, p.id).applied, true);
    if (i < 3) advance(w, 3.1);
  }
  assert.ok(p.sparkExposure > 2); assert.equal(p.reaction, '今はちょっと');
  advance(w, 3.1);
  const saved = serializeWorld(w);
  assert.equal(intervene(w, 'draft', { x: NaN, z: 0 }).applied, false);
  assert.equal(intervene(w, 'guide', { x: 100, z: 0 }).applied, false);
  assert.equal(intervene(w, 'spark', p, 'missing').applied, false);
  assert.equal(serializeWorld(w), saved);
});

test('blocked passengers replan with no wind or argument present instead of dereferencing a missing cause', () => {
  const { w, p } = isolated();
  p.blockedFor = 4; p.nextDecision = 0;
  assert.doesNotThrow(() => tick(w, .1));
  assert.equal(p.intent, 'stand'); assert.equal(p.avoidPoint, null);
  assert.equal(p.avoidUntil, 0); assert.equal(p.blockedFor, 0);
  assert.equal(p.reaction, 'ここは通れない');
  advance(w, 10); legal(w);
});

function seatedAvoidance(): ReturnType<typeof isolated> & { origin: World['seats'][number] } {
  const { w, p } = isolated();
  const origin = w.seats.find(seat => Math.abs(seat.x) < .1 && seat.z > 0)!;
  Object.assign(p, { x: origin.x, z: origin.z, seatId: origin.id, state: 'seated', intent: 'seat',
    facing: Math.PI, patience: .9, fatigue: 70, personalSpace: .8, nextDecision: 0, activityUntil: 500 });
  origin.occupantId = p.id;
  return { w, p, origin };
}
function addNearbyCombat(w: World, p: Passenger): void {
  const contestants = [w.nextId++, w.nextId++, w.nextId++].map(id => `p${id}`);
  w.metrics.incidents++;
  w.incidents.push({ id: `e${w.nextIncidentId++}`, type: 'special:brawl', title: '乱闘', detail: '車内の騒ぎ',
    time: w.time, until: w.time + 18, point: { x: p.x, z: 0 }, participants: [...contestants, p.id], sourceRefs: ['T093'],
    status: 'active', parentId: null, special: { kind: 'brawl', stage: 'peak', roles: {}, nextAt: w.time + 18,
      expiresAt: w.time + 18, steps: 3, origin: {}, evidence: 0, contestants } });
}

test('seated riders tolerate peripheral wind but standers still avoid it', () => {
  const seated = seatedAvoidance();
  const standing = isolated();
  const wind = { x: seated.p.x + 2.25, z: seated.p.z };
  assert.equal(intervene(seated.w, 'draft', wind).applied, true);
  assert.equal(intervene(standing.w, 'draft', { x: 2.25, z: 0 }).applied, true);
  advance(seated.w, 24);
  advance(standing.w, 2);
  assert.equal(seated.p.seatId, seated.origin.id);
  assert.equal(seated.w.incidents.some(event => event.type === 'draft'), false);
  assert.ok(standing.w.incidents.some(event => event.type === 'draft'));
  assert.ok(standing.p.goal || standing.p.walked > 0);
});

test('severe avoidance waits for an open aisle, preserves the saved plan, and settles away from the origin', () => {
  const { w, p, origin } = seatedAvoidance();
  const blocker = structuredClone(p);
  Object.assign(blocker, { id: `p${w.nextId++}`, x: p.x, z: .95, seatId: null, state: 'standing', intent: 'stand', nextDecision: 100 });
  w.passengers.push(blocker);
  addNearbyCombat(w, p);
  advance(w, 3);
  assert.equal(p.seatId, origin.id);
  assert.equal(origin.occupantId, p.id);
  blocker.x = -7; blocker.z = 0;
  advance(w, 4);
  assert.equal(origin.occupantId, null);
  assert.ok(p.seatAvoidance?.origin === origin.id);
  const resumed = restoreWorld(serializeWorld(w));
  assert.ok(resumed, 'active avoidance and its seat claim round-trip');
  advance(w, 8);
  advance(resumed, 8);
  assert.equal(serializeWorld(resumed), serializeWorld(w));
  assert.ok(Math.hypot(p.x - origin.x, p.z) > 2.4);
  assert.notEqual(p.seatId, origin.id);
  assert.equal(w.incidents.filter(event => event.type === 'avoid').length, 1);
  legal(w);
});

test('a fully blocked aisle prevents giving up a seat for an unreachable destination', () => {
  const { w, p, origin } = seatedAvoidance();
  for (const x of [-1.15, 1.15]) {
    for (const z of [-.85, -.31, .24, .79]) {
      const barrier = structuredClone(p);
      Object.assign(barrier, { id: `p${w.nextId++}`, x, z, seatId: null, state: 'standing', intent: 'stand',
        activity: 'sleep', nextDecision: 100 });
      w.passengers.push(barrier);
    }
  }
  // Leave the seat's own approach open, but fill the aisle in both directions.
  addNearbyCombat(w, p);
  advance(w, 10);
  assert.ok(p.seatAvoidance?.retryAt && p.seatAvoidance.retryAt > 3, 'the nearby fight prompted route planning');
  assert.equal(origin.occupantId, p.id);
  assert.equal(w.seats.filter(seat => seat.reservedBy === p.id).length, 0);
});

test('abandoned avoidance claims are released both during a stall and when an exit takes over', () => {
  const { w, p } = seatedAvoidance();
  addNearbyCombat(w, p);
  advance(w, .1);
  const previous = w.seats.find(seat => seat.id === p.targetSeatId)!;
  assert.equal(previous.reservedBy, p.id);
  assert.ok(p.goal);
  // The progress watchdog also catches lateral movement without advancement,
  // for which the normal blockedFor counter can stay near zero.
  w.step = 34; w.time = 3.4; p.nextDecision = w.time;
  advance(w, .1);
  assert.equal(previous.reservedBy, null);
  assert.ok(p.seatAvoidance?.failed.some(goal => goal.x === previous.x && goal.z === previous.z));
  const replacement = w.seats.find(seat => seat.id === p.targetSeatId)!;
  assert.equal(replacement.reservedBy, p.id);
  w.stationIndex = 1; w.phase = 'boarding'; w.stopStartedAt = w.time; p.destination = 1; p.nextDecision = w.time;
  advance(w, .1);
  assert.equal(p.intent, 'exit');
  assert.equal(replacement.reservedBy, null);
  legal(w);
});

test('legacy unreserved seat intents resolve to one physical occupant', () => {
  const { w, p } = isolated();
  const seat = w.seats.find(seat => Math.abs(seat.x) < .1 && seat.z > 0)!;
  assert.ok(seat);
  const other = structuredClone(p); other.id = `p${w.nextId++}`; other.x = 2; other.z = .55;
  for (const actor of [p, other]) {
    actor.intent = 'seat'; actor.state = 'walking'; actor.targetSeatId = seat.id;
    actor.goal = { x: seat.x, z: seat.z }; actor.nextDecision = 100; actor.goalUntil = 100;
  }
  p.x = seat.x; p.z = 1.5; p.path = [{ x: seat.x, z: seat.z }];
  other.path = [{ x: seat.x, z: .55 }, { x: seat.x, z: seat.z }];
  w.passengers.push(other);
  assert.equal(seat.reservedBy, null);
  advance(w, 12);
  assert.equal(seat.occupantId, p.id);
  assert.equal(w.passengers.filter(actor => actor.seatId === seat.id).length, 1);
  assert.ok(w.incidents.some(event => event.type === 'seat-taken'));
  assert.equal(seat.reservedBy, null);
  legal(w);
});

test('normal seat choices lease distinct seats immediately and release promptly when rerouted', () => {
  const { w, p } = isolated();
  Object.assign(p, { x: -3, z: .35, fatigue: 85, luggage: false, bagMode: 'none', nextDecision: 0 });
  const other = structuredClone(p);
  Object.assign(other, { id: `p${w.nextId++}`, x: -3, z: -.35 });
  w.passengers.push(other);
  advance(w, .1);
  const first = w.seats.find(seat => seat.id === p.targetSeatId)!;
  const second = w.seats.find(seat => seat.id === other.targetSeatId)!;
  assert.ok(first && second && first !== second);
  assert.equal(first.reservedBy, p.id);
  assert.equal(second.reservedBy, other.id);
  assert.ok(restoreWorld(serializeWorld(w)));
  p.destination = 1; p.nextDecision = w.time;
  w.phase = 'boarding'; w.stationIndex = 1; w.stopStartedAt = w.time;
  advance(w, .1);
  assert.equal(p.intent, 'exit');
  assert.equal(first.reservedBy, null);
});

test('door bays on both sides accept physical movement, clearing the platform side for boarding', () => {
  for (const side of [-1, 1]) {
    const { w, p } = isolated();
    w.phase = 'running';
    Object.assign(p, { x: 3, z: side * .2, sociability: .95, fatigue: 4, nextDecision: 100 });
    assert.equal(intervene(w, 'guide', { x: 2.66, z: side * 1.55 }).applied, true);
    assert.ok(p.goal && Math.abs(p.goal.z) > AISLE_HALF_WIDTH);
    advance(w, 5);
    assert.ok(Math.abs(p.z) > AISLE_HALF_WIDTH);
    assert.ok(Math.abs(p.x - 3) < .9);
    w.phase = 'boarding'; w.stopStartedAt = w.time; p.nextDecision = w.time;
    advance(w, 5);
    if (side < 0) assert.ok(p.z >= -AISLE_HALF_WIDTH);
    else assert.ok(p.z > AISLE_HALF_WIDTH);
    legal(w);
  }
});

test('oncoming aisle walkers pass in opposite lanes without overlap', () => {
  const { w, p } = isolated();
  const other = structuredClone(p);
  w.passengers.push(other);
  Object.assign(p, { x: -1.5, z: 0, goal: { x: 2, z: 0 }, nextDecision: 100, luggage: false, bagMode: 'none' });
  Object.assign(other, { id: `p${w.nextId++}`, x: 1.5, z: 0, goal: { x: -2, z: 0 }, nextDecision: 100, luggage: false, bagMode: 'none' });
  for (const rider of [p, other]) { rider.path = [rider.goal!]; rider.goalUntil = 24; }
  for (let i = 0; i < 80; i++) {
    tick(w, .1);
    assert.ok(Math.hypot(p.x - other.x, p.z - other.z) >= BODY_RADIUS * 2 - 1e-6);
  }
  assert.ok(p.x > 1.8 && other.x < -1.8);
});

test('short seat claims expire and do not become permanent route-wide reservations', () => {
  const { w, p } = isolated(); p.nextDecision = 100;
  const seat = w.seats[0]; seat.reservedBy = p.id; seat.reservedUntil = .2;
  advance(w, .3);
  assert.equal(seat.reservedBy, null); assert.equal(seat.reservedUntil, 0);
});

test('origin gives seat seekers ninety seconds and intermediate stops never exceed twenty-five seconds', () => {
  for (const seed of ['runtime-journey-1', 'seating-1', 'seating-2']) {
    const w = createWorld(seed);
    advance(w, 89.9); assert.equal(w.phase, 'boarding');
    advance(w, .1); assert.equal(w.phase, 'running'); assert.equal(w.time, 90);
    const seated = w.passengers.filter(p => p.seatId).length;
    const demand = seated + w.passengers.filter(p => !p.seatId && p.fatigue > 28 && p.destination > 1).length;
    assert.ok(seated >= .85 * Math.min(w.seats.length, demand), `${seed}: ${seated} seated for ${demand} seat seekers`);
    legal(w);
  }
  const { w } = isolated();
  Object.assign(w, { stationIndex: 1, time: 510, step: 5100, phase: 'boarding', stopStartedAt: 510,
    boardingRemaining: 3, nextBoardingAt: 610 });
  w.passengers = [];
  advance(w, 18); assert.equal(w.phase, 'boarding', 'unfinished boarding uses the allowed extension');
  advance(w, 6.9); assert.equal(w.phase, 'boarding');
  advance(w, .1); assert.equal(w.phase, 'running');
  assert.equal(w.time - w.stopStartedAt, 25); assert.equal(w.delay, 7);
  assert.equal(w.boardingRemaining, 0); assert.equal(w.metrics.missed, 3);
  const middle = createWorld('middle-seat-seekers');
  Object.assign(middle, { stationIndex: 1, time: 510, step: 5100, phase: 'boarding', stopStartedAt: 510, boardingRemaining: 0 });
  middle.seats.forEach(seat => { seat.occupantId = null; seat.reservedBy = null; seat.reservedUntil = 0; });
  middle.passengers = middle.passengers.slice(0, 6);
  middle.passengers.forEach((p, index) => Object.assign(p, { x: -10 + index * 4, z: 0, seatId: null, targetSeatId: null,
    state: 'standing', intent: 'stand', activity: 'idle', nextDecision: 210, activityUntil: 240,
    fatigue: 60, destination: 6, luggage: false, bagMode: 'none', friendGroup: null, goal: null, path: [] }));
  advance(middle, 17.9);
  assert.equal(middle.phase, 'boarding');
  assert.ok(middle.passengers.filter(p => p.seatId).length >= 5, 'most nearby seat seekers sit before an intermediate departure');
  advance(middle, .1); assert.equal(middle.phase, 'running'); legal(middle);
});

test('a seat taken while walking is replaced quickly with a nearby visible seat', () => {
  const { w, p } = isolated(); p.fatigue = 50;
  const seat = w.seats.find(seat => Math.abs(seat.x) < .1 && seat.z < 0)!;
  const other = structuredClone(p); other.id = `p${w.nextId++}`;
  Object.assign(other, { x: seat.x, z: seat.z, state: 'seated', seatId: seat.id, intent: 'seat', goal: null, path: [], facing: 0 });
  seat.occupantId = other.id; w.passengers.push(other);
  Object.assign(p, { state: 'walking', intent: 'seat', targetSeatId: seat.id,
    goal: { x: seat.x, z: seat.z }, path: [{ x: seat.x, z: seat.z }], nextDecision: 100 });
  tick(w, .1); assert.equal(p.targetSeatId, null);
  advance(w, .3);
  assert.ok(p.targetSeatId && p.targetSeatId !== seat.id);
  const alternative = w.seats.find(seat => seat.id === p.targetSeatId)!;
  assert.ok(Math.hypot(alternative.x - p.x, alternative.z - p.z) < 3);
  assert.ok(w.incidents.some(event => event.sourceRefs.includes('T030')));
});

test('the narrowed corridor fits three ordinary bodies but does not allow a fourth to occupy the same cross-section', () => {
  assert.equal(CAR_WIDTH, 3.6);
  assert.equal(Math.floor(AISLE_HALF_WIDTH * 2 / (BODY_RADIUS * 2)) + 1, 3);
  const { w, p } = isolated();
  Object.assign(p, { x: 0, z: 0, luggage: false, bagMode: 'none', nextDecision: 100 });
  const top = structuredClone(p); top.id = `p${w.nextId++}`; top.z = BODY_RADIUS * 2;
  const bottom = structuredClone(p); bottom.id = `p${w.nextId++}`; bottom.z = -BODY_RADIUS * 2;
  const fourth = structuredClone(p); fourth.id = `p${w.nextId++}`;
  Object.assign(fourth, { x: 1.5, goal: { x: 0, z: .23 }, path: [{ x: 0, z: .23 }], state: 'walking', goalUntil: 100 });
  w.passengers.push(top, bottom, fourth);
  advance(w, 5);
  assert.ok(Math.abs(fourth.x) > .25, 'the occupied three-person cross-section blocks a fourth body');
  for (const actor of w.passengers) assert.ok(Math.abs(actor.z) <= AISLE_HALF_WIDTH + .02);
});

test('wide-car v1 saves are validated before coordinate migration and retain their journey state', () => {
  const current = createWorld('legacy-width'); advance(current, 12);
  intervene(current, 'draft', { x: 0, z: .5 });
  const old = JSON.parse(serializeWorld(current)) as World;
  const expand = (point: { z: number } | null) => { if (point) point.z /= .6; };
  for (const p of old.passengers) { expand(p); expand(p.goal); expand(p.avoidPoint); p.path.forEach(expand); }
  old.seats.forEach(expand); old.fields.forEach(expand); old.incidents.forEach(event => expand(event.point));
  // The historical seat rows are exactly +/-2.4, without division-rounding noise.
  old.seats.forEach(seat => { seat.z = Math.sign(seat.z) * 2.4; });
  for (const p of old.passengers) if (p.seatId) p.z = old.seats.find(seat => seat.id === p.seatId)!.z;
  const restored = restoreWorld(JSON.stringify(old));
  assert.ok(restored); assert.equal(restored.time, current.time); assert.deepEqual(restored.rng, current.rng);
  assert.equal(restored.metrics.incidents, current.metrics.incidents);
  assert.deepEqual(restored.passengers.map(p => [p.id, p.intent, p.seatId, p.destination]), current.passengers.map(p => [p.id, p.intent, p.seatId, p.destination]));
  assert.ok(restored.passengers.every(p => Math.abs(p.z) <= CAR_WIDTH / 2));
  assert.ok(restoreWorld(serializeWorld(restored))); legal(restored);
  const malformed = structuredClone(old); malformed.seats[0].z = -3;
  assert.equal(restoreWorld(JSON.stringify(malformed)), null);
  const badCounter = structuredClone(old); badCounter.nextIncidentId = 0;
  assert.equal(restoreWorld(JSON.stringify(badCounter)), null);
});

test('guidance leaves a committed seat goal intact and normal competition still detects a taken seat', () => {
  const { w, p } = isolated();
  const seat = w.seats.find(seat => Math.abs(seat.x) < .1)!;
  Object.assign(p, { state: 'walking', intent: 'seat', targetSeatId: seat.id, goal: { x: seat.x, z: seat.z },
    path: [{ x: seat.x, z: seat.z }], nextDecision: 100, goalUntil: 100 });
  assert.equal(intervene(w, 'guide', { x: 1, z: 0 }).applied, true);
  assert.equal(p.intent, 'seat');
  assert.equal(p.targetSeatId, seat.id);
  assert.equal(p.causalFieldId, undefined);
  const other = structuredClone(p); other.id = `p${w.nextId++}`;
  Object.assign(other, { x: seat.x, z: seat.z, state: 'seated', seatId: seat.id, targetSeatId: null, intent: 'seat', goal: null, path: [] });
  seat.occupantId = other.id; w.passengers.push(other);
  tick(w, .1);
  assert.equal(p.goal, null);
  const lost=w.incidents.find(event=>event.type==='seat-taken');
  assert.ok(lost?.participants.includes(other.id));
  assert.equal(lost.interventionId,undefined);
  legal(w);
});

test('restores reject rolled-back field and incident counters and premature or inconsistent outcomes', () => {
  const fieldWorld = createWorld('review-fields');
  assert.equal(intervene(fieldWorld, 'draft', { x: 0, z: 0 }).applied, true);
  assert.ok(restoreWorld(serializeWorld(fieldWorld)));
  fieldWorld.nextFieldId = 0;
  assert.equal(restoreWorld(serializeWorld(fieldWorld)), null);
  const eventWorld = createWorld('review-incidents'); advance(eventWorld, 12);
  assert.ok(eventWorld.incidents.length > 0); assert.ok(restoreWorld(serializeWorld(eventWorld)));
  eventWorld.nextIncidentId = 0;
  assert.equal(restoreWorld(serializeWorld(eventWorld)), null);
  const premature = createWorld('premature');
  premature.phase = 'finished';
  premature.outcome = { label: 'done', summary: 'done', totalIncidents: 0, distinctTypes: 0, affected: 0, delay: 0, blockedSeconds: 0 };
  assert.equal(restoreWorld(serializeWorld(premature)), null);
});

test('ordinary terminal passengers use outward routes and yield at shared waypoints until everyone walks off', () => {
  for (const seed of ['runtime-journey-1', 'terminal-2']) {
    const w = createWorld(seed), total = w.passengers.length;
    Object.assign(w, { time: w.duration, step: w.duration * 10, stationIndex: 6, phase: 'boarding', stopStartedAt: w.duration, boardingRemaining: 0 });
    for (const p of w.passengers) { p.destination = 6; p.nextDecision = w.duration; p.activityUntil = w.duration + 50; }
    for (let step = 0; step < 800 && w.phase !== 'finished'; step++) {
      const previous = new Map(w.passengers.map(p => [p.id, { x: p.x, z: p.z }]));
      tick(w, .1);
      for (const p of w.passengers) assert.ok(Math.hypot(p.x - previous.get(p.id)!.x, p.z - previous.get(p.id)!.z) < .2,
        'exit progress must be walking, not teleportation');
      legal(w);
    }
    assert.equal(w.passengers.length, 0, 'normal terminal flow must not retain most of the car');
    assert.equal(w.metrics.alighted, total); assert.equal(w.phase, 'finished');
    assert.ok(w.time < 2180); assert.ok(restoreWorld(serializeWorld(w)));
    const inconsistent = JSON.parse(serializeWorld(w)) as World;
    inconsistent.outcome!.totalIncidents++;
    assert.equal(restoreWorld(JSON.stringify(inconsistent)), null);
  }
});

test('a stalled terminal queue finds another door and pays only after crossing', () => {
  const w = createWorld('terminal-jam');
  Object.assign(w, { time: w.duration, step: w.duration * 10, stationIndex: 6, phase: 'boarding', stopStartedAt: w.duration, boardingRemaining: 0 });
  for (const seat of w.seats) seat.occupantId = null;
  // Center-door crowd from an observed full run. Both approach lanes are occupied.
  const positions = [
    [-2.71, -.115], [-4, -.693], [-2.01, -.675], [-2.24, -.230], [-3.66, -.346], [-3.19, -.237],
  ];
  w.passengers = w.passengers.slice(0, positions.length);
  for (const [index, p] of w.passengers.entries()) {
    const [x,z] = positions[index];
    Object.assign(p, { x, z, seatId:null, targetSeatId:null, destination:6, activity:'idle', state:'waiting', intent:'exit',
      goal:{x:-3,z:-2.22}, path:[{x:x < -3 ? -3.48 : -2.52,z:-2.22}], blockedFor:3.2, nextDecision:w.duration, activityUntil:w.duration + 50 });
  }
  const started = w.time;
  let rerouted = false;
  for (let step = 0; step < 400 && w.phase !== 'finished'; step++) {
    const previous = new Map(w.passengers.map(p => [p.id,p]));
    const positionsBefore = new Map(w.passengers.map(p => [p.id,{x:p.x,z:p.z}]));
    const alreadyPaid = w.departureRewards?.length ?? 0;
    tick(w,.1);
    for (const [id,p] of previous) {
      const point = positionsBefore.get(id)!;
      assert.ok(Math.hypot(p.x-point.x,p.z-point.z)<.2);
      if (p.goal && p.goal.x !== -3) rerouted = true;
    }
    for (const paid of w.departureRewards?.slice(alreadyPaid) ?? []) assert.ok(paid.z <= -2.1);
  }
  assert.ok(rerouted);
  assert.equal(w.phase,'finished');
  assert.ok(w.time-started < 40);
  assert.equal(w.passengers.length,0);
  assert.equal(w.metrics.alighted,positions.length);
  assert.equal(new Set(w.departureRewards?.map(p => p.passengerId)).size,positions.length);
});

test('versioned saves preserve decisions, paths, interventions and RNG through a paused restart', () => {
  const a = createWorld('persist'); advance(a, 25);
  const actor = a.passengers.find(p => !p.seatId)!;
  intervene(a, 'draft', actor); advance(a, 4);
  a.paused = true;
  const saved = serializeWorld(a), b = restoreWorld(saved);
  assert.ok(b); assert.equal(serializeWorld(b), saved);
  tick(b, .1); assert.equal(serializeWorld(b), saved);
  a.paused = false; b.paused = false;
  advance(a, 55); advance(b, 55);
  assert.equal(serializeWorld(a), serializeWorld(b));
  legal(b);
});

test('malformed saves, duplicate people, illegal seats, paths and unbounded data are rejected', () => {
  const saved = serializeWorld(createWorld('reject'));
  for (const mutate of [
    (w: World) => { w.version = 2 as 1; },
    (w: World) => { w.passengers[1].id = w.passengers[0].id; },
    (w: World) => { w.passengers[0].x = 500; },
    (w: World) => { w.passengers[0].path = [{ x: 0, z: -900 }]; },
    (w: World) => { w.seats[0].occupantId = 'p9999'; },
    (w: World) => { w.rng.behavior = 0; },
    (w: World) => { w.time = Infinity; },
  ]) {
    const w = JSON.parse(saved) as World; mutate(w); assert.equal(restoreWorld(JSON.stringify(w)), null);
  }
  for (const raw of ['null', '{}', '[1]', '{', 'x'.repeat(2_000_001)]) assert.equal(restoreWorld(raw), null);
});

test('a complete unattended route boards and alights automatically and finishes the shortened timetable with bounded local work', context => {
  const w = createWorld('runtime-journey-1'), refs = new Set([...readFileSync(new URL('../docs/references/train-aruaru-source.md', import.meta.url), 'utf8').matchAll(/T\d{3}/g)].map(match => match[0]));
  let maximumChecks = 0;
  const initialCount = w.passengers.length;
  const arrivals: { station: number; riders: number; boarded: number; alighted: number }[] = [];
  let lastStation = 0;
  const started = performance.now();
  for (let i = 0; i < 24000 && w.phase !== 'finished'; i++) {
    tick(w, .1); maximumChecks = Math.max(maximumChecks, w.checks);
    if (w.stationIndex !== lastStation) {
      lastStation = w.stationIndex;
      arrivals.push({ station: lastStation, riders: w.passengers.length, boarded: w.metrics.boarded, alighted: w.metrics.alighted });
    }
    if (i % 500 === 0) { legal(w); assert.ok(restoreWorld(serializeWorld(w)), `valid save at ${w.time}`); }
  }
  assert.equal(w.phase, 'finished'); assert.equal(w.stationIndex, 6);
  assert.ok(w.time >= w.duration && w.time <= w.duration + 300); assert.ok(w.outcome);
  assert.ok(w.metrics.boarded > 15); assert.ok(w.metrics.alighted > w.metrics.boarded);
  assert.equal(arrivals.length, 6);
  assert.ok(arrivals[5].riders >= initialCount + 25, 'the express fills toward its terminal');
  assert.ok(arrivals[5].alighted < arrivals[5].boarded / 2, 'intermediate alighting stays below boarding');
  assert.ok(arrivals[3].boarded > arrivals[5].boarded - arrivals[3].boarded, 'most boarding happens before the last two stops');
  assert.ok(w.passengers.length <= 5, 'the observed unattended regression must no longer leave most riders trapped at the terminal');
  assert.ok(w.incidentTypes.length >= 5); assert.ok(w.incidents.every(event => event.sourceRefs.every(ref => refs.has(ref))));
  assert.ok(maximumChecks < 15000, `local broad-phase work must remain bounded, measured ${maximumChecks}`);
  assert.ok(performance.now() - started < 60000, 'an accelerated full run must complete within the verification budget');
  const ended = serializeWorld(w); tick(w, 1); assert.equal(serializeWorld(w), ended);
  assert.equal(intervene(w, 'spark', { x: 0, z: 0 }).applied, false);
  context.diagnostic(JSON.stringify({ time: w.time, station: w.stationIndex, remaining: w.passengers.length,
    boarded: w.metrics.boarded, alighted: w.metrics.alighted, missed: w.metrics.missed, maximumChecks, arrivals }));
});

test('a seat offer commits its recipient and does not repeat after the giver finds another seat', () => {
  const { w, p: giver } = isolated();
  const seat = w.seats.find(seat => Math.abs(seat.x) < .1)!;
  Object.assign(giver, { age: 30, kind: '働人', fatigue: 45, patience: .9, x: seat.x, z: seat.z,
    state: 'seated', seatId: seat.id, intent: 'seat', nextDecision: 0, activityUntil: 100 });
  seat.occupantId = giver.id;
  const recipient = structuredClone(giver);
  Object.assign(recipient, { id: `p${w.nextId++}`, kind: '老人', age: 80, fatigue: 90, x: seat.x, z: -.35,
    state: 'standing', seatId: null, intent: 'stand', nextDecision: 100, goal: null, path: [] });
  w.passengers.push(recipient);
  tick(w, .1);
  assert.equal(seat.reservedBy, recipient.id);
  assert.equal(recipient.targetSeatId, seat.id);
  assert.deepEqual(giver.helpedPassengerIds, [recipient.id]);
  assert.ok(giver.seatSeekingAfter >= 30);
  advance(w, 90);
  assert.equal(recipient.seatId, seat.id, 'the intended recipient actually receives the offered seat');
  assert.equal(w.incidents.filter(event => event.type === 'offer').length, 1);
  assert.ok(giver.seatId && giver.seatId !== seat.id, 'the giver may later sit elsewhere');
  // Even if this same rider stands again, an earlier offer is remembered after a restart.
  const resumed = restoreWorld(serializeWorld(w)); assert.ok(resumed);
  const remembered = resumed.passengers.find(p => p.id === giver.id)!;
  assert.deepEqual(remembered.helpedPassengerIds, [recipient.id]);
  // A familiar recipient standing again must not trigger another offer.
  const previouslyOffered = w.seats.find(s => s.id === recipient.seatId)!;
  previouslyOffered.occupantId = null;
  Object.assign(recipient, { seatId: null, state: 'standing', x: giver.x, z: 0,
    fatigue: 90, goal: null, path: [], nextDecision: 1000 });
  giver.nextDecision = w.time;
  advance(w, 2);
  assert.equal(w.incidents.filter(event => event.type === 'offer').length, 1);
  assert.ok(giver.seatId, 'the remembered recipient does not restart the stand/sit cycle');
  const newcomer = structuredClone(recipient);
  Object.assign(newcomer, { id: `p${w.nextId++}`, x: giver.x + .6 });
  w.passengers.push(newcomer); giver.nextDecision = w.time;
  advance(w, .1);
  assert.equal(w.incidents.filter(event => event.type === 'offer').length, 2, 'the giver can still help a different person');
  assert.ok(giver.helpedPassengerIds.includes(newcomer.id));
  assert.equal(newcomer.targetSeatId !== null, true);
  legal(w);
});

test('a seat offer reserves the handoff even when replacing a route to standing safety', () => {
  const { w, p: giver, origin } = seatedAvoidance();
  giver.age = 30; giver.kind = '働人'; giver.fatigue = 45;
  const recipient = structuredClone(giver);
  const goal = { x: giver.x + 2, z: -.35 };
  Object.assign(recipient, { id: `p${w.nextId++}`, kind: '老人', age: 80, fatigue: 90, x: giver.x, z: -.35,
    state: 'walking', seatId: null, intent: 'avoid', nextDecision: 100, goal, path: [goal], goalUntil: 20 });
  const previous = w.seats.find(seat => seat.id !== origin.id)!;
  recipient.seatAvoidance = { sourceId: 'f0', point: { x: -3, z: -.35 }, radius: 2.4, severity: 55, since: 0,
    lastSeen: 0, origin: previous.id, failed: [], retryAt: 0, moving: true, progressedAt: 0 };
  w.passengers.push(recipient);
  const unsafe = structuredClone(w);
  unsafe.passengers[1].seatAvoidance!.point = { x: giver.x, z: giver.z };
  advance(unsafe, .1);
  assert.equal(unsafe.seats.find(seat => seat.id === origin.id)!.occupantId, giver.id);
  assert.equal(unsafe.passengers[1].seatAvoidance?.moving, true);
  advance(w, .1);
  assert.equal(origin.reservedBy, recipient.id);
  assert.equal(recipient.targetSeatId, origin.id);
  assert.equal(recipient.seatAvoidance.moving, false);
});

test('historical eight-stop saves migrate before, during and after the removed Chiyoda stop', () => {
  for (const [time, station, phase] of [[209.9, 0, 'arriving'], [210, 1, 'boarding'], [235, 1, 'running'], [510, 2, 'boarding'], [2100, 7, 'boarding']] as const) {
    const historical = createWorld('old-route') as World & { routeRevision?: number };
    Reflect.deleteProperty(historical, 'routeRevision');
    Object.assign(historical, { duration: 2100, time, step: Math.round(time * 10), stationIndex: station, phase,
      stopStartedAt: station === 1 ? 210 : station === 2 ? 510 : station === 7 ? 2100 : 0 });
    for (const p of historical.passengers) {
      p.destination = 7;
      Reflect.deleteProperty(p, 'helpedPassengerIds'); Reflect.deleteProperty(p, 'seatSeekingAfter');
    }
    const pending = historical.boardingRemaining, ids = historical.passengers.map(p => p.id);
    const restored = restoreWorld(JSON.stringify(historical)); assert.ok(restored, `${phase} at ${time}`);
    assert.equal(restored.time, time); assert.equal(restored.stationIndex, Math.max(0, station - 1));
    assert.equal(restored.phase, station === 0 && phase === 'arriving' ? 'running' : phase, 'a removed-stop approach must not keep riders at the doors until the next express stop');
    assert.equal(restored.boardingRemaining, pending); assert.deepEqual(restored.passengers.map(p => p.id), ids);
    assert.ok(restored.passengers.every(p => p.destination === 6)); assert.deepEqual(restored.rng, historical.rng);
    assert.ok(restoreWorld(serializeWorld(restored)));
    advance(restored, 1);
    assert.ok(restored.time >= time && restored.stationIndex >= Math.max(0, station - 1));
    assert.ok(restoreWorld(serializeWorld(restored))); legal(restored);
  }
});


test('a historical rider already stepping out at Chiyoda stays aboard for the mapped express destination', () => {
  const { w, p } = isolated();
  Reflect.deleteProperty(w, 'routeRevision');
  Reflect.deleteProperty(p, 'helpedPassengerIds'); Reflect.deleteProperty(p, 'seatSeekingAfter');
  Object.assign(w, { duration: 2100, time: 211, step: 2110, stationIndex: 1, phase: 'boarding', stopStartedAt: 210 });
  Object.assign(p, { x: -3, z: -2.046573, destination: 1, intent: 'exit', state: 'exiting',
    goal: { x: -3, z: -2.22 }, path: [{ x: -3, z: -2.22 }], nextDecision: 211.783, goalUntil: 234 });
  const rng = structuredClone(w.rng);
  const restored = restoreWorld(JSON.stringify(w)); assert.ok(restored);
  assert.equal(restored.time, 211); assert.deepEqual(restored.rng, rng);
  assert.equal(restored.passengers[0].destination, 1); assert.equal(restored.stationIndex, 0);
  assert.equal(restored.passengers[0].intent, 'stand');
  assert.ok(restored.passengers[0].path.every(point => point.z > p.z));
  advance(restored, 1);
  const rider = restored.passengers.find(rider => rider.id === p.id); assert.ok(rider);
  assert.equal(restored.metrics.alighted, 0);
  assert.ok(rider.z > p.z, 'the rider walks back inside rather than crossing the exit threshold');
  assert.ok(restoreWorld(serializeWorld(restored))); legal(restored);
});


test('continuous sleep emits one onset, while waking and falling asleep again emits another without changing RNG draws', () => {
  const { w, p } = isolated();
  const seat = w.seats.find(seat => Math.abs(seat.x) < .1)!;
  Object.assign(p, { x: seat.x, z: seat.z, state: 'seated', seatId: seat.id, intent: 'seat',
    fatigue: 80, stress: 10, activity: 'idle', activityUntil: 0, nextDecision: 0,
    facing: seat.z < 0 ? 0 : Math.PI });
  seat.occupantId = p.id;
  advance(w, 60);
  assert.equal(p.activity, 'sleep');
  assert.equal(w.incidents.filter(event => event.type === 'sleep').length, 1);
  assert.ok(p.reactionUntil < 10, 'staying asleep does not repeatedly show a new sleep reaction');
  const continuing = restoreWorld(serializeWorld(w)); assert.ok(continuing);
  const sleeper = continuing.passengers[0];
  Object.assign(sleeper, { activityUntil: continuing.time, nextDecision: continuing.time });
  Object.assign(p, { activity: 'idle', activityUntil: w.time, nextDecision: w.time });
  tick(w, .1); tick(continuing, .1);
  assert.equal(p.activity, 'sleep'); assert.equal(sleeper.activity, 'sleep');
  assert.equal(w.incidents.filter(event => event.type === 'sleep').length, 2, 'a fresh onset after waking is recorded');
  assert.equal(continuing.incidents.filter(event => event.type === 'sleep').length, 1);
  assert.deepEqual(w.rng, continuing.rng, 'sleep renewal preserves the existing random draw schedule');
  assert.equal(p.activityUntil, sleeper.activityUntil);
  assert.ok(restoreWorld(serializeWorld(w))); assert.ok(restoreWorld(serializeWorld(continuing)));
  legal(w); legal(continuing);
});

test('new runs halve pure travel while previous saves retain their timetable', () => {
  const newTimes = [300, 459, 678, 882, 1016, 1140];
  const previousTimes = [510, 810, 1230, 1620, 1870, 2100];
  for (const [revision, arrivals] of [[3, newTimes], [2, previousTimes]] as const) {
    const w = createWorld('timetable');
    w.routeRevision = revision;
    w.duration = arrivals.at(-1)!;
    w.passengers = [];
    w.seats.forEach(seat => { seat.occupantId = null; });
    for (const [index, arrival] of arrivals.entries()) {
      Object.assign(w, { stationIndex: index, phase: 'running', time: arrival - .1, step: arrival * 10 - 1 });
      assert.ok(restoreWorld(serializeWorld(w)));
      tick(w, .1);
      assert.equal(w.stationIndex, index + 1);
      assert.equal(w.stopStartedAt, arrival);
      assert.equal(w.phase, 'boarding');
    }
  }
  newTimes.forEach((time, i) => {
    const dwell = i === 0 ? 90 : 18;
    assert.equal(time - (newTimes[i - 1] ?? 0) - dwell,
      (previousTimes[i] - (previousTimes[i - 1] ?? 0) - dwell) / 2);
  });
});
