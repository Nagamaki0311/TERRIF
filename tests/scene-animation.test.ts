import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serializeWorld } from '../src/sim.ts';
import { SceneAnimation, headTurnToward, parseSceneAtlas, atlasFrame } from '../src/scene-animation.ts';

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
  const person = structuredClone(world.passengers[0]); person.id += '-standing'; person.state = 'standing'; person.activity = 'idle';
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

test('atlas accepts explicit source pixel scale and anchors, rejects nonfinite or excessive transforms', () => {
  const source = metadata();
  Object.assign(source.animations[0], { renderScale: .65, offsetX: -3, offsetY: 2 });
  assert.ok(parseSceneAtlas(source));
  for (const transform of [{ renderScale: 0 }, { renderScale: Infinity }, { renderScale: 5 }, { offsetX: NaN }, { offsetY: 1025 }]) {
    const invalid = metadata(); Object.assign(invalid.animations[0], transform);
    assert.equal(parseSceneAtlas(invalid), null);
  }
});

test('authored real source pack validates and preserves one-person clips with explicit native scale', async () => {
  const { readFile } = await import('node:fs/promises');
  const atlas = parseSceneAtlas(JSON.parse(await readFile(new URL('../public/art/passengers/atlas.json', import.meta.url), 'utf8')));
  assert.ok(atlas);
  for (const direction of ['north', 'east', 'south', 'west']) {
    assert.ok(atlas.animations.some(clip => clip.kind === '働人' && clip.direction === direction && clip.motion === 'idle' && clip.layer === 'body'));
  }
  assert.ok(atlas.animations.some(clip => clip.kind === 'seat'));
  for (const clip of atlas.animations.filter(clip => clip.layer === 'body')) {
    assert.equal(clip.subjects, 1); assert.equal(clip.includesSeat, false);
    assert.ok(clip.renderScale! > 0 && clip.renderScale! <= 2);
  }
});

test('visual playback rate advances authored motion time without consuming world state', () => {
  const world = createWorld('visual-speed');
  const person = world.passengers.find(p => p.state !== 'seated')!;
  const saved = serializeWorld(world);
  const normal = new SceneAnimation(), fast = new SceneAnimation();
  normal.update(person, true, 0, false, false); fast.update(person, true, 0, false, false);
  for (let i = 0; i < 10; i++) {
    normal.update(person, true, .05, false, false);
    fast.update(person, true, .2, false, false);
  }
  assert.ok(Math.abs(fast.get(person.id)!.seconds - normal.get(person.id)!.seconds * 4) < 1e-8);
  assert.equal(serializeWorld(world), saved);
});

test('measured native wall aperture maps to the fixed wall plane at waist height for end and middle bays', async () => {
  const { surfaceTransform } = await import('../src/scene-animation.ts');
  const project = (x: number, z: number, h: number) => [Math.round((x + z) * 30), Math.round((x - z) * 13 - h * 27)] as [number, number];
  const source = { origin: [18, 18], horizontal: [67, 26], vertical: [0, 51] } as const;
  for (const [centre, half] of [[-11.3, .5], [0, 1.9], [11.3, .5]]) {
    const top = project(centre - half, 1.89, 2.58), right = project(centre + half, 1.89, 2.58), bottom = project(centre - half, 1.89, 1.18);
    const matrix = surfaceTransform({ origin: [...source.origin], horizontal: [...source.horizontal], vertical: [...source.vertical] }, {
      origin: top, horizontal: [right[0] - top[0], right[1] - top[1]], vertical: [bottom[0] - top[0], bottom[1] - top[1]],
    });
    const map = (x: number, y: number) => [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]];
    for (const [point, expected] of [[map(18, 18), top], [map(85, 44), right], [map(18, 69), bottom], [map(85, 95), project(centre + half, 1.89, 1.18)]]) {
      assert.ok(point.every((n, index) => Math.abs(n - expected[index]) < 1e-8));
    }
  }
});

test('surface metadata rejects degenerate or nonfinite measured bases', () => {
  for (const plane of [
    { origin: [0, 0], horizontal: [1, 1], vertical: [2, 2] },
    { origin: [NaN, 0], horizontal: [1, 0], vertical: [0, 1] },
    { origin: [0, 0], horizontal: [1], vertical: [0, 1] },
  ]) {
    const invalid = metadata(); Object.assign(invalid.animations[0], { wallPlane: plane });
    assert.equal(parseSceneAtlas(invalid), null);
  }
  const valid = metadata(); Object.assign(valid.animations[0], { wallPlane: { origin: [0, 0], horizontal: [1, .4], vertical: [0, 1] } });
  assert.ok(parseSceneAtlas(valid));
});


