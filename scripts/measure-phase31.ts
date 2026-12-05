import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import * as model from '../src/sim.ts';
import * as economy from '../src/economy.ts';
import {
  applyItem, createWorld, incidentLevel, journeyScore, previewItem, recordRiderBoarded, restoreWorld, serializeWorld, tick,
  type Passenger, type Vec, type World,
} from '../src/sim.ts';
import {
  availableItem, buyItem, createProfile, INITIAL_CP, ITEMS, restoreProfile, serializeProfile,
  formation, recommendFormation, refundItem, research, setFormation, settleRun, startRun, syncRiderActivity, syncRunScore, trainPassenger, trainingCost, useItem, useTrainingAid,
  type NewItemId, type Profile, type TraitId,
} from '../src/economy.ts';

const seeds = ['commute-1', 'commute-2', 'commute-3', 'phase31-holdout-64'] as const;
const policies = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
type Policy = typeof policies[number];
const strategies: Record<Policy, string> = {
  A: '無操作', B: '育成中心', C: 'アイテム中心', D: '育成とアイテムを交互に選択',
  E: '同じ床面へペットボトルを反復', F: '混み具合と乗客の行動に合わせて育成・アイテムを選択',
};
const valueComparison = process.env.TERRIF_VALUE_COMPARISON === '1';
const interval = 30;
const outputRoot = valueComparison ? 'docs/evidence/gameplay-passenger-value' : 'docs/evidence/gameplay-phase31';
const budget = INITIAL_CP;
const measuredFiles = ['src/sim.ts', 'src/economy.ts', 'scripts/measure-phase31.ts'];
function hashes() {
  return Object.fromEntries(measuredFiles.map(file =>
    [file, createHash('sha256').update(readFileSync(file)).digest('hex')]));
}

function distance(a: Vec, b: Vec): number { return Math.hypot(a.x - b.x, a.z - b.z); }
const recentCause = (world: World) => world.incidents.findLast(event =>
  event.status === 'active' && event.time > world.time - 16 &&
  ['blocked', 'bag-touch', 'front-tight', 'complaint', 'noise-request', 'prop-block', 'watch'].includes(event.type));

function chooseContext(world: World, people: Passenger[]) {
  const cause = recentCause(world);
  const ranked = people.map(person => {
    const local = people.filter(other => distance(other, person) < 2.3);
    const readers = local.filter(other => other.activity === 'read' || other.activity === 'phone').length;
    const chatters = local.filter(other => other.activity === 'chat').length;
    const walkers = local.filter(other => !!other.goal && !other.seatId).length;
    return {person, readers, chatters, walkers, score: local.length + (cause && distance(cause.point, person) < 2.5 ? 4 : 0)};
  }).sort((a, b) => b.score - a.score);
  const selected = ranked[0];
  if (!selected) return;
  const {person, readers, walkers} = selected;
  const item: NewItemId = walkers >= 4 ? 'puddle' : readers >= 2 ? 'bottle' : 'luggage';
  return {person, item, cause};
}

function upgrade(profile: Profile, person: Passenger, trait: TraitId, funds: number): boolean {
  const price = trainingCost(person.training?.level ?? 1);
  if (price === null || price > funds) return false;
  const result = trainPassenger(profile, {
    id: person.profileId, kind: person.kind, age: person.age, appearance: person.appearance,
    temperament:{patience:person.patience,sociability:person.sociability,personalSpace:person.personalSpace},
  }, trait);
  if (!result.ok) return false;
  person.profileId = result.value.id;
  person.training = result.value.training;
  return true;
}

function use(world: World, profile: Profile, item: NewItemId, point: Vec, funds: number, person?: Passenger): boolean {
  if (!availableItem(profile, item) || !previewItem(world, item, point, person?.id).applied) return false;
  if (!profile.inventory[item]) {
    if (ITEMS[item].price > funds || !buyItem(profile, item).ok) return false;
  }
  return useItem(profile, item, () => applyItem(world, item, point, person?.id)).ok;
}

