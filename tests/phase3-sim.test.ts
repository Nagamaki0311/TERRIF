import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyItem, createWorld, previewItem, recordRiderBoarded, removeItem, restoreWorld, serializeWorld, tick, type Incident} from '../src/sim.ts';
import {buyItem, createProfile, restoreProfile, serializeProfile, startRun, useItem, refundItem} from '../src/economy.ts';

test('item preview is pure and placed items roundtrip; paused management removes once',()=>{
 const world=createWorld('item-floor');
 const before=serializeWorld(world);
 assert.equal(previewItem(world,'bottle',{x:0,z:1.4}).applied,false);
 assert.equal(previewItem(world,'bottle',{x:0,z:0}).applied,true);
 assert.equal(serializeWorld(world),before);
 assert.equal(applyItem(world,'bottle',{x:0,z:0}).applied,true);
 assert.ok(world.items?.length===1);
 const saved=serializeWorld(world);
 assert.equal(serializeWorld(restoreWorld(saved)!),saved);
 world.paused=true;
 const id=world.items![0].id;
 assert.ok(removeItem(world,id));
 assert.ok(!removeItem(world,id));
 assert.equal(world.metrics.itemsCleared,1);
});

test('a persisted rider recurs as one specific identity independent of appearance',()=>{
 const source=createWorld('identity-source').passengers[0];
 const world=createWorld('identity-target',[{
  id:'rider-1',kind:source.kind,age:source.age,appearance:source.appearance,
  training:{level:3,traits:{temper:1,influence:1}},
 }]);
 const recurring=world.passengers.filter(p=>p.profileId==='rider-1');
 assert.equal(recurring.length,1);
 assert.deepEqual(recurring[0].training,{level:3,traits:{temper:1,influence:1}});
 assert.ok(restoreWorld(serializeWorld(world)));
 recurring[0].training!.traits.temper=4;
 assert.equal(restoreWorld(serializeWorld(world)),null);
});

test('hold advances simulation time with a bounded dispatch delay and shake cannot start at a station',()=>{
 const world=createWorld('hold-bounds');
 assert.equal(applyItem(world,'shake',{x:0,z:0}).applied,false);
 world.phase='running'; world.time=100;world.step=1000;world.boardingRemaining=0;
 assert.ok(applyItem(world,'hold',{x:0,z:0}).applied);
 assert.equal(world.delay,20);
 tick(world,1);
 assert.equal(world.time,101);
 assert.equal(world.phase,'running');
 assert.ok(restoreWorld(serializeWorld(world)));
 world.delay=280;world.nextInterventionAt=world.time;
 assert.equal(previewItem(world,'hold',{x:0,z:0}).applied,false);
});

test('actual conflict advances from omen and away from missing contestants, never holding exit intentions',()=>{
 const world=createWorld('comic-conflict');
 Object.assign(world,{phase:'running',time:102,step:1020,boardingRemaining:0});
 world.seats.forEach(seat=>{seat.occupantId=null;seat.reservedBy=null;seat.reservedUntil=0;});
 world.passengers=world.passengers.slice(0,4);
 for(const [index,p] of world.passengers.entries()){
   Object.assign(p,{x:index*.58,z:0,seatId:null,targetSeatId:null,goal:null,path:[],
    intent:'stand',state:'standing',activity:'phone',activityUntil:200,
    stress:95,fatigue:8,patience:.3,nextDecision:200,lastIncident:102});
 }
 const [first,second]=world.passengers;
 first.profileId = 'rider-1';
 first.training = {level: 2, traits: {thickSkin: 1}};
 recordRiderBoarded(world, first.profileId);
 const parent:Incident={
  id:'e0',type:'complaint',title:'不満の声',detail:'声が重なる',time:101,until:120,
  point:{x:first.x,z:first.z},participants:[first.id,second.id],sourceRefs:['T338'],status:'active',parentId:null,
 };
 world.incidents=[parent];world.nextIncidentId=1;world.metrics.incidents=1;
 for(let step=0;step<14;step++)tick(world,1);
 const duel=world.incidents.find(e=>e.special?.kind==='duel');
 assert.ok(duel?.special);
 assert.deepEqual(duel.special.contestants,[first.id,second.id]);
 assert.equal(duel.parentId,parent.id);
 assert.ok(duel.special.stage!=='omen');
 assert.ok(first.fatigue>9);
 assert.equal(world.incidents.some(e=>e.special?.kind==='brawl'),false);
 second.intent='exit';
 for(let step=0;step<4;step++)tick(world,1);
 assert.equal(duel.status,'resolved');
 assert.equal(second.intent,'exit');
 assert.equal(duel.special.result,'dispersed');
 assert.equal(world.riderActivity?.['rider-1'].duels, 1);
 const restored = restoreWorld(serializeWorld(world));
 assert.ok(restored);
 tick(restored, 1);
 assert.equal(restored.riderActivity?.['rider-1'].duels, 1);
});


