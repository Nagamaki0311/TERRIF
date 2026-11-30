import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serializeWorld } from '../src/sim.ts';
import { SceneAnimation, parseSceneAtlas, atlasFrame } from '../src/scene-animation.ts';

test('visual poses quantize four model directions without changing the world and restore seated actors already settled', () => {
  const world = createWorld('visual-state');
  const before = serializeWorld(world);
  const animation = new SceneAnimation();
  for (const person of world.passengers) animation.update(person, false, 0, true, false);
  assert.equal(serializeWorld(world), before);
  for (const person of world.passengers.filter(p => p.state === 'seated')) {
    const pose = animation.get(person.id)!;
    assert.equal(pose.seated, 1); assert.equal(pose.transitioning, false);
    assert.equal(pose.direction, person.z > 0 ? 'north' : 'south');
  }
  const person = structuredClone(world.passengers[0]); person.state = 'standing'; person.activity = 'idle';
  for (const [facing, direction] of [[0, 'south'], [Math.PI / 2, 'east'], [Math.PI, 'north'], [-Math.PI / 2, 'west']] as const) {
    person.facing = facing;
    assert.equal(animation.update(person, false, 0, false, false).direction, direction);
  }
  animation.retain(new Set());
  assert.equal(animation.get(person.id), undefined);
});

test('sit to exit interruption preserves the current pose, pause preserves the exact frame, and reduced motion settles immediately', () => {
  const person = structuredClone(createWorld('interrupt').passengers[0]);
  person.state = 'standing'; person.activity = 'idle';
  const animation = new SceneAnimation(); animation.update(person, false, 0, false, false);
  person.state = 'seated'; animation.update(person, false, 0, false, false);
  animation.update(person, false, .1, false, false);
  const stopped = structuredClone(animation.get(person.id)!);
  assert.ok(stopped.seated > 0 && stopped.seated < 1);
  for (let i = 0; i < 20; i++) animation.update(person, false, .1, true, false);
  assert.deepEqual(animation.get(person.id), stopped);
  person.state = 'exiting';
  assert.equal(animation.update(person, true, 0, false, false).seated, stopped.seated);
  for (let i = 0; i < 5; i++) animation.update(person, true, .1, false, false);
  assert.equal(animation.get(person.id)!.seated, 0);
  assert.equal(animation.get(person.id)!.motion, 'walk');
  person.state = 'seated';
  const reduced = animation.update(person, false, .1, false, true);
  assert.equal(reduced.seated, 1); assert.equal(reduced.transitioning, false);
});

test('walking animation uses elapsed seconds with per-person phase rather than the number of rendered frames', () => {
  const person = structuredClone(createWorld('cadence').passengers[0]); person.state = 'walking'; person.activity = 'idle';
  const a = new SceneAnimation(), b = new SceneAnimation();
  a.update(person, true, 0, false, false); b.update(person, true, 0, false, false);
  for (let i = 0; i < 30; i++) a.update(person, true, 1 / 30, false, false);
  for (let i = 0; i < 60; i++) b.update(person, true, 1 / 60, false, false);
  assert.ok(Math.abs(a.get(person.id)!.seconds - b.get(person.id)!.seconds) < 1e-9);
  const other = structuredClone(person); other.id += '-other';
  assert.notEqual(a.update(other, true, 0, false, false).phase, a.get(person.id)!.phase);
});

const metadata = () => ({ version: 1, image: 'test-only.png', width: 4, height: 2,
  frames: [{ id: 'a', x: 0, y: 0, width: 2, height: 2, pivotX: 1, pivotY: 2, duration: 100 },
    { id: 'b', x: 2, y: 0, width: 2, height: 2, pivotX: 1, pivotY: 2, duration: 200 }],
  animations: [{ id: 'walk', kind: 'generic', direction: 'south', motion: 'walk', frames: ['a', 'b'], loop: true,
    layer: 'body', subjects: 1, includesSeat: false, includesLuggage: false }] });

test('atlas validation enforces aligned frames and samples authored durations without requiring any artwork', () => {
  const atlas = parseSceneAtlas(metadata()); assert.ok(atlas);
  const clip = atlas.animations[0];
  assert.equal(atlasFrame(atlas, clip, .05).id, 'a');
  assert.equal(atlasFrame(atlas, clip, .15).id, 'b');
  assert.equal(atlasFrame(atlas, clip, .35).id, 'a');
  clip.loop = false;
  assert.equal(atlasFrame(atlas, clip, 100).id, 'b');
  const unaligned = metadata(); unaligned.frames[1].pivotX = 2;
  assert.equal(parseSceneAtlas(unaligned), null);
  const outside = metadata(); outside.frames[1].width = 4;
  assert.equal(parseSceneAtlas(outside), null);
  const missing = metadata(); missing.animations[0].frames = ['absent'];
  assert.equal(parseSceneAtlas(missing), null);
  assert.equal(parseSceneAtlas(null), null);
});