test('rising retains the seated aisle direction until the torso clears the bench', () => {
  const person = structuredClone(createWorld('rising-direction').passengers[0]);
  person.state = 'seated'; person.z = -1.44;
  const animation = new SceneAnimation();
  assert.equal(animation.update(person, false, 0, false, false).direction, 'south');
  person.state = 'standing'; person.facing = Math.PI / 2;
  assert.equal(animation.update(person, false, .1, false, false).direction, 'south');
  assert.equal(animation.update(person, false, .1, true, false).direction, 'south');
  assert.equal(animation.update(person, false, .3, false, false).direction, 'east');
});

test('body clip selection keeps exact source kind/style for missing seated actions and baked luggage', async () => {
  const { passengerClip } = await import('../src/scene-animation.ts');
  const { readFile } = await import('node:fs/promises');
  const atlas = parseSceneAtlas(JSON.parse(await readFile(new URL('../public/art/passengers/atlas.json', import.meta.url), 'utf8')))!;
  const person = structuredClone(createWorld('identity-clips').passengers[0]);
  person.kind = '働人'; person.appearance.style = 0; person.state = 'seated'; person.z = -1.44;
  const pose = new SceneAnimation().update(person, false, 0, false, false);
  assert.equal(passengerClip(atlas, person, pose, 'body')?.variant, '0');
  person.appearance.style = 1;
  assert.equal(passengerClip(atlas, person, pose, 'body'), undefined);
  const wrongIdentity = structuredClone(atlas.animations.find(clip => clip.id === 'business-seated-idle-south')!);
  wrongIdentity.kind = 'generic'; wrongIdentity.variant = '1';
  assert.equal(passengerClip({ ...atlas, animations: [wrongIdentity] }, person, pose, 'body'), undefined);
  person.state = 'standing'; person.luggage = false; person.bagMode = 'none';
  const standing = new SceneAnimation().update(person, false, 0, false, false);
  const own = structuredClone(atlas.animations.find(clip => clip.kind === '働人' && clip.variant === '1' && clip.direction === standing.direction && clip.motion === 'idle')!);
  own.includesLuggage = true;
  assert.equal(passengerClip({ ...atlas, animations: [wrongIdentity, own] }, person, standing, 'body'), own);
  // Source-baked bags are retained and reported, never exchanged for a bagless different person.
  own.variant = '2';
  assert.equal(passengerClip({ ...atlas, animations: [own] }, person, standing, 'body'), undefined);
});

test('render profiles keep one uniform identity scale through seated and standing source clips without rewriting metadata', async () => {
  const { passengerScale } = await import('../src/scene-animation.ts');
  const { readFile } = await import('node:fs/promises');
  const atlas = parseSceneAtlas(JSON.parse(await readFile(new URL('../public/art/passengers/atlas.json', import.meta.url), 'utf8')))!;
  const before = JSON.stringify(atlas);
  const scales = new Map<string, number>();
  for (const clip of atlas.animations.filter(clip => clip.layer === 'body')) {
    const identity = `${clip.kind}/${clip.variant}`;
    const scale = passengerScale(atlas, clip);
    if (scales.has(identity)) assert.equal(scale, scales.get(identity));
    scales.set(identity, scale);
  }
  assert.equal(scales.size, 20);
  assert.equal(JSON.stringify(atlas), before);
});

test('bench artwork grouping retains all 38 independent seats and splits door gaps and priority changes', async () => {
  const { seatRuns } = await import('../src/scene-animation.ts');
  const world = createWorld('bench-runs');
  const before = serializeWorld(world);
  const runs = seatRuns(world.seats);
  assert.equal(runs.flat().length, 38);
  assert.equal(new Set(runs.flat().map(seat => seat.id)).size, 38);
  assert.deepEqual(runs.map(run => run.length), [2, 5, 5, 5, 2, 2, 5, 5, 5, 2]);
  for (const run of runs) for (let i = 1; i < run.length; i++) {
    assert.ok(Math.abs(run[i].x - run[i - 1].x - .8) < .01);
    assert.equal(run[i].z, run[0].z); assert.equal(run[i].priority, run[0].priority);
  }
  assert.equal(serializeWorld(world), before);
});

test('head turns toward cue targets without rotating the seated body', () => {
  const world = createWorld('head-target');
  const animation = new SceneAnimation();
  const person = world.passengers.find(p => p.state === 'seated')!;
  const pose = animation.update(person, false, 0, true, false);
  const prior = structuredClone(pose);
  const left = headTurnToward(pose, person, { x: person.x - 1, z: person.z });
  const right = headTurnToward(pose, person, { x: person.x + 1, z: person.z });
  assert.equal(left, -right);
  assert.notEqual(left, 0);
  assert.equal(headTurnToward(pose, person, person), 0);
  assert.deepEqual(pose, prior);
});