test('invalid placement preserves a purchased item across reload, and consuming and recovering replay only once', () => {
  let world = createWorld('item-floor');
  let profile = createProfile();
  startRun(profile);
  assert.ok(buyItem(profile, 'bottle').ok);
  const balance = profile.cp;
  assert.equal(useItem(profile, 'bottle', () => applyItem(world, 'bottle', {x:0,z:1.4})).ok, false);
  assert.equal(profile.inventory.bottle, 1);
  assert.equal(profile.cp, balance);
  assert.ok(useItem(profile, 'bottle', () => applyItem(world, 'bottle', {x:0,z:0})).ok);

  const data = JSON.stringify({world:serializeWorld(world), profile:serializeProfile(profile)});
  const stored = JSON.parse(data);
  world = restoreWorld(stored.world)!;
  profile = restoreProfile(stored.profile)!;
  assert.ok(world && profile);
  assert.equal(profile.inventory.bottle, 0);
  assert.equal(profile.run?.used.bottle, 1);
  assert.equal(profile.cp, balance);
  assert.equal(world.items?.length, 1);
  assert.equal(useItem(profile, 'bottle', () => applyItem(world, 'bottle', {x:1,z:0})).ok, false);
  world.paused = true;
  const id = world.items![0].id;
  assert.ok(refundItem(profile, 'bottle', () => removeItem(world, id)).ok);
  assert.equal(refundItem(profile, 'bottle', () => removeItem(world, id)).ok, false);
  assert.equal(profile.inventory.bottle, 1);
  assert.equal(world.items?.length, 0);
});

test('saved pending crowds have a corresponding active item and item numbering cannot roll back', () => {
  const world = createWorld('pending-crowd');
  Object.assign(world, {phase:'running', time:100, step:1000, boardingRemaining:0});
  assert.ok(applyItem(world, 'crowd', {x:0,z:0}).applied);
  assert.ok(restoreWorld(serializeWorld(world)));
  const valid = serializeWorld(world);
  world.items = [];
  assert.ok(!restoreWorld(serializeWorld(world)), 'must reject a pending crowd with no active item');
  const restored = restoreWorld(valid)!;
  restored.nextItemId = 0;
  assert.equal(restoreWorld(serializeWorld(restored)), null);
});

test('a finished item cannot be assigned a reused ID while its recorded effect survives', () => {
  const world = createWorld('expired-identity');
  Object.assign(world, {phase:'running', time:100, step:1000, boardingRemaining:0});
  assert.ok(applyItem(world, 'hold', {x:0,z:0}).applied);
  for (let i=0;i<21;i++) tick(world,1);
  assert.equal(world.items?.length, 0);
  assert.ok(restoreWorld(serializeWorld(world)));
  world.nextItemId = 0;
  assert.equal(restoreWorld(serializeWorld(world)), null);
});


test('influence training makes an existing complaint reach a more distant rider', () => {
  const original = createWorld('training-voice');
  Object.assign(original, {phase:'running', time:102, step:1020, boardingRemaining:0});
  for (const seat of original.seats) Object.assign(seat, {occupantId:null, reservedBy:null, reservedUntil:0});
  original.passengers = original.passengers.slice(0, 2);
  const [speaker, listener] = original.passengers;
  for (const [index, person] of original.passengers.entries()) {
    Object.assign(person, {x:index * 2.7, z:0, seatId:null, targetSeatId:null, goal:null, path:[],
      intent:'stand', state:'standing', activity:'idle', activityUntil:200, patience:.6, nextDecision:200});
  }
  original.incidents = [{
    id:'e0', type:'complaint', title:'不満の声', detail:'声が届く', time:101, until:116,
    point:{x:0, z:0}, participants:[speaker.id], sourceRefs:['T338'], status:'active', parentId:null,
  }];
  original.nextIncidentId = original.metrics.incidents = 1;
  const trained = structuredClone(original);
  trained.passengers[0].training = {level:2, traits:{influence:1}};
  tick(original, 1);
  tick(trained, 1);
  assert.ok(!original.incidents[0].affectedIds?.includes(listener.id));
  assert.ok(trained.incidents[0].affectedIds?.includes(listener.id));
});

