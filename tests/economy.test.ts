import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_CP, ITEMS, createProfile, startRun, syncRunScore, settleRun, chaosRank, buyItem,
  useItem, refundItem, trainPassenger, research, serializeProfile, restoreProfile,
  type Profile, type TrainIdentity,
} from '../src/economy.ts';

const identity: TrainIdentity = {
  kind: '働人', age: 30, appearance: { skin: '#ddbb99', hair: '#221100', top: '#112244', bottom: '#221100', style: 2 },
};
const restored = (profile: Profile): Profile => {
  const value = restoreProfile(serializeProfile(profile));
  assert.ok(value);
  return value;
};

test('run settlement and CP accrual are monotonic and idempotent across reload and restarts', () => {
  let profile = createProfile();
  const oldRun = startRun(profile, 800);
  assert.equal(profile.cp, INITIAL_CP);
  assert.equal(syncRunScore(profile, oldRun, 799), 0);
  assert.equal(syncRunScore(profile, oldRun, 815), 1);
  profile = restored(profile);
  assert.equal(syncRunScore(profile, oldRun, 815), 0);
  assert.ok(settleRun(profile, oldRun, 1600, ['special:chaos', 'special:chaos']));
  assert.equal(profile.cp, INITIAL_CP + 100);
  assert.deepEqual(profile.achievements, ['special:chaos']);
  profile = restored(profile);
  assert.equal(settleRun(profile, oldRun, 2000), false);
  const next = startRun(profile);
  assert.notEqual(next, oldRun);
  assert.equal(syncRunScore(profile, oldRun, 10000), 0);
  assert.equal(profile.lifetimeScore, 1600);
  assert.equal(profile.completedRuns, 1);
  assert.equal(profile.cp, INITIAL_CP + 100);
});

test('purchases enforce server-side catalog prices, rank, balance, and stale stock checks', () => {
  const profile = createProfile();
  const run = startRun(profile);
  syncRunScore(profile, run, 820);
  const openingCP = profile.cp;
  assert.equal(buyItem(profile, 'can', 0).ok, true);
  assert.equal(buyItem(profile, 'can', 0).ok, false);
  assert.equal(buyItem(profile, 'constructor' as 'can').ok, false);
  assert.equal(buyItem(profile, 'hold').ok, false);
  assert.equal(profile.cp, openingCP - ITEMS.can.price);
  assert.equal(profile.inventory.can, 1);
  assert.equal(profile.run?.itemCP, ITEMS.can.price);
  assert.equal(profile.run?.score, 820);
  profile.cp = 0;
  assert.equal(buyItem(profile, 'topic').ok, false);
  assert.equal(profile.cp, 0);
});

test('invalid placement does not consume, and successful recovery returns stock once', () => {
  const profile = createProfile();
  startRun(profile);
  assert.ok(buyItem(profile, 'marker').ok);
  assert.deepEqual(useItem(profile, 'marker', () => ({ applied: false, reason: '扉の前' })), { ok: false, reason: '扉の前' });
  assert.equal(profile.inventory.marker, 1);
  let placed = false;
  const result = useItem(profile, 'marker', () => {
    assert.equal(useItem(profile, 'marker', () => ({ applied: true })).ok, false);
    placed = true;
    return { applied: true };
  });
  assert.ok(result.ok);
  assert.equal(profile.run?.used.marker, 1);
  const remove = () => {
    if (!placed) return false;
    placed = false;
    return true;
  };
  assert.ok(refundItem(profile, 'marker', remove).ok);
  assert.equal(refundItem(profile, 'marker', remove).ok, false);
  assert.equal(profile.inventory.marker, 1);
});

test('training is individual, costed, and gated by research for upper levels', () => {
  let profile = createProfile();
  startRun(profile);
  const first = trainPassenger(profile, identity, 'temper');
  assert.ok(first.ok);
  const id = first.value.id;
  assert.equal(first.value.training.level, 2);
  assert.equal(first.value.training.traits.temper, 1);
  const next = trainPassenger(profile, { ...identity, id }, 'influence');
  assert.ok(next.ok);
  assert.equal(next.value.training.level, 3);
  assert.equal(first.value.training.level, 2);
  assert.equal(profile.cp, INITIAL_CP - 350);
  assert.equal(trainPassenger(profile, { ...identity, id }, 'temper').ok, false);
  assert.equal(trainPassenger(profile, { ...identity, id, age: 40 }, 'temper').ok, false);
  assert.equal(trainPassenger(profile, identity, 'temper').ok, false);
  profile = restored(profile);
  assert.equal(profile.roster[0].id, id);
  profile.lifetimeScore = 6500;
  profile.cp = 3000;
  assert.equal(chaosRank(profile), 3);
  assert.ok(research(profile, 'advanced').ok);
  assert.equal(research(profile, 'advanced').ok, false);
  assert.ok(trainPassenger(profile, { ...identity, id }, 'stubborn').ok);
  assert.ok(trainPassenger(profile, { ...identity, id }, 'nuisance').ok);
  assert.equal(trainPassenger(profile, { ...identity, id }, 'temper').ok, false);
  const twin = trainPassenger(profile, identity, 'temper');
  assert.ok(twin.ok);
  assert.notEqual(twin.value.id, id);
  startRun(profile);
  assert.deepEqual(restored(profile).roster.map(rider => rider.training.level), [5, 2]);
});

test('malformed profile rejects negative balances, forged keys, and duplicate trained identities', () => {
  const profile = createProfile();
  startRun(profile);
  assert.ok(trainPassenger(profile, identity, 'temper').ok);
  assert.equal(restoreProfile(serializeProfile({ ...profile, cp: -1 })), null);
  assert.equal(restoreProfile(serializeProfile({ ...profile, roster: [...profile.roster, ...profile.roster] })), null);
  assert.equal(restoreProfile(serializeProfile({ ...profile, inventory: { unknown: 1 } as Profile['inventory'] })), null);
  assert.equal(restoreProfile(serializeProfile({ ...profile, nextTrainee: 1 })), null);
});
