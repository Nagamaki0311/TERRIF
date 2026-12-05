import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, passengerValue, restoreWorld, serializeWorld, tick, type World } from '../src/sim.ts';

function quietRiders(seed: string, count: number): World {
  const world = createWorld(seed);
  Object.assign(world, {phase:'running',time:100,step:1000,boardingRemaining:0});
  for (const seat of world.seats) {
    seat.occupantId = seat.reservedBy = null;
    seat.reservedUntil = 0;
  }
  world.passengers = world.passengers.slice(0,count);
  for (const [index,p] of world.passengers.entries()) {
    Object.assign(p,{x:index*2,z:0,seatId:null,targetSeatId:null,goal:null,path:[],luggage:false,bagMode:'none',
      intent:'stand',state:'standing',activity:'idle',activityUntil:2000,patience:.6,nextDecision:2000,lastIncident:-100,
      stress:0,personalSpace:.6,destination:6});
  }
  return world;
}

test('value grows through recorded causal participation and stops re-adding at the same level', () => {
  const world = quietRiders('value-roles',5);
  const [speaker, participant, contextual, responder, distant] = world.passengers;
  participant.x = .56;
  contextual.x = 1.15;
  responder.x = 1.88;
  distant.x = 9;
  // This is an active ordinary event as stored by incident(). The third rider
  // is merely contextual; only the second rider is explicitly direct.
  world.incidents = [{
    id:'e0',type:'complaint',time:100,until:115,title:'声',detail:'声に反応',
    point:{x:0,z:0},participants:[speaker.id,participant.id,contextual.id],
    affectedIds:[speaker.id,participant.id,contextual.id],parentId:null,sourceRefs:['T338'],status:'active',
    valueCredit:{[speaker.id]:{role:'origin',paid:0},[participant.id]:{role:'direct',paid:0}},
  }];
  world.nextIncidentId = world.metrics.incidents = 1;
  tick(world,1);
  assert.ok(passengerValue(speaker).origin > passengerValue(participant).direct);
  assert.ok(passengerValue(participant).direct > passengerValue(responder).spread);
  assert.ok(passengerValue(responder).spread > 0);
  assert.equal(passengerValue(contextual).activity,0);
  assert.equal(passengerValue(distant).activity,0);
  const expected = world.passengers.map(passengerValue);
  const restored = restoreWorld(serializeWorld(world));
  assert.ok(restored);
  tick(restored,1);
  assert.deepEqual(restored.passengers.map(passengerValue),expected);
});

test('only crossing an open station threshold records CP, with immutable value and legacy-safe saves', () => {
  const world = quietRiders('value-alight',1);
  const [rider] = world.passengers;
  Object.assign(world,{phase:'boarding',time:510,step:5100,stationIndex:1,stopStartedAt:510,nextBoardingAt:900});
  Object.assign(rider,{x:-3,z:-1.94,state:'exiting',intent:'exit',destination:1,nextDecision:900,goal:{x:-3,z:-2.22},path:[{x:-3,z:-2.22}],
    profileId:'rider-1',training:{level:2,traits:{influence:1}},valueActivity:{origin:23,direct:8,spread:5}});
  const expected = passengerValue(rider);
  assert.ok(expected.training > 0 && expected.reward > 1);
  assert.equal(world.departureRewards,undefined);
  tick(world,1);
  assert.equal(world.passengers.length,0);
  assert.equal(world.metrics.alighted,1);
  const [reward] = world.departureRewards ?? [];
  assert.equal(reward.passengerId,rider.id);
  assert.equal(reward.profileId,rider.profileId);
  assert.equal(reward.station,1);
  assert.equal(reward.reward,expected.reward);
  assert.equal(reward.activity,expected.activity);
  const restored = restoreWorld(serializeWorld(world));
  assert.ok(restored);
  tick(restored,1);
  assert.deepEqual(restored.departureRewards,[reward]);
  restored.departureRewards![0].reward++;
  assert.equal(restoreWorld(serializeWorld(restored)),null);
  // Existing alighted riders in historical saves did not receive this CP.
  delete restored.departureRewards;
  delete restored.boardingPlan;
  assert.ok(restoreWorld(serializeWorld(restored)));
});

function priorityFixture(age:number, variant:'need'|'normal'|'seated-need'): World {
  const world = quietRiders('priority-context',4);
  const [rider, observer, need, comment] = world.passengers;
  const seat = world.seats.find(value=>value.priority && value.z<0)!;
  seat.occupantId = rider.id;
  Object.assign(rider,{x:seat.x,z:seat.z,seatId:seat.id,state:'seated',intent:'seat',age,
    kind:age < 30 ? '若人' : age < 60 ? '働人' : '老人',fatigue:variant==='seated-need'?80:15});
  Object.assign(observer,{x:seat.x+.54,z:-.35,patience:.92,sociability:.5});
  Object.assign(need,{x:seat.x+1.4,z:-.41,age:variant==='normal'?40:70,kind:variant==='normal'?'働人':'老人',
    fatigue:variant==='normal'?18:83});
  Object.assign(comment,{x:seat.x+.3,z:.38,stress:85,patience:.35});
  return world;
}

test('priority age/context produces a bounded linked response, while a rider who needs the seat is not singled out', () => {
  const w = priorityFixture(20,'need');
  for(let i=0;i<16;i++) tick(w,1);
  const look = w.incidents.filter(event=>event.type==='priority-look');
  const remark = w.incidents.filter(event=>event.type==='priority-remark');
  assert.equal(look.length,1);
  assert.equal(remark.length,1);
  assert.equal(remark[0].parentId,look[0].id);
  assert.deepEqual(w.priorityObservations?.['young:need:seated-no-need'],{exposures:1,looks:1,remarks:1});
  assert.ok(restoreWorld(serializeWorld(w)));
  for(const [age,variant] of [[20,'normal'],[20,'seated-need'],[70,'need']] as const){
    const other=priorityFixture(age,variant);
    for(let i=0;i<16;i++)tick(other,1);
    assert.ok(!other.incidents.some(e=>e.type==='priority-remark'));
    if(age===70) assert.ok(!other.incidents.some(e=>e.type==='priority-look'));
  }
});
