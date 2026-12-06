import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const baseline = process.env.TERRIF_AVOID_BASELINE ?? '2ec4c80';
const baselineDir = process.env.TERRIF_AVOID_BASELINE_DIR;
const temporary = mkdtempSync(join(tmpdir(), 'terrif-avoidance-'));
const cases = [
  ...(process.env.TERRIF_AVOID_SEEDS?.split(',') ?? ['commute-1', 'commute-2', 'commute-3']).map(seed => ({ name: seed, seed, ticks: 24000, full: true })),
  { name: 'localized draft', seed: 'commute-2', ticks: 900, draft: true },
  ...process.argv.slice(2).map(specification => {
    const [path, rider] = specification.split('#');
    return { name: path.split('/').at(-1), path, rider, ticks: 900 };
  }),
].filter(scenario => !process.env.TERRIF_AVOID_QUICK || !scenario.full);

function measure(sim, scenario) {
  const world = scenario.path ? sim.restoreWorld(readFileSync(scenario.path, 'utf8')) : sim.createWorld(scenario.seed);
  assert(world, `fixture must restore: ${scenario.name}`);
  const observe = rider => ({
    seat: rider.seatId, seatedAt: world.step, lastAvoidance: -Infinity, lastReseat: -Infinity,
    pendingReseat: false, source: null, blockedSince: null, blocked: rider.blockedFor, avoiding: false,
    goalUntil: rider.goalUntil, progressX: rider.x, progressZ: rider.z, progressAt: world.step, stalled: false,
  });
  const records = new Map(world.passengers.map(rider => [rider.id, observe(rider)]));
  const metrics = {
    seatedSeconds: 0, seatedAvoidances: 0, reseatedWithin60: 0, followupAvoidancesWithin90: 0,
    leftWithoutExit: 0, completedSeatEpisodes: 0, completedSeatSeconds: 0,
    repeatedSourceAvoidancesWithin90: 0, blockedEpisodesOver3: 0, secondsBlockedOver3: 0, longestBlockedEpisode: 0,
    stationaryGoalEpisodes: 0, stationaryGoalSeconds: 0, longestStationaryGoalEpisode: 0,
    avoidanceReplans: 0, avoidanceStalls: 0, maximumConcurrent: world.passengers.length,
  };
  const incidentCounts = new Map();
  let lastIncident = world.nextIncidentId;
  let vacanciesWithStanders = 0, seatOccupancySeconds = 0, baySeconds = 0, passengerSeconds = 0;
  let successfulSeats = 0, attemptedSeats = 0, seatTravelSeconds = 0;
  const baselineStep = world.step;
  const initialPassengers = world.passengers.length;
  const initialRewardCount = world.departureRewards?.length ?? 0;
  const centralSeat = scenario.draft ? world.seats.filter(seat => seat.occupantId).sort((a, b) => Math.abs(a.x) - Math.abs(b.x))[0] : null;
  const selectedId = centralSeat?.occupantId ?? scenario.rider;
  const selectedOrigin = world.passengers.find(p => p.id === selectedId)?.seatId;
  let selectedFirstAvoidance = null;
  let tickTime = 0;
  for (let tick = 0; tick < scenario.ticks && world.phase !== 'finished'; tick++) {
    if (centralSeat && [20, 320, 620].includes(tick)) {
      assert(sim.intervene(world, 'draft', centralSeat).applied);
    }
    const start = performance.now();
    sim.tick(world, .1);
    tickTime += performance.now() - start;
    for (let i = world.incidents.length - 1; i >= 0; i--) {
      const event = world.incidents[i];
      if (Number(event.id.slice(1)) < lastIncident) break;
      incidentCounts.set(event.type, (incidentCounts.get(event.type) ?? 0) + 1);
    }
    lastIncident = world.nextIncidentId;
    const riders = world.passengers;
    const occupied = world.seats.reduce((count, seat) => count + Number(!!seat.occupantId), 0);
    seatOccupancySeconds += occupied * .1;
    if (occupied < world.seats.length && riders.length > occupied) vacanciesWithStanders += .1;
    passengerSeconds += riders.length * .1;
    metrics.maximumConcurrent = Math.max(metrics.maximumConcurrent, riders.length);
    for (const p of riders) {
      let previous = records.get(p.id);
      if (!previous) {
        previous = observe(p);
        records.set(p.id, previous);
      }
      if (p.intent !== 'exit' && !p.seatId && Math.abs(p.z) > sim.AISLE_HALF_WIDTH &&
          sim.DOORS.some(door => Math.abs(p.x - door.x) < .9)) baySeconds += .1;
      if (p.targetSeatId && !previous.targetSeat) {
        attemptedSeats++;
        previous.seatStarted = world.step;
      }
      if (p.seatId && !previous.seat && Number.isFinite(previous.seatStarted)) {
        successfulSeats++;
        seatTravelSeconds += (world.step - previous.seatStarted) / 10;
      }
      if (!p.targetSeatId) previous.seatStarted = undefined;
      previous.targetSeat = p.targetSeatId;
      const avoiding = p.intent === 'avoid' || p.seatAvoidance?.moving === true;
      if (p.seatId) metrics.seatedSeconds += .1;
      if (previous.seat && !p.seatId) {
        metrics.completedSeatEpisodes++;
        metrics.completedSeatSeconds += (world.step - previous.seatedAt) / 10;
        if (p.intent !== 'exit') metrics.leftWithoutExit++;
        if (avoiding) {
          metrics.seatedAvoidances++;
          const source = p.seatAvoidance?.moving ? p.seatAvoidance.sourceId :
            world.fields.find(field => field.tool === 'draft' && field.x === p.avoidPoint?.x && field.z === p.avoidPoint?.z)?.id ??
            world.incidents.find(event => event.type === 'complaint' && event.status === 'active' &&
              event.point.x === p.avoidPoint?.x && event.point.z === p.avoidPoint?.z)?.id;
          if (previous.lastReseat > previous.lastAvoidance && world.step - previous.lastAvoidance <= 900) {
            metrics.followupAvoidancesWithin90++;
            if (source && source === previous.source) metrics.repeatedSourceAvoidancesWithin90++;
          }
          previous.source = source;
          previous.lastAvoidance = world.step;
          previous.pendingReseat = true;
          if (p.id === selectedId && selectedFirstAvoidance === null) selectedFirstAvoidance = world.time;
        }
      } else if (p.seatId && !previous.seat) {
        previous.seatedAt = world.step;
        previous.lastReseat = world.step;
        if (previous.pendingReseat && world.step - previous.lastAvoidance <= 600) metrics.reseatedWithin60++;
        previous.pendingReseat = false;
      }
      if (p.blockedFor > 3) {
        if (previous.blocked <= 3) {
          metrics.blockedEpisodesOver3++;
          if (avoiding) metrics.avoidanceStalls++;
          previous.blockedSince = world.step;
        }
        metrics.secondsBlockedOver3 += .1;
        metrics.longestBlockedEpisode = Math.max(metrics.longestBlockedEpisode, (world.step - previous.blockedSince + 1) / 10);
      }
      if (!p.goal || (p.x - previous.progressX) ** 2 + (p.z - previous.progressZ) ** 2 >= .3 ** 2) {
        previous.progressX = p.x;
        previous.progressZ = p.z;
        previous.progressAt = world.step;
        previous.stalled = false;
      } else if (world.step - previous.progressAt >= 30) {
        if (!previous.stalled) metrics.stationaryGoalEpisodes++;
        previous.stalled = true;
        metrics.stationaryGoalSeconds += .1;
        metrics.longestStationaryGoalEpisode = Math.max(metrics.longestStationaryGoalEpisode, (world.step - previous.progressAt) / 10);
      }
      if (previous.avoiding && avoiding && p.goal && p.goalUntil !== previous.goalUntil) {
        metrics.avoidanceReplans++;
      }
      previous.seat = p.seatId;
      previous.blocked = p.blockedFor;
      previous.avoiding = avoiding;
      previous.goalUntil = p.goalUntil;
    }
  }
  const { seatedSeconds, seatedAvoidances, completedSeatEpisodes, completedSeatSeconds } = metrics;
  const alightedByStation = Array(sim.STATIONS.length).fill(0);
  for (const reward of (world.departureRewards ?? []).slice(initialRewardCount)) alightedByStation[reward.station]++;
  if (scenario.full) assert.equal(world.phase, 'finished');
  return {
    ticks: world.step - baselineStep, passengerSeconds, seatOccupancySeconds, vacanciesWithStanders,
    attemptedSeats, successfulSeats, meanSeatTravelSeconds: successfulSeats ? seatTravelSeconds / successfulSeats : null,
    baySeconds, incidentCounts: Object.fromEntries(incidentCounts),
    departureCP: (world.departureRewards ?? []).slice(initialRewardCount).reduce((sum, entry) => sum + entry.reward, 0),
    msPerTick: tickTime / (world.step - baselineStep),
    ...metrics, selectedId, selectedOrigin, selectedFirstAvoidance,
    selectedFinalSeat: world.passengers.find(p => p.id === selectedId)?.seatId,
    seatedAvoidancesPer100Minutes: seatedSeconds ? 6000 * seatedAvoidances / seatedSeconds : null,
    reseatedWithin60Percent: seatedAvoidances ? 100 * metrics.reseatedWithin60 / seatedAvoidances : null,
    meanCompletedSeatedSeconds: completedSeatEpisodes ? completedSeatSeconds / completedSeatEpisodes : null,
    blockedSeconds: world.metrics.blockedSeconds, initialPassengers, boardedAtStops: world.metrics.boarded,
    alightedByStation, alighted: world.metrics.alighted, missed: world.metrics.missed, terminal: world.phase === 'finished',
    remaining: world.passengers.length,
    incidents: world.metrics.incidents, incidentTypesObserved: [...world.incidentTypes].sort(),
    specialCount: world.metrics.specialCount ?? 0, score: sim.journeyScore(world).score,
  };
}

try {
  for (const name of ['sim.ts', 'economy.ts']) {
    const source = baselineDir ? readFileSync(join(baselineDir, name))
      : execFileSync('git', ['show', `${baseline}:src/${name}`]);
    writeFileSync(join(temporary, name), source);
  }
  const modules = await Promise.all([
    import(pathToFileURL(join(temporary, 'sim.ts'))), import('../src/sim.ts'),
  ]);
  for (const sim of modules) {
    const warmup = sim.createWorld('commute-1');
    for (let i = 0; i < 1200; i++) sim.tick(warmup, .1);
  }
  console.log(JSON.stringify({ baseline, node: process.version }));
  for (const [i, scenario] of cases.entries()) {
    const results = [];
    for (const index of i % 2 ? [1, 0] : [0, 1]) results[index] = measure(modules[index], scenario);
    console.log(JSON.stringify({ scenario: scenario.name, before: results[0], after: results[1] }));
  }
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
