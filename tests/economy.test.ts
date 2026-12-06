import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_CP, ITEMS, createProfile, startRun, syncRunScore, settleRun, chaosRank, buyItem,
  useItem, refundItem, trainPassenger, research, serializeProfile, restoreProfile,
  type Profile, type TrainIdentity, formation, setFormation, inventorySlots,
  reserveLegacyPlacements, useTrainingAid, previewTrainingAid, trainingOffer, syncRiderActivity, syncDepartureRewards,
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
  assert.equal(profile.cp, INITIAL_CP + (Math.floor(1600 / 8) - Math.floor(800 / 8)));
  assert.deepEqual(profile.achievements, ['special:chaos']);
  profile = restored(profile);
  assert.equal(settleRun(profile, oldRun, 2000), false);
  const next = startRun(profile);
  assert.notEqual(next, oldRun);
  assert.equal(syncRunScore(profile, oldRun, 10000), 0);
  assert.equal(profile.lifetimeScore, 1600);
  assert.equal(profile.completedRuns, 1);
  assert.equal(profile.cp, INITIAL_CP + (Math.floor(1600 / 8) - Math.floor(800 / 8)));
});

test('purchases enforce server-side catalog prices, rank, balance, and stale stock checks', () => {
  const profile = createProfile();
  const run = startRun(profile);
  syncRunScore(profile, run, 820);
  const openingCP = profile.cp;
  assert.equal(buyItem(profile, 'bottle', 0).ok, true);
  assert.equal(buyItem(profile, 'bottle', 0).ok, false);
  assert.equal(buyItem(profile, 'constructor' as 'bottle').ok, false);
  assert.equal(buyItem(profile, 'hold').ok, false);
  assert.equal(profile.cp, openingCP - ITEMS.bottle.price);
  assert.equal(profile.inventory.bottle, 1);
  assert.equal(profile.run?.itemCP, ITEMS.bottle.price);
  assert.equal(profile.run?.score, 820);
  profile.cp = 0;
  assert.equal(buyItem(profile, 'puddle').ok, false);
  assert.equal(profile.cp, 0);
});

