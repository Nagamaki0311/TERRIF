import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyItem, createWorld, previewItem, removeItem, restoreWorld, serializeWorld, tick, type Incident} from '../src/sim.ts';
import {buyItem, createProfile, restoreProfile, serializeProfile, startRun, useItem, refundItem} from '../src/economy.ts';

test('item preview is pure and placed items roundtrip; paused management removes once',()=>{
 const world=createWorld('item-floor');
 const before=serializeWorld(world);
 assert.equal(previewItem(world,'can',{x:0,z:1.4}).applied,false);
 assert.equal(previewItem(world,'can',{x:0,z:0}).applied,true);
 assert.equal(serializeWorld(world),before);
 assert.equal(applyItem(world,'can',{x:0,z:0}).applied,true);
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
 assert.ok(restoreWorld(serializeWorld(world)));
});


test('invalid placement preserves a purchased item across reload, and consuming and recovering replay only once', () => {
  let world = createWorld('item-floor');
  let profile = createProfile();
  startRun(profile);
  assert.ok(buyItem(profile, 'marker').ok);
  const balance = profile.cp;
  assert.equal(useItem(profile, 'marker', () => applyItem(world, 'marker', {x:0,z:1.4})).ok, false);
  assert.equal(profile.inventory.marker, 1);
  assert.equal(profile.cp, balance);
  assert.ok(useItem(profile, 'marker', () => applyItem(world, 'marker', {x:0,z:0})).ok);

  const data = JSON.stringify({world:serializeWorld(world), profile:serializeProfile(profile)});
  const stored = JSON.parse(data);
  world = restoreWorld(stored.world)!;
  profile = restoreProfile(stored.profile)!;
  assert.ok(world && profile);
  assert.equal(profile.inventory.marker, 0);
  assert.equal(profile.run?.used.marker, 1);
  assert.equal(profile.cp, balance);
  assert.equal(world.items?.length, 1);
  assert.equal(useItem(profile, 'marker', () => applyItem(world, 'marker', {x:1,z:0})).ok, false);
  world.paused = true;
  const id = world.items![0].id;
  assert.ok(refundItem(profile, 'marker', () => removeItem(world, id)).ok);
  assert.equal(refundItem(profile, 'marker', () => removeItem(world, id)).ok, false);
  assert.equal(profile.inventory.marker, 1);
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
