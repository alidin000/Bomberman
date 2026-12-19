import { vi } from 'vitest';
import React from 'react';
import { act, render } from '@testing-library/react';
import { _roots } from '@react-three/fiber';
import * as THREE from 'three';
import { GameScene3D } from './GameScene3D';
import { DEFAULT_GAME_PREFERENCES } from './gamePreferences';
import { createInitialState } from '../../engine/initialState';
import { parseMapRows } from '../../engine/mapLoader';
import { defaultMap } from '../../constants/contants';
import { GameEngineState } from '../../engine/types';
import { CharacterId } from '../../content/types';
import {
  MotionStore, createMotionStore, playerMotionId, samplePosition,
} from '../../hooks/motionStore';
import { FAKE_VIEW, installFakeWebGL } from './scene/fakeWebGL.testutil';
import {
  CAMERA_BACK, CAMERA_HEIGHT, FRAME_MARGIN, HudExtras,
} from './scene/cameraFraming';
import { ARENA_FRAME_PX, canvasHudInsets } from './scene/canvasInsets';
import { NO_HUD_DEVICE } from '../../input/touchLayout';
import { toWorld } from './scene/sceneSpace';

// The real CameraRig, driven frame by frame: players run apart on motion
// tracks, and after every frame the renderer's own camera must still show
// each of them, with FRAME_MARGIN, clear of the HUD bands.

beforeAll(() => {
  installFakeWebGL();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
});

afterAll(() => {
  vi.useRealTimers();
});

function liveMatch(positions: { x: number; y: number }[], online = false): GameEngineState {
  const state = createInitialState({
    mode: online ? 'onlinePreview' : 'local',
    numPlayers: positions.length,
    totalRounds: 1,
    selectedMap: 'map1',
    selectedCharacters: (['naruto', 'sasuke', 'gaara'] as CharacterId[]).slice(0, positions.length),
    map: parseMapRows(defaultMap),
    ...(online ? { sharedScreen: false } : {}),
  });
  return {
    ...state,
    roundStartTicksRemaining: 0,
    tick: 40,
    monsters: [],
    players: state.players.map((player, index) => ({ ...player, ...positions[index] })),
  };
}

type Run = { from: { x: number; y: number }; to: { x: number; y: number } };

/** Glides each player from `from` to `to` at full speed, starting at `startMs`. */
function runApart(motion: MotionStore, state: GameEngineState, runs: Run[], startMs: number) {
  const cellsPerMs = 0.1 / 18;
  state.players.forEach((player, index) => {
    const { from, to } = runs[index];
    const distance = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    motion.tracks.set(playerMotionId(player.id), {
      fromX: from.x,
      fromY: from.y,
      toX: to.x,
      toY: to.y,
      startMs,
      durationMs: distance / cellsPerMs,
      easing: 'linear',
    });
  });
}

async function mount(ui: React.ReactElement) {
  render(ui);
  // r3f mounts once its (debounced) size measurement lands.
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 150); }); });
  const canvas = document.querySelector('canvas') as HTMLCanvasElement;
  const root = _roots.get(canvas);
  if (!root) throw new Error('scene not mounted');
  return {
    camera: () => root.store.getState().camera as THREE.PerspectiveCamera,
    gl: root.store.getState().gl,
    run: (ms: number) => act(() => { vi.advanceTimersByTime(ms); }),
  };
}

function worstOvershoot(
  camera: THREE.Camera,
  players: { x: number; y: number }[],
  extras: HudExtras = {}
): number {
  const insets = canvasHudInsets(
    100,
    FAKE_VIEW.width,
    FAKE_VIEW.height,
    ARENA_FRAME_PX,
    NO_HUD_DEVICE,
    extras
  );
  let worst = 0;
  players.forEach((cell) => {
    const [x, , z] = toWorld(cell.x, cell.y);
    [
      [x - FRAME_MARGIN.side, FRAME_MARGIN.head, z - FRAME_MARGIN.top],
      [x + FRAME_MARGIN.side, FRAME_MARGIN.head, z - FRAME_MARGIN.top],
      [x - FRAME_MARGIN.side, 0, z + FRAME_MARGIN.bottom],
      [x + FRAME_MARGIN.side, 0, z + FRAME_MARGIN.bottom],
    ].forEach(([px, h, pz]) => {
      const ndc = new THREE.Vector3(px, h, pz).project(camera);
      const sx = (ndc.x + 1) / 2;
      const sy = (1 - ndc.y) / 2;
      worst = Math.max(
        worst,
        insets.side - sx,
        sx - (1 - insets.side),
        insets.top - sy,
        sy - (1 - insets.bottom)
      );
    });
  });
  return worst;
}

