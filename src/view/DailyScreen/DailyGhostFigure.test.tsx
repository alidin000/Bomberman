// The daily ghost in the 3D scene: it stands where the best run's ninja
// stood at the live tick, only while a round plays and only when shown.
import React from 'react';
import { vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { _roots, advance } from '@react-three/fiber';
import * as THREE from 'three';
import { createDailyChallenge, createDailyConfig } from '../../content/dailyChallenge';
import { createInitialState } from '../../engine/initialState';
import { GameEngineState } from '../../engine/types';
import { createEngineStore } from '../../hooks/engineStore';
import { GameScene3D } from '../GameScreen/GameScene3D';
import { DEFAULT_GAME_PREFERENCES } from '../GameScreen/gamePreferences';
import { installFakeWebGL } from '../GameScreen/scene/fakeWebGL.testutil';
import { toWorld } from '../GameScreen/scene/sceneSpace';
import { DailyGhostFigure, DailyGhostSource } from './DailyGhostFigure';
import { buildGhostTrack, ghostStepAt } from './dailyGhostTrack';
import { playDailyRuns } from './dailyRuns.testutil';

beforeAll(() => installFakeWebGL());

// The scene's clock reads performance.now(): each test frame is 16 ms of it,
// so the glide does not depend on how fast the test machine runs.
let clockMs = 0;
beforeEach(() => {
  clockMs = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clockMs);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const challenge = createDailyChallenge('2026-12-18');
const config = createDailyConfig(challenge);
const [run] = playDailyRuns(config, 1);
const track = buildGhostTrack(config, run.stream)!;

// Two ticks where the best run's ninja stood on different cells.
const firstTick = track.steps.findIndex((step, tick) => step.alive && tick > 10);
const laterTick = track.steps.findIndex((step, tick) => (
  tick > firstTick && step.alive
  && (step.x !== track.steps[firstTick].x || step.y !== track.steps[firstTick].y)
));

function live(tick: number, phase: GameEngineState['phase'] = 'playing'): GameEngineState {
  return {
    ...createInitialState(config), roundStartTicksRemaining: 0, tick, phase,
  };
}

async function mount(source: DailyGhostSource) {
  const engine = createEngineStore();
  const state = live(firstTick);
  engine.publish(state);
  const view = render(
    <GameScene3D
      state={state}
      preferences={DEFAULT_GAME_PREFERENCES}
      liveState={() => engine.getState() ?? state}
      extras={(
        <DailyGhostFigure source={source} store={engine} characterId={challenge.characterId} />
      )}
    />
  );
  const canvas = view.container.querySelector('canvas') as HTMLCanvasElement;
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 120); }); });
  let time = 0;
  const frame = () => {
    time += 16;
    clockMs += 16;
    act(() => { advance(time); });
  };
  const ghost = () => {
    let found: THREE.Object3D | null = null;
    _roots.get(canvas)!.store.getState().scene.traverse((object) => {
      if (object.userData.dailyGhost) found = object;
    });
    if (!found) throw new Error('no ghost in the scene');
    return found as THREE.Object3D;
  };
  return {
    engine, frame, ghost, unmount: () => view.unmount(),
  };
}

describe('the daily ghost in the scene', () => {
  it('stands where the best run stood at the live tick, then glides along', async () => {
    expect(firstTick).toBeGreaterThan(0);
    expect(laterTick).toBeGreaterThan(firstTick);
    const view = await mount({ track, shown: true });
    view.frame();
    const [x, , z] = toWorld(track.steps[firstTick].x, track.steps[firstTick].y);
    expect(view.ghost().visible).toBe(true);
    expect(view.ghost().position.x).toBeCloseTo(x);
    expect(view.ghost().position.z).toBeCloseTo(z);

    act(() => view.engine.publish(live(laterTick)));
    const step = ghostStepAt(track, laterTick)!;
    const [nextX, , nextZ] = toWorld(step.x, step.y);
    view.frame();
    // Eases toward the new cell rather than jumping...
    const moved = Math.hypot(view.ghost().position.x - x, view.ghost().position.z - z);
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(Math.hypot(nextX - x, nextZ - z));
    // ...and is there a moment later.
    for (let i = 0; i < 40; i += 1) view.frame();
    expect(view.ghost().position.x).toBeCloseTo(nextX, 2);
    expect(view.ghost().position.z).toBeCloseTo(nextZ, 2);
    view.unmount();
  });

  it('hides when turned off, outside play, and past the end of the best run', async () => {
    const source: DailyGhostSource = { track, shown: true };
    const view = await mount(source);
    view.frame();
    expect(view.ghost().visible).toBe(true);

    source.shown = false;
    view.frame();
    expect(view.ghost().visible).toBe(false);
    source.shown = true;
    view.frame();
    expect(view.ghost().visible).toBe(true);

    act(() => view.engine.publish(live(firstTick, 'round_end')));
    view.frame();
    expect(view.ghost().visible).toBe(false);

    act(() => view.engine.publish(live(track.steps.length + 5)));
    view.frame();
    expect(view.ghost().visible).toBe(false);
    view.unmount();
  });

  it('draws nothing with no best run yet', async () => {
    const view = await mount({ track: null, shown: true });
    view.frame();
    expect(view.ghost().visible).toBe(false);
    view.unmount();
  });
});
