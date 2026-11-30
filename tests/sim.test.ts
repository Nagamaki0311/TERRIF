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
    activity: 'idle', intent: 'stand', stress: 10, fatigue: 15, destination: 7, nextDecision: 0, friendGroup: null });
  w.passengers = [p]; w.boardingRemaining = 0;
  return { w, p };
}

test('seeded passengers and physical seats are reproducible with valid age ranges', () => {
  for (const seed of ['morning', 'rain', 'train']) {
    const w = createWorld(seed);
    assert.deepEqual(w, createWorld(seed));
    assert.ok(w.passengers.length >= 35 && w.passengers.length <= 45);
    assert.equal(w.duration, 2100); assert.equal(STATIONS.length, 8); assert.equal(DOORS.length, 4);
    assert.equal(STATIONS[0], '河内長野'); assert.equal(STATIONS[7], '難波');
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
  assert.equal(p.intent, 'avoid'); assert.ok(p.goal); assert.ok(p.avoidPoint);
  assert.equal(p.reaction, 'ここは通れない');
  advance(w, 10); legal(w);
});

test('seat intentions do not reserve distant seats and physical arrival gives only one occupant', () => {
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
  Object.assign(w, { stationIndex: 1, time: 210, step: 2100, phase: 'boarding', stopStartedAt: 210,
    boardingRemaining: 3, nextBoardingAt: 310 });
  w.passengers = [];
  advance(w, 18); assert.equal(w.phase, 'boarding', 'unfinished boarding uses the allowed extension');
  advance(w, 6.9); assert.equal(w.phase, 'boarding');
  advance(w, .1); assert.equal(w.phase, 'running');
  assert.equal(w.time - w.stopStartedAt, 25); assert.equal(w.delay, 7);
  assert.equal(w.boardingRemaining, 0); assert.equal(w.metrics.missed, 3);
  const middle = createWorld('middle-seat-seekers');
  Object.assign(middle, { stationIndex: 1, time: 210, step: 2100, phase: 'boarding', stopStartedAt: 210, boardingRemaining: 0 });
  middle.seats.forEach(seat => { seat.occupantId = null; seat.reservedBy = null; seat.reservedUntil = 0; });
  middle.passengers = middle.passengers.slice(0, 6);
  middle.passengers.forEach((p, index) => Object.assign(p, { x: -10 + index * 4, z: 0, seatId: null, targetSeatId: null,
    state: 'standing', intent: 'stand', activity: 'idle', nextDecision: 210, activityUntil: 240,
    fatigue: 60, destination: 7, luggage: false, bagMode: 'none', friendGroup: null, goal: null, path: [] }));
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

test('changing from a seat intention to guidance discards the old target when someone else sits', () => {
  const { w, p } = isolated();
  const seat = w.seats.find(seat => Math.abs(seat.x) < .1)!;
  Object.assign(p, { state: 'walking', intent: 'seat', targetSeatId: seat.id, goal: { x: seat.x, z: seat.z },
    path: [{ x: seat.x, z: seat.z }], nextDecision: 100, goalUntil: 100 });
  assert.equal(intervene(w, 'guide', { x: 1, z: 0 }).applied, true);
  assert.equal(p.intent, 'stand'); assert.equal(p.targetSeatId, null);
  const guided = structuredClone(p.goal);
  const other = structuredClone(p); other.id = `p${w.nextId++}`;
  Object.assign(other, { x: seat.x, z: seat.z, state: 'seated', seatId: seat.id, intent: 'seat', goal: null, path: [] });
  seat.occupantId = other.id; w.passengers.push(other);
  tick(w, .1);
  assert.deepEqual(p.goal, guided);
  assert.ok(!w.incidents.some(event => event.type === 'seat-taken'));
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
    Object.assign(w, { time: 2100, step: 21000, stationIndex: 7, phase: 'boarding', stopStartedAt: 2100, boardingRemaining: 0 });
    for (const p of w.passengers) { p.destination = 7; p.nextDecision = 2100; p.activityUntil = 2150; }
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

test('a complete unattended route boards and alights automatically and ends in 35–40 minutes with bounded local work', context => {
  const w = createWorld('runtime-journey-1'), refs = new Set([...readFileSync(new URL('../docs/references/train-aruaru-source.md', import.meta.url), 'utf8').matchAll(/T\d{3}/g)].map(match => match[0]));
  let maximumChecks = 0;
  const started = performance.now();
  for (let i = 0; i < 24000 && w.phase !== 'finished'; i++) {
    tick(w, .1); maximumChecks = Math.max(maximumChecks, w.checks);
    if (i % 500 === 0) { legal(w); assert.ok(restoreWorld(serializeWorld(w)), `valid save at ${w.time}`); }
  }
  assert.equal(w.phase, 'finished'); assert.equal(w.stationIndex, 7);
  assert.ok(w.time >= 2100 && w.time <= 2400); assert.ok(w.outcome);
  assert.ok(w.metrics.boarded > 15); assert.ok(w.metrics.alighted > w.metrics.boarded);
  assert.ok(w.passengers.length <= 5, 'the observed unattended regression must no longer leave most riders trapped at the terminal');
  assert.ok(w.incidentTypes.length >= 5); assert.ok(w.incidents.every(event => event.sourceRefs.every(ref => refs.has(ref))));
  assert.ok(maximumChecks < 15000, `local broad-phase work must remain bounded, measured ${maximumChecks}`);
  assert.ok(performance.now() - started < 60000, 'an accelerated full run must complete within the verification budget');
  const ended = serializeWorld(w); tick(w, 1); assert.equal(serializeWorld(w), ended);
  assert.equal(intervene(w, 'spark', { x: 0, z: 0 }).applied, false);
  context.diagnostic(JSON.stringify({ time: w.time, station: w.stationIndex, remaining: w.passengers.length,
    boarded: w.metrics.boarded, alighted: w.metrics.alighted, missed: w.metrics.missed, maximumChecks }));
});