/** Where the camera aims on the ground (world units) and its zoom. */
function aimOf(camera: THREE.Camera) {
  const scale = camera.position.y / CAMERA_HEIGHT;
  return { x: camera.position.x, z: camera.position.z - CAMERA_BACK * scale, scale };
}

describe('the camera in play', () => {
  it('keeps two players and their margins on screen every frame while they run apart', async () => {
    const motion = createMotionStore();
    const start = [{ x: 7, y: 4.5 }, { x: 8, y: 5.5 }];
    const state = liveMatch(start);
    // Hold a second so the camera settles, then run apart to the 18x12 escape spread.
    runApart(motion, state, [
      { from: start[0], to: { x: -1, y: -1 } },
      { from: start[1], to: { x: 17, y: 11 } },
    ], 1000);
    let firstFrameMs: number | null = null;
    const advanceFrame = (timestamp: number) => {
      firstFrameMs ??= timestamp;
      motion.simTimeMs = timestamp - firstFrameMs;
    };
    const view = await mount(
      <GameScene3D
        state={state}
        preferences={DEFAULT_GAME_PREFERENCES}
        motion={motion}
        advanceFrame={advanceFrame}
        liveState={() => state}
      />
    );
    const drawn = () => state.players.map((player) => (
      samplePosition(motion, playerMotionId(player.id), player.x, player.y)
    ));
    const draw = view.gl.render.bind(view.gl);
    let worst = 0;
    let frames = 0;
    view.gl.render = (scene, camera) => {
      draw(scene, camera);
      if (motion.simTimeMs < 1000) return;
      frames += 1;
      worst = Math.max(worst, worstOvershoot(camera, drawn()));
    };
    view.run(3600);
    expect(frames).toBeGreaterThan(120);
    expect(worst).toBeLessThan(0.002);
  });

  it('online, keeps its player clear of the match bar when they reappear far down the map', async () => {
    const motion = createMotionStore();
    const state = liveMatch([{ x: 7, y: 2 }, { x: 20, y: 2 }], true);
    // After a settled second, P1 reappears 12 rows down (a regroup's jump):
    // the eased camera trails it toward the bottom edge.
    motion.tracks.set(playerMotionId(state.players[0].id), {
      fromX: 7, fromY: 2, toX: 7, toY: 14, startMs: 1000, durationMs: 1, easing: 'linear',
    });
    let firstFrameMs: number | null = null;
    const advanceFrame = (timestamp: number) => {
      firstFrameMs ??= timestamp;
      motion.simTimeMs = timestamp - firstFrameMs;
    };
    const view = await mount(
      <GameScene3D
        state={state}
        preferences={DEFAULT_GAME_PREFERENCES}
        motion={motion}
        advanceFrame={advanceFrame}
        liveState={() => state}
        localSeat={0}
      />
    );
    const own = () => [samplePosition(motion, playerMotionId(state.players[0].id), 7, 2)];
    const draw = view.gl.render.bind(view.gl);
    let worst = 0;
    let frames = 0;
    view.gl.render = (scene, camera) => {
      draw(scene, camera);
      if (motion.simTimeMs < 1000) return;
      frames += 1;
      worst = Math.max(worst, worstOvershoot(camera, own(), { matchBar: true }));
    };
    view.run(2500);
    expect(frames).toBeGreaterThan(60);
    expect(worst).toBeLessThan(0.002);
  });

  it('online, follows this browser’s own seat with the lone-player framing', async () => {
    // Far beyond any shared screen: online players are no longer tethered.
    const state = liveMatch([{ x: 2, y: 2 }, { x: 30, y: 20 }], true);
    const view = await mount(
      <GameScene3D
        state={state}
        preferences={DEFAULT_GAME_PREFERENCES}
        liveState={() => state}
        localSeat={1}
      />
    );
    view.run(2500);
    const aim = aimOf(view.camera());
    const [ownX, , ownZ] = toWorld(30, 20);
    expect(aim.x).toBeCloseTo(ownX, 1);
    expect(aim.z).toBeCloseTo(ownZ, 1);
    expect(aim.scale).toBeCloseTo(1, 2);
  });
});