function spend(world: World, profile: Profile, policy: Policy, opportunity: number) {
  const ledger = profile.run!;
  const funds = Math.max(0, Math.min(profile.cp, budget - ledger.trainingCP - ledger.itemCP));
  const people = world.passengers.filter(person => person.intent !== 'exit' &&
    Math.abs(person.z) <= 1.59 && person.activity !== 'sleep');
  if (!people.length || policy === 'A' || world.phase === 'finished') return false;
  if (policy === 'E') return use(world, profile, 'bottle', {x: 0, z: 0}, funds);
  const context = chooseContext(world, people)!;
  if (policy === 'B' || policy === 'D' && opportunity % 2 === 0) {
    const person = people.filter(rider=>!rider.training&&rider.destination>=world.stationIndex+2)
      .sort((a,b)=>Number(!!a.seatId)-Number(!!b.seatId)||b.stress-a.stress||a.patience-b.patience)[0];
    return !!person && upgrade(profile, person, opportunity % 2 === 0 ? 'competitive' : 'influence', funds);
  }
  if (policy === 'F' && !ledger.trainingCP && funds >= 140 && context.cause) {
    // Select an actor who played a visible role so the upgrade follows the scene.
    const person = people.find(rider => !rider.training && context.cause!.participants.includes(rider.id));
    if (person && upgrade(profile, person, context.cause.type === 'complaint' ? 'influence' : 'temper', funds)) return true;
  }
  if(policy==='F'&&context.person.profileId&&context.person.training&&funds>=ITEMS.drink.price&&world.time<1200&&!profile.run?.used.drink)
    if(use(world,profile,'drink',context.person,funds,context.person))return true;
  let item: NewItemId = policy === 'D' ? 'bottle' : context.item;
  if ((!availableItem(profile,item)||ITEMS[item].price > funds) && !profile.inventory[item]) item = 'bottle';
  let point: Vec = context.person;
  if (ITEMS[item].category === 'placed') {
    const floor = [0,.45,-.45,.9,-.9,1.35,-1.35,1.8,-1.8,2.25,-2.25].map(offset => ({x:context.person.x+offset,z:0}))
      .find(candidate => previewItem(world, item, candidate).applied);
    if (!floor) return false;
    point = floor;
  }
  return use(world, profile, item, point, funds, undefined);
}

type EventRow = {
  id: string; kind: string; time: number; peak: number; parent?: string | null; intervention?: string;
  contestants?: number; result?: string; special: boolean;
};

function capture(seed: string, policy: Policy, kind: string, world: World, profile: Profile) {
  const path = process.env.TERRIF_CAPTURE_DIR;
  if (!path) return;
  mkdirSync(path, {recursive: true});
  const file = join(path, `${seed}-${policy}-natural-${kind}`);
  writeFileSync(`${file}-world.json`, serializeWorld(world));
  writeFileSync(`${file}-profile.json`, serializeProfile(profile));
}

