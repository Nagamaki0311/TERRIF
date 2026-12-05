import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TrainScene } from '../src/scene.ts';
import { createWorld, type Incident } from '../src/sim.ts';

test('confirmed special events move the camera and manual controls have priority', () => {
  const globals = globalThis as unknown as Record<string, unknown>;
  let reduced = false;
  globals.window = { devicePixelRatio: 1, matchMedia: () => ({ matches: reduced }) };
  globals.ResizeObserver = class {
    observe(): void {}
    disconnect(): void {}
  };
  const context = { imageSmoothingEnabled: true };
  const canvas = {
    style: {}, getContext: () => context, addEventListener() {}, removeEventListener() {},
    getBoundingClientRect: () => ({ width: 390, height: 620, left: 0, top: 0 }),
  } as unknown as HTMLCanvasElement;
  const scene = new TrainScene(canvas, { onSelect() {}, onPoint() {} });
  const details = scene as unknown as { draw: () => void; targetCentre: { x: number; z: number }; targetZoom: number; previousFrame: number };
  details.draw = () => {};
  const world = createWorld('cinema-pair');
  world.time = 120;
  const [left, right] = world.passengers;
  Object.assign(left, { x: -8, z: 0 });
  Object.assign(right, { x: -2, z: 0 });
  const event: Incident = { id: 'e100', type: 'special:duel', title: '決闘', detail: '', point: left,
    time: world.time, until: world.time + 15, participants: [left.id, right.id], sourceRefs: [],
    status: 'active', parentId: null,
    special: { kind: 'duel', stage: 'omen', roles: {}, nextAt: 121, expiresAt: 135, steps: 1,
      origin: {}, evidence: 1, contestants: [left.id, right.id] },
  };
  try {
    scene.focus({ x: 6, z: 0 });
    scene.render(world);
    world.incidents = [event];
    scene.render(world);
    assert.equal(scene.getCinematicActive(), false, 'omens never move the camera');
    event.special!.stage = 'developing';
    scene.render(world);
    assert.equal(scene.getCinematicActive(), true);
    assert.equal(scene.cinematicSpeed(4), 1.25);
    assert.equal(scene.cinematicSpeed(1), 1);
    scene.setCinematicIntro(1.25);
    for (let frame = 0; frame < 5; frame++) {
      details.previousFrame = performance.now() - 100;
      scene.render(world);
    }
    assert.deepEqual(details.targetCentre, { x: 6, z: 0 }, 'full screen intro holds the car in place');
    scene.setCinematicIntro(0);
    for (let frame = 0; frame < 5; frame++) {
      details.previousFrame = performance.now() - 100;
      scene.render(world);
    }
    assert.deepEqual(details.targetCentre, { x: -5, z: 0 }, 'frame tracks the pair midpoint');
    assert.ok(details.targetZoom * (6 * 30 + 138) <= 390 + 1e-9, 'phone frame fits both riders');
    scene.skipCinematic();
    assert.equal(scene.getCinematicActive(), false);
    assert.equal(scene.cinematicSpeed(4), 4);
    assert.deepEqual(details.targetCentre, { x: 6, z: 0 });

    world.time += 8;
    world.incidents.push({ ...event, id: 'e101' });
    scene.render(world);
    assert.equal(scene.getCinematicActive(), true);
    scene.focus({ x: 4, z: .25 });
    assert.equal(scene.getCinematicActive(), false);
    assert.deepEqual(details.targetCentre, { x: 4, z: .25 });

    const restoredScene = new TrainScene(canvas, { onSelect() {}, onPoint() {} });
    (restoredScene as unknown as { draw: () => void }).draw = () => {};
    world.paused = true;
    restoredScene.render(world);
    assert.equal(restoredScene.getCinematicActive(), false, 'a restored pause does not advance camera');
    world.paused = false;
    restoredScene.render(world);
    assert.equal(restoredScene.getCinematicActive(), true, 'an unfinished restored special can continue');
    restoredScene.destroy();

    reduced = true;
    const reducedScene = new TrainScene(canvas, { onSelect() {}, onPoint() {} });
    (reducedScene as unknown as { draw: () => void }).draw = () => {};
    reducedScene.render(world);
    world.incidents.push({ ...event, id: 'e102' });
    reducedScene.render(world);
    assert.equal(reducedScene.getCinematicActive(), false);
    assert.equal(reducedScene.cinematicSpeed(4), 4);
    reducedScene.destroy();
  } finally {
    scene.destroy();
    delete globals.window;
    delete globals.ResizeObserver;
  }
});