test('selected riders board the scheduled station, retain their destination, and cannot board twice',()=>{
 const template=createWorld('scheduled-source').passengers[0];
 const rider={id:'rider-1',kind:template.kind,age:template.age,appearance:template.appearance,training:{level:2,traits:{temper:1}}};
 const world=createWorld('scheduled-run',[{rider,board:1,alight:3}]);
 assert.ok(!world.passengers.some(p=>p.profileId===rider.id));
 assert.equal(world.rosterSchedule?.[0].status,'scheduled');
 Object.assign(world,{time:510,step:5100,stationIndex:1,phase:'boarding',stopStartedAt:510,boardingRemaining:10,nextBoardingAt:510});
 for(let i=0;i<8&&!world.passengers.some(p=>p.profileId===rider.id);i++)tick(world,1);
 const p=world.passengers.find(p=>p.profileId===rider.id);
 assert.equal(p?.destination,3);
 assert.equal(p?.boardedAt,1);
 assert.equal(world.rosterSchedule?.[0].status,'boarded');
 assert.ok(restoreWorld(serializeWorld(world)));
 world.passengers=world.passengers.filter(other=>other!==p);
 for(let i=0;i<9;i++)tick(world,1);
 assert.ok(!world.passengers.some(other=>other.profileId===rider.id));
});

test('formation rider drink is temporary, and recoverable items return exactly once when the trip finishes',()=>{
 const template=createWorld('awaken-source').passengers[0];
 const rider={id:'rider-1',kind:template.kind,age:template.age,appearance:template.appearance,training:{level:2,traits:{influence:1}}};
 const world=createWorld('item-floor',[rider]);
 const riderInWorld=world.passengers.find(person=>person.profileId===rider.id)!;
 assert.ok(applyItem(world,'drink',riderInWorld,riderInWorld.id).applied);
 assert.ok(!applyItem(world,'drink',riderInWorld,riderInWorld.id).applied);
 assert.equal(riderInWorld.awakened,true);
 assert.equal(restoreWorld(serializeWorld(world))?.passengers.find(person=>person.profileId===rider.id)?.awakened,true);
 Object.assign(world,{time:world.duration+299.9,step:(world.duration+300)*10-1,stationIndex:6,phase:'boarding',stopStartedAt:world.duration+290,boardingRemaining:0});
 assert.ok(applyItem(world,'bottle',{x:0,z:0}).applied);
 tick(world,.1);
 assert.equal(world.phase,'finished');
 assert.equal(riderInWorld.awakened,undefined);
 assert.equal(world.recoveredItems?.length,1);
 assert.ok(restoreWorld(serializeWorld(world)));
 tick(world,1);
 assert.equal(world.recoveredItems?.length,1);
});

test('legacy can preserves its historical item ID and recovers a bottle after expiration', () => {
  const world = createWorld('legacy-active-can');
  Object.assign(world, {phase: 'running', time: 100, step: 1000, boardingRemaining: 0, nextItemId: 1});
  world.items = [{id: 'i0-can', kind: 'can', x: 9, z: 0, startsAt: 75, expiresAt: 101}];
  const resumed = restoreWorld(serializeWorld(world));
  assert.ok(resumed);
  tick(resumed, 1);
  assert.deepEqual(resumed.recoveredItems, [{id: 'i0-can', kind: 'bottle'}]);
  assert.ok(restoreWorld(serializeWorld(resumed)));
  tick(resumed, 1);
  assert.deepEqual(resumed.recoveredItems, [{id: 'i0-can', kind: 'bottle'}]);
});