type Payout = {
  passengerId: string;
  profileId?: string;
  station: number;
  time: number;
  base: number;
  training: number;
  origin: number;
  direct: number;
  spread: number;
  activity: number;
  total: number;
  reward: number;
};
type ValueWorld = World & {
  departureRewards?: Payout[];
  priorityObservations?: Record<string, { exposures:number; looks:number; remarks:number }>;
};
type ValueEconomy = { syncDepartureRewards?: (profile: Profile, runId: string, ledger: Payout[]) => number };
type ValueModel = { passengerValue?: (rider: { valueActivity: Pick<Payout, 'origin'|'direct'|'spread'> }) => {reward:number} };
type PriorityEpisode = { key: string; age: '10–29' | '30–59' | '60+'; needNearby: boolean; responded: boolean };
function observePriority(world: World, episodes: Map<string, PriorityEpisode>, active: Map<string, PriorityEpisode>) {
  const activeIds = new Set<string>();
  for (const seat of world.seats) {
    if (!seat.priority || !seat.occupantId) continue;
    const person = world.passengers.find(p => p.id === seat.occupantId);
    if (!person || person.seatId !== seat.id) continue;
    activeIds.add(person.id);
    if (active.get(person.id)?.key.startsWith(`${seat.id}:`)) continue;
    const key = `${seat.id}:${person.id}:${world.step}`;
    const needNearby = world.passengers.some(p => p.id !== person.id && !p.seatId &&
      (p.age >= 60 || p.fatigue >= 70) && distance(p, seat) < 2.6);
    const episode: PriorityEpisode = {key, age:person.age < 30 ? '10–29' : person.age < 60 ? '30–59' : '60+', needNearby, responded:false};
    episodes.set(key, episode);
    active.set(person.id, episode);
  }
  for (const id of active.keys()) if (!activeIds.has(id)) active.delete(id);
}
function summarizePriority(episodes: Map<string, PriorityEpisode>, events: Map<string, {type:string}>, observations: ValueWorld['priorityObservations']) {
  const groups: Record<string, {episodes:number; responded:number}> = {};
  const eventTypes: Record<string, number> = {};
  for (const episode of episodes.values()) {
    const group = groups[`${episode.age} ${episode.needNearby ? 'need-nearby' : 'other'}`] ??= {episodes:0,responded:0};
    group.episodes++;
    group.responded += Number(episode.responded);
  }
  for (const event of events.values()) eventTypes[event.type] = (eventTypes[event.type] ?? 0) + 1;
  return {
    engineObservations: observations ?? {},
    sampledSeatEpisodes: groups,
    sampleSeconds: 1,
    sampledCondition: 'first observation within 2.6 grid units of unseated age 60+ or fatigue 70+; distinct from the rules’ engine counters',
    eventTypes,
  };
}
function summarizeDepartures(events: Payout[], ranks: Map<string, number>) {
  const byRank: Record<number, {count:number; training:number; activity:number; reward:number; maxReward:number; trainingRewardOnly:number}> = {};
  const byStation: Record<number, {count:number; reward:number}> = {};
  for (const event of events) {
    const group = byRank[ranks.get(event.passengerId) ?? 1] ??= {
      count: 0, training: 0, activity: 0, reward: 0, maxReward: 0, trainingRewardOnly: 0,
    };
    group.count++;
    group.training += event.training;
    group.activity += event.activity;
    group.reward += event.reward;
    const sameActivityWithoutTraining = (model as ValueModel).passengerValue?.({valueActivity:event});
    if (sameActivityWithoutTraining) group.trainingRewardOnly += event.reward - sameActivityWithoutTraining.reward;
    group.maxReward = Math.max(group.maxReward,event.reward);
    const station = byStation[event.station] ??= {count:0,reward:0};
    station.count++;
    station.reward += event.reward;
  }
  return {
    count:events.length, totalCP:events.reduce((sum,event)=>sum+event.reward,0),
    byRank, byStation,
    rolePoints:Object.fromEntries((['origin','direct','spread'] as const).map(role=>[role,events.reduce((sum,event)=>sum+event[role],0)])),
  };
}

