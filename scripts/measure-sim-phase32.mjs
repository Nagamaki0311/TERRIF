import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, platform, release, arch } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const baselineRef = process.env.TERRIF_SIM_BASELINE ?? 'e98eeb7';
const baselineDir = process.env.TERRIF_SIM_BASELINE_DIR;
const snapshotPath = process.env.TERRIF_SIM_SNAPSHOT;
const outputPath = process.argv[2];
const tmp = mkdtempSync(join(tmpdir(), 'terrif-sim-phase32-'));
const denseTicks = 1_000;
const checkpointTicks = 100;
const hash = raw => createHash('sha256').update(raw).digest('hex');

function loadModules(base) {
  return Promise.all(['sim', 'economy'].map(name => import(new URL(`${name}.ts`, base))))
    .then(([sim, economy]) => ({ sim, economy }));
}

function placedBottle({ sim, economy, world, profile }) {
  const point = [-9, -6, -3, 0, 3, 6, 9].map(x => ({ x, z: 0 }))
    .find(at => sim.previewItem(world, 'bottle', at).applied);
  if (!point) return false;
  assert(economy.buyItem(profile, 'bottle').ok, 'bottle purchase');
  const purchasedStock = profile.inventory.bottle;
  assert(!economy.useItem(profile, 'bottle', () => sim.applyItem(world, 'bottle', { x: 24, z: 0 })).ok,
    'invalid placement must fail');
  assert.equal(profile.inventory.bottle, purchasedStock, 'invalid placement must preserve stock');
  assert(economy.useItem(profile, 'bottle', () => sim.applyItem(world, 'bottle', point)).ok, 'valid bottle placement');
  return true;
}

function saveCheckpoint(state, reload) {
  const { sim, economy, world, profile, runId } = state;
  const score = sim.journeyScore(world).score;
  economy.syncRunScore(profile, runId, score);
  economy.syncDepartureRewards(profile, runId, world.departureRewards ?? []);
  economy.syncRiderActivity(profile, runId, world.riderActivity ?? {});
  for (const item of world.recoveredItems?.splice(0) ?? []) economy.refundItem(profile, item.kind, () => true);
  if (world.outcome) economy.settleRun(profile, runId, score, world.incidentTypes);
  const serialized = [sim.serializeWorld(world), economy.serializeProfile(profile)];
  if (reload) {
    const restoredWorld = sim.restoreWorld(serialized[0]);
    const restoredProfile = economy.restoreProfile(serialized[1]);
    assert(restoredWorld && restoredProfile, 'save must restore');
    const cp = restoredProfile.cp;
    assert.equal(economy.syncDepartureRewards(restoredProfile, runId, restoredWorld.departureRewards ?? []), 0);
    assert.equal(economy.syncRunScore(restoredProfile, runId, score), 0);
    assert.equal(restoredProfile.cp, cp);
    state.world = restoredWorld;
    state.profile = restoredProfile;
  }
  return serialized;
}