test('invalid placement does not consume, and successful recovery returns stock once', () => {
  const profile = createProfile();
  startRun(profile);
  assert.ok(buyItem(profile, 'bottle').ok);
  assert.deepEqual(useItem(profile, 'bottle', () => ({ applied: false, reason: '扉の前' })), { ok: false, reason: '扉の前' });
  assert.equal(profile.inventory.bottle, 1);
  let placed = false;
  const result = useItem(profile, 'bottle', () => {
    assert.equal(useItem(profile, 'bottle', () => ({ applied: true })).ok, false);
    placed = true;
    return { applied: true };
  });
  assert.ok(result.ok);
  assert.equal(profile.run?.used.bottle, 1);
  const remove = () => {
    if (!placed) return false;
    placed = false;
    return true;
  };
  assert.ok(refundItem(profile, 'bottle', remove).ok);
  assert.equal(refundItem(profile, 'bottle', remove).ok, false);
  assert.equal(profile.inventory.bottle, 1);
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
  assert.equal(profile.cp, INITIAL_CP - 305);
  assert.equal(trainPassenger(profile, { ...identity, id }, 'temper').ok, false);
  assert.equal(trainPassenger(profile, { ...identity, id, age: 40 }, 'temper').ok, false);
  assert.ok(trainPassenger(profile, identity, 'temper').ok);
  profile = restored(profile);
  assert.equal(profile.roster[0].id, id);
  profile.lifetimeScore = 6500;
  profile.cp = 3000;
  assert.equal(chaosRank(profile), 3);
  assert.ok(research(profile, 'advanced').ok);
  assert.equal(research(profile, 'advanced').ok, false);
  assert.ok(trainPassenger(profile, { ...identity, id }, 'stubborn').ok);
  assert.ok(trainPassenger(profile, { ...identity, id }, 'nuisance').ok);
  assert.deepEqual(trainingOffer(profile, profile.roster[0]), { price: null, reason: '最高レベルです' });
  assert.equal(trainPassenger(profile, { ...identity, id }, 'temper').ok, false);
  const twin = trainPassenger(profile, identity, 'temper');
  assert.ok(twin.ok);
  assert.notEqual(twin.value.id, id);
  startRun(profile);
  assert.deepEqual(restored(profile).roster.map(rider => rider.training.level), [5, 2, 2]);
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

test('v1 migration merges unused cans and refunds removed products exactly once', () => {
  const legacy = {...createProfile(), version: 1, inventory: {can: 2, bottle: 1, topic: 2, air: 1}};
  let profile = restoreProfile(JSON.stringify(legacy));
  assert.ok(profile);
  assert.equal(profile.version, 2);
  assert.deepEqual(profile.inventory, {bottle: 3});
  assert.equal(profile.cp, 640);
  reserveLegacyPlacements(profile, ['can','luggage']);
  assert.deepEqual(profile.deployed, {bottle:1,luggage:1});
  profile = restored(profile);
  reserveLegacyPlacements(profile, ['can','luggage']);
  assert.deepEqual(profile.deployed, {bottle:1,luggage:1});
  assert.equal(profile.cp, 640);
});

test('stack slots reserve deployed stock and settlement returns the reservation once', () => {
  const profile = createProfile();
  profile.inventory = {bottle: 5, puddle: 5, luggage: 5, shake: 5, crowd: 5, hold: 5, manual: 5, drink: 5};
  assert.equal(inventorySlots(profile), 8);
  const run = startRun(profile);
  assert.ok(useItem(profile, 'bottle', () => ({applied:true})).ok);
  assert.equal(inventorySlots(profile), 8);
  assert.equal(buyItem(profile, 'bottle').ok, false);
  assert.ok(settleRun(profile, run, 100));
  assert.equal(profile.inventory.bottle, 5);
  assert.equal(settleRun(profile, run, 100), false);
  assert.equal(profile.inventory.bottle, 5);
});

test('formation is deterministic and paid support items persist or consume on successful use', () => {
  let profile = createProfile();
  profile.cp = 1800;
  profile.lifetimeScore = 2000;
  startRun(profile);
  const a = trainPassenger(profile, identity, 'influence');
  const b = trainPassenger(profile, identity, 'temper');
  assert.ok(a.ok && b.ok);
  assert.equal(setFormation(profile,[a.value.id, a.value.id]), false);
  assert.equal(setFormation(profile,[b.value.id, a.value.id]), true);
  assert.deepEqual(formation(restored(profile),'trip'), formation(profile,'trip'));
  assert.deepEqual(formation(profile,'trip').map(entry => entry.board), [0,1]);
  assert.ok(buyItem(profile,'manual').ok);
  assert.ok(useTrainingAid(profile,'manual',a.value.id).ok);
  assert.equal(previewTrainingAid(profile,'manual',a.value.id).ok,false);
  profile = restored(profile);
  const originalBalance = profile.cp;
  profile.cp = 153;
  if (profile.run) profile.run.openingCP += 153 - originalBalance;
  assert.deepEqual(trainingOffer(profile, profile.roster[0]), { price: 154, reason: 'あと 1 CP 必要です' });
  assert.equal(trainPassenger(profile,{...identity,id:a.value.id},'influence').ok, false);
  profile = restored(profile);
  assert.equal(profile.roster[0].discount, true);
  const cp = profile.cp = 154;
  if (profile.run) profile.run.openingCP++;
  assert.deepEqual(trainingOffer(profile, profile.roster[0]), { price: 154, reason: '' });
  const trained = trainPassenger(profile,{...identity,id:a.value.id},'influence');
  assert.ok(trained.ok);
  assert.equal(cp-profile.cp,154);
  assert.equal(trained.value.discount,false);
  profile.cp = originalBalance - cp;
  if (profile.run) profile.run.openingCP += originalBalance - cp;
  assert.ok(buyItem(profile,'badge').ok);
  assert.equal(useTrainingAid(profile,'badge',b.value.id).ok,false);
  assert.equal(profile.inventory.badge,1);
  const talent = useTrainingAid(profile,'badge',a.value.id);
  assert.ok(talent.ok);
  assert.equal(talent.value.training.talent,'influence');
  assert.equal(restored(profile).roster[0].training.talent,'influence');
});

test('cumulative roster records merge run watermarks across reload without duplicating rides or contests', () => {
  let profile = createProfile();
  const run = startRun(profile);
  const rider = trainPassenger(profile, identity, 'temper');
  assert.ok(rider.ok);
  const id = rider.value.id;
  syncRiderActivity(profile,run,{[id]:{rides:1,specialties:2,duels:1}});
  profile = restored(profile);
  syncRiderActivity(profile,run,{[id]:{rides:1,specialties:3,duels:1,brawls:1}});
  assert.equal(profile.roster[0].rides,1);
  assert.equal(profile.roster[0].specialties,3);
  assert.equal(profile.roster[0].duels,1);
  assert.equal(profile.roster[0].brawls,1);
  const next = startRun(profile);
  syncRiderActivity(profile,run,{[id]:{rides:1,specialties:4}});
  syncRiderActivity(profile,next,{[id]:{rides:1}});
  assert.equal(restored(profile).roster[0].rides,2);
  assert.equal(profile.roster[0].specialties,3);
});

test('alighting CP is separate from score and once per passenger and run, including reload', () => {
  let profile = createProfile();
  const run = startRun(profile);
  const rewards = [{passengerId:'p2',reward:12}, {passengerId:'p1',reward:8}];
  assert.equal(syncDepartureRewards(profile, run, rewards), 20);
  assert.equal(profile.run?.score, 0);
  assert.equal(profile.run?.earnedCP, 0);
  assert.equal(profile.run?.departureCP, 20);
  assert.deepEqual(profile.run?.departureIds, ['p2','p1']);
  profile = restored(profile);
  assert.equal(syncDepartureRewards(profile,run,rewards),0);
  assert.equal(profile.cp,INITIAL_CP+20);
  assert.ok(settleRun(profile,run,0));
  assert.equal(syncDepartureRewards(profile,run,[{passengerId:'p3',reward:1}]),0);
  const next = startRun(profile);
  assert.equal(syncDepartureRewards(profile,run,rewards),0);
  assert.equal(syncDepartureRewards(profile,next,[{passengerId:'p2',reward:1}]),1);
  assert.equal(restored(profile).cp,INITIAL_CP+21);
});

test('an in-progress legacy ledger retains its previous event-to-CP rate', () => {
  const profile = createProfile();
  const run = startRun(profile, 50);
  delete profile.run?.pointsPerCP;
  const imported = restored(profile);
  assert.equal(syncRunScore(imported,run,100),10);
});