function run(seed: string, policy: Policy, profile = createProfile(), variant:'none'|'unselected'|'auto'|'context'='none') {
  if(variant==='unselected')setFormation(profile,[]);
  if(variant==='auto')setFormation(profile,recommendFormation(profile));
  if(variant==='context'){
    const chosen=profile.roster.filter(rider=>rider.training.traits.temper||rider.training.traits.influence).map(rider=>rider.id);
    setFormation(profile,[...new Set([...chosen,...recommendFormation(profile)])].slice(0,5));
  }
  const entries=variant==='none'?[]:formation(profile,seed);
  const world = createWorld(seed,entries);
  const openingCP=profile.cp;
  const openingPassengers = world.passengers.length;
  const beforeCPU = process.cpuUsage();
  const valueRanks = new Map<string, number>();
  const impression = new Map<string, PriorityEpisode>();
  const activeSeats = new Map<string, PriorityEpisode>();
  const departures = () => (world as ValueWorld).departureRewards ?? [];
  const payDepartures = () => (economy as ValueEconomy).syncDepartureRewards?.(profile, runId, departures()) ?? 0;
  const priorityEvents = new Map<string, { id: string; type: string; parentId: string | null; participants: string[] }>();
  const runId = startRun(profile);
  const events = new Map<string, EventRow>();
  const captures = new Set<string>();
  let maxCrowd = openingPassengers;
  let peakChecks = 0;
  let lastEvent = 0;
  let maxQuiet = 0;
  let maxSpecialQuiet = 0;
  let lastSpecial = 0;
  let count = 0;
  const rideSeconds:Record<string,number>={};
  let specialCount = 0;
  let opportunities = 0;
  let actions = 0;
  let lastScore = 0;
  let firstEvent: number | null = null;
  let firstCanFromEarningsAt: number | null = null;
  let belowCanPriceAt: number | null = null;
  let nextCanAfterDepletionAt: number | null = null;
  let departureCP = 0;
  let midRunReplay = false;
  while (world.phase !== 'finished') {
    departureCP += payDepartures();
    if (departureCP > 0 && !midRunReplay) {
      const savedProfile = restoreProfile(serializeProfile(profile));
      const savedWorld = restoreWorld(serializeWorld(world));
      assert.ok(savedProfile && savedWorld);
      assert.equal((economy as ValueEconomy).syncDepartureRewards?.(savedProfile, runId, (savedWorld as ValueWorld).departureRewards ?? []), 0,
        '運行途中の保存を復元した際に、支払い済みの降車を二重計上した');
      midRunReplay = true;
    }
    for(const returned of world.recoveredItems?.splice(0)??[]) refundItem(profile,returned.kind,()=>true);
    for (const passenger of world.passengers) if (passenger.profileId) {
      recordRiderBoarded(world, passenger.profileId);
      rideSeconds[passenger.profileId] = (rideSeconds[passenger.profileId] ?? 0) + 1;
    }
    const score = world.metrics.chaosScore ?? 0;
    if (score !== lastScore) {
      syncRunScore(profile, runId, score);
      lastScore = score;
    }
    if (world.step % (interval * 10) === 0) {
      const opportunity = opportunities++;
      if (spend(world, profile, policy, opportunity)) actions++;
    }
    for (const person of world.passengers) valueRanks.set(person.id, person.training?.level ?? 1);
    if (valueComparison) observePriority(world, impression, activeSeats);
    if (profile.run!.earnedCP + departureCP >= ITEMS.bottle.price) firstCanFromEarningsAt ??= world.time;
    if (profile.cp < ITEMS.bottle.price) belowCanPriceAt ??= world.time;
    if (belowCanPriceAt !== null && profile.cp >= ITEMS.bottle.price) nextCanAfterDepletionAt ??= world.time;
    tick(world, 1);
    assert.ok(world.time < 2500 || world.phase === 'finished', '運行が期限内に終了しなかった');
    maxCrowd = Math.max(maxCrowd, world.passengers.length);
    peakChecks = Math.max(peakChecks, world.checks);
    const troubleTotal = world.metrics.troubleCount ?? 0;
    if (troubleTotal > count) {
      firstEvent ??= world.time;
      maxQuiet = Math.max(maxQuiet, world.time - lastEvent);
      lastEvent = world.time;
      count = troubleTotal;
    }
    const specialTotal = world.metrics.specialCount ?? 0;
    if (specialTotal > specialCount) {
      maxSpecialQuiet = Math.max(maxSpecialQuiet, world.time - lastSpecial);
      lastSpecial = world.time;
      specialCount = specialTotal;
    }
    for (const event of world.incidents) {
      if (valueComparison && (event.type.startsWith('priority') || event.parentId && priorityEvents.has(event.parentId)) && !priorityEvents.has(event.id)) {
        priorityEvents.set(event.id, { id:event.id, type:event.type, parentId:event.parentId, participants:[...event.participants] });
        const episode = event.participants.map(id=>activeSeats.get(id)).find(Boolean);
        if (episode && event.type.startsWith('priority')) episode.responded = true;
      }
      if (!event.countedLevel || event.special?.stage === 'omen') continue;
      const previous = events.get(event.id);
      const peak = Math.max(incidentLevel(event), event.countedLevel, previous?.peak ?? 0);
      const kind = event.special?.kind ?? event.type;
      if (event.status === 'active' && event.special?.stage === 'peak') {
        const signals = [...(kind === 'duel' || kind === 'brawl' ? [kind] : []), ...(peak === 5 ? ['lv5'] : [])];
        for (const signal of signals) if (!captures.has(signal)) {
          syncRunScore(profile, runId, journeyScore(world).score);
          departureCP += payDepartures();
          capture(seed, policy, signal, world, profile);
          captures.add(signal);
        }
      }
      if (previous && !event.special) continue;
      if (previous && previous.peak === peak && previous.result === event.special?.result && previous.intervention === event.interventionId) continue;
      events.set(event.id, {id:event.id, kind, time:event.time, peak, parent:event.parentId,
        intervention:event.interventionId, contestants:event.special?.contestants?.length,
        result:event.special?.result, special:!!event.special});
    }
  }
  departureCP += payDepartures();
  const result = journeyScore(world);
  const observed = [...events.values()];
  const specials = observed.filter(event => event.special);
  syncRiderActivity(profile, runId, world.riderActivity ?? {});
  const successful = settleRun(profile, runId, result.score, specials.map(event => event.kind));
  assert.ok(successful, 'リザルトを確定できなかった');
  const settlementReplay = settleRun(profile, runId, result.score);
  assert.ok(!settlementReplay, '決済が重複した');
  const {earnedCP, trainingCP, itemCP, used, trained} = profile.run!;
  const spentCP = trainingCP + itemCP;
  assert.equal(profile.cp, openingCP + earnedCP + departureCP - spentCP);
  const cpu = process.cpuUsage(beforeCPU);
  const totalCPU = Math.round((cpu.user + cpu.system) / 1000);
  const restoredWorld = restoreWorld(serializeWorld(world));
  const restoredProfile = restoreProfile(serializeProfile(profile));
  const replayedDepartureCP = restoredWorld && restoredProfile
    ? (economy as ValueEconomy).syncDepartureRewards?.(restoredProfile, runId, (restoredWorld as ValueWorld).departureRewards ?? []) ?? 0 : null;
  assert.equal(replayedDepartureCP, 0, '復元した終着結果への降車報酬を二重計上した');
  const payout = summarizeDepartures(departures(), valueRanks);
  assert.ok(profile.cp >= 0 && spentCP <= budget);
  return {
    seed, policy, variant, openingCP, formation:world.rosterSchedule??[], rideSeconds, ...result, opportunities, actions, maxCrowd, peakChecks,
    openingPassengers, addedBoardings:world.metrics.boarded, totalRiders:openingPassengers + world.metrics.boarded,
    alighted:world.metrics.alighted, blockedSeconds:world.metrics.blockedSeconds, processCpuMs:totalCPU,
    departureCP, payout, priority: summarizePriority(impression, priorityEvents, (world as ValueWorld).priorityObservations),
    midRunReplay,
    earnedCP, spentCP, trainingCP, itemCP, closingCP: profile.cp, used, trained: trained.length,
    roiScorePerCP: spentCP ? result.interventionScore / spentCP : null,
    duelCount: specials.filter(e => e.kind === 'duel').length,
    brawlCount: specials.filter(e => e.kind === 'brawl').length,
    naturalEvents: observed.filter(e => !e.intervention).length,
    attributedEvents: observed.filter(e => !!e.intervention).length,
    observedEvents: observed.length,
    firstEvent, firstCanFromEarningsAt, belowCanPriceAt, nextCanAfterDepletionAt,
    waitAfterDepletion: nextCanAfterDepletionAt === null ? null : nextCanAfterDepletionAt - belowCanPriceAt!,
    longestEventGap: Math.max(maxQuiet, world.time-lastEvent),
    longestSpecialGap: Math.max(maxSpecialQuiet, world.time-lastSpecial),
    eventInterval: result.troubles ? world.time / result.troubles : null,
    time: world.time, remaining: world.passengers.length, missed: world.metrics.missed,
    restart: !!restoredWorld && !!restoredProfile,
    replayedDepartureCP, settlementReplay, specialsObserved: specials,
  };
}

