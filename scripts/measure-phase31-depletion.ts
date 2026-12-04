// Measure the wait after legal purchases and training exhaust all starting CP.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {
  buyItem, createProfile, ITEMS, startRun, syncRunScore, trainPassenger,
  type TraitId,
} from '../src/economy.ts';
import {createWorld, journeyScore, recordRiderBoarded, tick} from '../src/sim.ts';

const seeds = ['commute-1', 'commute-2', 'commute-3', 'phase31-holdout-64'];
const traits: TraitId[] = ['temper', 'influence', 'competitive'];
const rows = seeds.map(seed => {
  const profile = createProfile();
  const world = createWorld(seed);
  const run = startRun(profile);
  for (const [index, trait] of traits.entries()) {
    const rider = world.passengers[index];
    const trained = trainPassenger(profile, {kind: rider.kind, age: rider.age, appearance: rider.appearance}, trait);
    assert.ok(trained.ok);
    rider.profileId = trained.value.id;
    rider.training = trained.value.training;
    recordRiderBoarded(world, trained.value.id);
  }
  assert.ok(buyItem(profile, 'puddle').ok);
  assert.ok(buyItem(profile, 'bottle').ok);
  assert.equal(profile.cp, 0);
  let manualAt: number | null = null;
  let bottleAt: number | null = null;
  while (world.phase !== 'finished' && bottleAt === null) {
    tick(world, 1);
    syncRunScore(profile, run, journeyScore(world).score);
    if (profile.cp >= ITEMS.manual.price) manualAt ??= world.time;
    if (profile.cp >= ITEMS.bottle.price) bottleAt = world.time;
  }
  return {seed, trainingCP: profile.run!.trainingCP, itemsCP: profile.run!.itemCP, startingBalanceAfterSpend: 0,
    manualAt, bottleAt, scoreAtStop: journeyScore(world).score};
});
const sourceHashes = Object.fromEntries(['src/sim.ts', 'src/economy.ts'].map(
  file => [file, createHash('sha256').update(readFileSync(file)).digest('hex')],
));
const dir = 'docs/evidence/gameplay-phase31';
mkdirSync(dir, {recursive: true});
writeFileSync(`${dir}/depletion.json`, JSON.stringify({
  sourceHashes, tests: '3 upgrades (85 CP each), 1 puddle (120 CP), 1 bottle (25 CP), then no further input',
  thresholds: {manual: ITEMS.manual.price, bottle: ITEMS.bottle.price}, rows,
}, null, 2) + '\n');
console.log(JSON.stringify(rows));
