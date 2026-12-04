import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CartoonTrack, usesCartoonSound, type CartoonBeat } from '../src/cartoon.ts';
import { createWorld, type Incident, type Passenger } from '../src/sim.ts';

function event(id: string, type: string, p: Passenger, t: number, options: Partial<Incident> = {}): Incident {
  return {id,type,title:'出来事',detail:'',time:t,until:t+10,point:{x:p.x,z:p.z},participants:[p.id],
    sourceRefs:[],status:'active',parentId:null,...options};
}

test('linked marks are fired in causal order at 4×, without creating or mutating events', () => {
  const world = createWorld('pixel-causality');
  const track = new CartoonTrack(), cues: CartoonBeat[] = [];
  const [p, q] = world.passengers;
  world.time = 20;
  track.update(world, 0, 4, false);
  world.incidents.push(event('e100','prop-block',p,world.time),
    event('e101','complaint',q,world.time,{parentId:'e100'}));
  const snapshot = JSON.stringify(world);
  const frame = (elapsed: number) => track.update(world, elapsed, 4, false, beat => cues.push(beat));
  frame(.016);
  assert.deepEqual(cues, ['impact']);
  assert.deepEqual(track.frames(false).map(shot => shot.mark), ['hit']);
  frame(.07);
  assert.deepEqual(cues, ['impact'], 'maintains a readable interval at 4×');
  frame(.07);
  assert.deepEqual(cues, ['impact','steam']);
  assert.deepEqual(track.frames(false).map(shot => shot.mark), ['hit','anger']);
  assert.equal(JSON.stringify(world), snapshot);
});

test('restored pause skips stale contacts, and a genuine resolving contest gives one conclusion', () => {
  const world = createWorld('pixel-cinema-resume');
  const [first, second, third] = world.passengers;
  world.time = 100;
  world.paused = true;
  const brawl = event('e2','special:brawl',first,96, {
    participants: [first.id, second.id, third.id],
    special:{kind:'brawl',stage:'peak',roles:{},nextAt:101,expiresAt:105,steps:3,origin:{},
      evidence:3,contestants:[first.id,second.id,third.id]},
  });
  world.incidents.push(event('e1','blocked',third,95), brawl);
  const track = new CartoonTrack(), cues: CartoonBeat[] = [];
  const frame = (elapsed: number) => track.update(world, elapsed, 1, false, beat => cues.push(beat));
  frame(.5);
  assert.deepEqual(cues, []);
  world.paused = false;
  frame(.016);
  assert.deepEqual(cues, ['burst'], 'resumes the real peak, not a historical ordinary impact');
  frame(.13);
  assert.deepEqual(cues, ['burst','scuffle']);
  world.paused = true;
  const before = track.frames(false);
  frame(10);
  assert.deepEqual(track.frames(false),before);
  world.paused = false;
  brawl.status = 'resolved';
  brawl.special!.stage = 'settling';
  frame(.1);
  frame(.1);
  frame(.1);
  assert.equal(cues.filter(cue => cue === 'resolve').length,1);
  assert.ok(track.frames(false).some(shot => shot.mark === 'tired'));
});

test('reduced motion renders held frames without motion bursts or sound', () => {
  const world = createWorld('pixel-reduced');
  const track = new CartoonTrack(), cues: CartoonBeat[] = [];
  track.update(world, .01, 4, true);
  const hit = event('e3','bag-touch',world.passengers[0],world.time);
  world.incidents.push(hit);
  track.update(world, .03, 4, true, beat => cues.push(beat));
  assert.ok(usesCartoonSound(hit));
  assert.deepEqual(track.frames(true).map(shot => [shot.mark,shot.frame]),[['hit',2]]);
  track.update(world, .1, 4, true, beat => cues.push(beat));
  assert.deepEqual(track.frames(true).map(shot => [shot.mark,shot.frame]),[['hit',2]]);
  assert.deepEqual(cues, []);
});