if(process.argv[2]==='--series'){
 const results:ReturnType<typeof run>[]=[];
 const betweenRuns: {id:string; level:number; cp:number; spentCP:number; atJourney:number}[] = [];
 const saved:Record<string,Profile>={};
 const variants = valueComparison ? ['context'] as const : ['unselected','auto','context'] as const;
 const sourceHashes = hashes();
 for(const variant of variants) {
  let profile=createProfile();
  for(const seed of ['commute-1','commute-2','phase31-holdout-64']){
   if(variant==='context'){
    const target=profile.roster.find(rider=>!rider.discount&&rider.training.level<4);
    if (valueComparison && results.length >= 2 && !profile.research.includes('advanced')) research(profile, 'advanced');
    if(target&&buyItem(profile,'manual').ok)useTrainingAid(profile,'manual',target.id);
    if (valueComparison && target) {
      const desiredLevel = results.length >= 2 ? 5 : 3;
      while (target.training.level < desiredLevel) {
        const before = profile.cp;
        const purchase = trainPassenger(profile, target, 'influence');
        if (!purchase.ok) break;
        betweenRuns.push({id:target.id,level:purchase.value.training.level,cp:profile.cp,spentCP:before-profile.cp,atJourney:results.length+1});
      }
    }
   }
   const row=run(seed,'F',profile,variant);
   results.push(row);
   console.log(JSON.stringify({...row,specialsObserved:row.specialsObserved.length}));
   assert.deepEqual(hashes(), sourceHashes, '計測中にソースが変わった');
   profile=restoreProfile(serializeProfile(profile))!;
  }
  saved[variant]=profile;
 }
 const output=process.env.TERRIF_MEASURE_OUTPUT??join(outputRoot,'series.json');
 mkdirSync(dirname(output),{recursive:true});
 writeFileSync(output,JSON.stringify({sourceHashes,results,betweenRuns,saved},null,2)+'\n');
 process.exit(0);
}
const selectedSeed = process.argv[2];
const selectedPolicy = process.argv[3] as Policy | undefined;
if (selectedPolicy && !policies.includes(selectedPolicy)) throw new Error('Unknown policy');
const selectedSeeds = selectedSeed ? [selectedSeed] : seeds;
const selectedPolicies = selectedPolicy ? [selectedPolicy] : valueComparison ? ['A','B','C','F'] as const : policies;
const label = [selectedSeed, selectedPolicy].filter(Boolean).join('-');
const path = process.env.TERRIF_MEASURE_OUTPUT ??
  (label ? `/tmp/terrif-${valueComparison?'value':'phase31'}-${label}.json` : join(outputRoot,'comparison.json'));
const sourceHashes = hashes();
const report = {
  sourceHashes, baseline: valueComparison ? '5c9b861' : 'docs/evidence/gameplay-phase3/comparison.json', selectedSeeds, selectedPolicies,
  intervalSeconds: interval, purchaseBudget: budget, strategies, rows: [] as ReturnType<typeof run>[],
  errors: [] as {seed:string;policy:Policy;message:string}[],
};
mkdirSync(dirname(path), {recursive: true});
for (const seed of selectedSeeds) for (const policy of selectedPolicies) {
  try {
    const row = run(seed, policy);
    report.rows.push(row);
    console.log(JSON.stringify({...row, specialsObserved: row.specialsObserved.length}));
  } catch (error) {
    const entry = {seed, policy, message: String(error)};
    report.errors.push(entry);
    console.error(entry);
  }
  assert.deepEqual(hashes(), sourceHashes, '計測中にソースが変わったため、この先の結果を混在させない');
  writeFileSync(path, JSON.stringify(report, null, 2)+'\n');
}
if (report.errors.length) process.exitCode = 1;