function compare(caseName, ticks, records, full) {
  const timings = [0, 0];
  const samples = [[], []];
  let maximumConcurrent = records[0].world.passengers.length;
  let purchases = 0;
  let trained = false;
  let comparisons = 0;
  let last;
  let elapsed = 0;
  while (elapsed < ticks && !records[0].world.outcome) {
    const order = elapsed / checkpointTicks % 2 ? [1, 0] : [0, 1];
    for (const index of order) {
      const { sim, world } = records[index];
      const start = performance.now();
      for (let t = 0; t < checkpointTicks && !world.outcome; t++) sim.tick(world, 0.1);
      const duration = performance.now() - start;
      timings[index] += duration;
      samples[index].push(duration / checkpointTicks);
    }
    elapsed += checkpointTicks;
    maximumConcurrent = Math.max(maximumConcurrent, records[0].world.passengers.length);
    if (full && [300, 1200].includes(elapsed)) {
      const results = records.map(placedBottle);
      assert.equal(results[0], results[1], `purchase at tick ${elapsed}`);
      purchases += Number(results[0]);
    }
    if (full && elapsed === 500) {
      for (const { sim, economy, world, profile } of records) {
        const rider = world.passengers.find(p => p.intent !== 'exit');
        assert(rider, 'training target');
        const result = economy.trainPassenger(profile, {
          kind: rider.kind, age: rider.age, appearance: rider.appearance,
          temperament: { patience: rider.patience, sociability: rider.sociability, personalSpace: rider.personalSpace },
        }, 'influence');
        assert(result.ok, 'register and train a rider');
        rider.profileId = result.value.id;
        sim.recordRiderBoarded(world, result.value.id);
        rider.training = result.value.training;
      }
      trained = true;
    }
    const reload = Boolean(full && (elapsed % 5000 === 0 || records[0].world.outcome));
    const [before, after] = records.map(state => saveCheckpoint(state, reload));
    assert.equal(before[0] === after[0], true, `${caseName} world differs at tick ${elapsed}`);
    assert.equal(before[1] === after[1], true, `${caseName} profile differs at tick ${elapsed}`);
    comparisons++;
    last = after;
  }
  const { world, profile } = records[1];
  if (full) {
    assert.equal(world.phase, 'finished');
    assert.equal(world.passengers.length, 0);
    assert(purchases > 0 && trained && profile.run.departureCP > 0 && world.metrics.alighted > 0);
    assert.equal(profile.completedRuns, 1);
    assert.equal(records[1].economy.settleRun(profile, records[1].runId, records[1].sim.journeyScore(world).score), false);
  }
  return {
    case: caseName, seed: world.seed, checkpointTickBudget: elapsed, callsPerTimedBatch: checkpointTicks, comparisons,
    maximumConcurrentSampled: maximumConcurrent, simulationTime: world.time, phase: world.phase,
    boarded: world.metrics.boarded, alighted: world.metrics.alighted, finalPassengers: world.passengers.length,
    timedMs: { baseline: timings[0], candidate: timings[1], improvementPercent: 100 * (1 - timings[1] / timings[0]) },
    batchMsPerTick: samples.map(series => {
      const sorted = [...series].sort((a, b) => a - b);
      return { median: sorted[Math.ceil(sorted.length * .5) - 1], p95: sorted[Math.ceil(sorted.length * .95) - 1] };
    }),
    purchases, trained, cp: profile.cp, departureCP: profile.run.departureCP ?? 0,
    fingerprints: { world: hash(last[0]), profile: hash(last[1]) },
  };
}

try {
  const baselineCommit = baselineDir ? baselineRef : execFileSync('git', ['rev-parse', baselineRef], { encoding: 'utf8' }).trim();
  for (const name of ['sim', 'economy']) {
    const file = `${name}.ts`;
    const source = baselineDir ? readFileSync(join(baselineDir, file))
      : execFileSync('git', ['show', `${baselineCommit}:src/${file}`]);
    writeFileSync(join(tmp, file), source);
  }
  const modules = await Promise.all([
    loadModules(pathToFileURL(tmp + '/')),
    loadModules(new URL('../src/', import.meta.url)),
  ]);
  const init = makeWorld => modules.map(module => {
    const world = makeWorld(module.sim);
    assert(world, 'benchmark world could not be restored');
    const profile = module.economy.createProfile();
    const runId = module.economy.startRun(profile, module.sim.journeyScore(world).score);
    return { ...module, world, profile, runId };
  });
  const results = [];
  let capture;
  if (snapshotPath) {
    const raw = readFileSync(snapshotPath, 'utf8');
    const records = init(sim => sim.restoreWorld(raw));
    capture = {
      file: snapshotPath.split('/').at(-1), sha256: hash(raw), time: records[0].world.time,
      passengers: records[0].world.passengers.length,
    };
    for (const { sim } of modules) {
      const warm = sim.restoreWorld(raw);
      for (let t = 0; t < 200; t++) sim.tick(warm, .1);
    }
    results.push(compare('crowded snapshot', denseTicks, records, false));
  }
  results.push(compare('operated full journey', 25_000, init(sim => sim.createWorld('runtime-journey-1')), true));
  const report = { baselineCommit, runtime: { node: process.version, platform: platform(), release: release(), arch: arch() },
    capturedInput: capture, tickSeconds: .1, results };
  const json = JSON.stringify(report, null, 2) + '\n';
  if (outputPath) writeFileSync(outputPath, json);
  process.stdout.write(json);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
