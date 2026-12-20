import { vi } from 'vitest';
import React from 'react';
import { act, render } from '@testing-library/react';
import { _roots } from '@react-three/fiber';
import * as THREE from 'three';
import { GameScene3D } from './GameScene3D';
import { DEFAULT_GAME_PREFERENCES, GamePreferences } from './gamePreferences';
import { installFakeWebGL } from './scene/fakeWebGL.testutil';
import { createInitialState, ROUND_START_COUNTDOWN_MS } from '../../engine/initialState';
import { parseMapRows } from '../../engine/mapLoader';
import { GameEngineState } from '../../engine/types';
import { arenaMapRows } from '../../content/arenaMaps';
import { CITY_LOOKS } from '../../content/stageLooks';
import { CAMERA_HEIGHT, MAX_FRAMING } from './scene/cameraFraming';
import { LANDMARK_MATERIAL } from './scene/landmarkGeometry';
import { CHASE_LIFT } from './scene/chaseLift';
import { DANGER_TILE_OPACITY } from './scene/ChaseDangerTile';
import { OVERVIEW_END_MS } from './scene/roundOverview';
import { toWorld } from './scene/sceneSpace';

// A city arena on the real scene in jsdom (every GL call a no-op): its mask,
// its look, and the round-start overview's camera.

// A river is drawn into Budapest's mask here, on its own wall cells, so the
// water layer is exercised whatever the committed content holds.
const river = vi.hoisted(() => ({ rows: null as string[] | null }));
vi.mock('../../content/arenaMaps', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../content/arenaMaps')>();
  return {
    ...actual,
    arenaMapMask: (id: Parameters<typeof actual.arenaMapMask>[0]) => (
      id === 'budapest' && river.rows ? river.rows : actual.arenaMapMask(id)
    ),
  };
});

beforeAll(() => {
  installFakeWebGL();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
});

afterAll(() => {
  vi.useRealTimers();
});

const budapestGrid = arenaMapRows('budapest');
river.rows = budapestGrid.map((row, y) => row.map((cell, x) => {
  if (x === 0 || y === 0 || x === row.length - 1 || y === budapestGrid.length - 1) return 'e';
  if (cell === 'W') return x >= 7 && x <= 11 ? 'w' : 'b';
  return (x + y) % 3 === 0 ? 'r' : '.';
}).join(''));
// The river's own cells, and the border cells it runs out under
// (cityMaskRows draws those as water too).
const lastRow = budapestGrid.length - 1;
const runsOut = (x: number, y: number) => (
  (y === 0 && river.rows![1][x] === 'w') || (y === lastRow && river.rows![lastRow - 1][x] === 'w')
);
const waterCells = budapestGrid.flatMap((row, y) => row
  .map((cell, x) => ({ cell, x, y }))
  .filter(({ cell, x, y: cy }) => cell === 'W' && (river.rows![cy][x] === 'w' || runsOut(x, cy))));

function cityState(selectedMap: 'rome' | 'budapest' | 'hiddenLeaf', extra: Partial<GameEngineState> = {}) {
  return {
    ...createInitialState({
      mode: 'local',
      numPlayers: 2,
      totalRounds: 3,
      selectedMap,
      // An older setup's stage: the route's map decides the look anyway.
      stageId: 'hiddenSand',
      selectedCharacters: ['naruto', 'sasuke'],
      map: parseMapRows(arenaMapRows(selectedMap)),
    }),
    ...extra,
  };
}

async function settle() {
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 30); }); });
}

type SceneProps = {
  preferences?: GamePreferences;
  liveState?: () => GameEngineState | null;
  overviewSkipped?: boolean;
};

const scene3d = (state: GameEngineState, props: SceneProps = {}) => (
  <GameScene3D
    state={state}
    preferences={props.preferences ?? DEFAULT_GAME_PREFERENCES}
    liveState={props.liveState}
    overviewSkipped={props.overviewSkipped}
    idle={false}
  />
);

async function mount(state: GameEngineState, props: SceneProps = {}) {
  const view = render(scene3d(state, props));
  const canvas = view.container.querySelector('canvas') as HTMLCanvasElement;
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 120); }); });
  await settle();
  const root = () => {
    const found = _roots.get(canvas);
    if (!found) throw new Error('scene not mounted');
    return found.store.getState();
  };
  return {
    root,
    camera: () => root().camera,
    run: (ms: number) => act(() => { vi.advanceTimersByTime(ms); }),
    rerender: async (next: GameEngineState, nextProps: SceneProps = props) => {
      view.rerender(scene3d(next, nextProps));
      await settle();
    },
    unmount: () => view.unmount(),
  };
}

function tileLayer(scene: THREE.Scene, layer: string): THREE.InstancedMesh | null {
  let found: THREE.InstancedMesh | null = null;
  scene.traverse((object) => {
    if (object.userData.tileLayer === layer) found = object as THREE.InstancedMesh;
  });
  return found;
}

describe('GameScene3D city arenas', () => {
  it('draws the river flat on its wall cells, on the ground\'s own shader program', async () => {
    const state = cityState('budapest', { roundStartTicksRemaining: 0 });
    const view = await mount(state);
    view.run(50);
    const { scene, gl } = view.root();
    const water = tileLayer(scene, 'waterVisible');
    const ground = tileLayer(scene, 'groundVisible');
    expect(water).not.toBeNull();
    expect(water!.count).toBe(waterCells.length);
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const drawn = new Set<string>();
    for (let index = 0; index < water!.count; index += 1) {
      water!.getMatrixAt(index, matrix);
      position.setFromMatrixPosition(matrix);
      drawn.add(`${Math.round(position.x + 7)},${Math.round(position.z + 4.5)}`);
    }
    expect(drawn).toEqual(new Set(waterCells.map(({ x, y }) => `${x},${y}`)));
    // No program of its own: water renders with the ground's.
    const program = (mesh: THREE.Mesh) => gl.properties.get(mesh.material).currentProgram;
    expect(program(water!)).toBeDefined();
    expect(program(water!)).toBe(program(ground!));
    view.unmount();
  });

  it('always draws the map\'s colours and water, and its skyline only with scenery on', async () => {
    const state = cityState('budapest', { roundStartTicksRemaining: 0 });
    const landmarks = (scene: THREE.Scene) => {
      const found: THREE.Object3D[] = [];
      scene.traverse((object) => {
        if ((object as THREE.Mesh).material === LANDMARK_MATERIAL) found.push(object);
      });
      return found;
    };
    const plain = await mount(state, {
      preferences: { ...DEFAULT_GAME_PREFERENCES, scenery: false },
    });
    plain.run(50);
    expect(landmarks(plain.root().scene)).toHaveLength(0);
    expect(tileLayer(plain.root().scene, 'waterVisible')?.count).toBe(waterCells.length);
    plain.unmount();

    const dressed = await mount(state, {
      preferences: { ...DEFAULT_GAME_PREFERENCES, scenery: true },
    });
    dressed.run(50);
    // The famous place is one merged draw; the city's own outskirts stand
    // round the board instead of filler props.
    const drawn = landmarks(dressed.root().scene);
    expect(drawn.length).toBeGreaterThanOrEqual(1);
    expect(drawn.length).toBeLessThanOrEqual(6);
    expect(tileLayer(dressed.root().scene, 'cityOutskirts')?.visible).toBe(true);
    dressed.unmount();
  });

  it('keeps the water layer off village arenas altogether', async () => {
    const view = await mount(cityState('hiddenLeaf', { roundStartTicksRemaining: 0 }));
    view.run(50);
    expect(tileLayer(view.root().scene, 'waterVisible')).toBeNull();
    view.unmount();
  });

  it('draws the city\'s buildings on the walls\' own program, their detail only with scenery on', async () => {
    const state = cityState('budapest', { roundStartTicksRemaining: 0 });
    const dressed = await mount(state, {
      preferences: { ...DEFAULT_GAME_PREFERENCES, scenery: true },
    });
    dressed.run(50);
    const { scene, gl } = dressed.root();
    const mass = tileLayer(scene, 'cityBuildingMass');
    const detail = tileLayer(scene, 'cityBuildingDetail');
    const crates = tileLayer(scene, 'crateVisible');
    expect(mass?.visible).toBe(true);
    expect(detail?.visible).toBe(true);
    // Every building and border wall is part of a block: no cube is left
    // for them (the mocked mask has no other walls than water).
    expect(tileLayer(scene, 'wallVisible')?.count ?? 0).toBe(0);
    // Walls and crates share one program; the buildings must reuse it.
    const program = (mesh: THREE.Mesh) => gl.properties.get(mesh.material).currentProgram;
    expect(program(mass!)).toBeDefined();
    expect(program(mass!)).toBe(program(crates!));
    expect(program(detail!)).toBe(program(crates!));
    dressed.unmount();

    const plain = await mount(state, {
      preferences: { ...DEFAULT_GAME_PREFERENCES, scenery: false },
    });
    plain.run(50);
    expect(tileLayer(plain.root().scene, 'cityBuildingMass')?.visible).toBe(true);
    expect(tileLayer(plain.root().scene, 'cityBuildingDetail')?.visible).toBe(false);
    plain.unmount();
  });

  it('moors boats on the river on the walls\' program, rocking only when motion is allowed', async () => {
    const state = cityState('budapest', { roundStartTicksRemaining: 0 });
    const poses = (mesh: THREE.InstancedMesh) => Array.from(mesh.instanceMatrix.array);
    const plain = await mount(state, {
      preferences: { ...DEFAULT_GAME_PREFERENCES, scenery: false },
    });
    plain.run(50);
    const programs = plain.root().gl.info.programs?.length ?? 0;
    expect(tileLayer(plain.root().scene, 'cityBoats')?.visible).toBe(false);
    // Turning scenery on shows them on programs the scene already has.
    await plain.rerender(state, { preferences: { ...DEFAULT_GAME_PREFERENCES, scenery: true } });
    plain.run(50);
    const { scene, gl } = plain.root();
    const boats = tileLayer(scene, 'cityBoats');
    expect(boats?.visible).toBe(true);
    expect(boats!.count).toBeGreaterThan(0);
    expect(gl.info.programs?.length ?? 0).toBe(programs);
    const program = (mesh: THREE.Mesh) => gl.properties.get(mesh.material).currentProgram;
    expect(program(boats!)).toBeDefined();
    expect(program(boats!)).toBe(program(tileLayer(scene, 'cityBuildingMass')!));
    // Rocking on the water while motion is allowed.
    const before = poses(boats!);
    plain.run(400);
    expect(poses(boats!)).not.toEqual(before);
    plain.unmount();

    const still = await mount(state, {
      preferences: { ...DEFAULT_GAME_PREFERENCES, scenery: true, reducedMotion: true },
    });
    still.run(50);
    const moored = tileLayer(still.root().scene, 'cityBoats')!;
    const rest = poses(moored);
    still.run(400);
    expect(poses(moored)).toEqual(rest);
    still.unmount();
  });

  it('keeps today\'s walls for a playtest tab, and builds a village arena as its village', async () => {
    sessionStorage.setItem('shinobiCityPlaytest', '1');
    try {
      const playtest = await mount(cityState('budapest', { roundStartTicksRemaining: 0 }));
      playtest.run(50);
      expect(tileLayer(playtest.root().scene, 'cityBuildingMass')).toBeNull();
      expect(tileLayer(playtest.root().scene, 'wallVisible')?.count).toBeGreaterThan(0);
      playtest.unmount();
    } finally {
      sessionStorage.removeItem('shinobiCityPlaytest');
    }
    const village = await mount(cityState('hiddenLeaf', { roundStartTicksRemaining: 0 }));
    village.run(50);
    const { scene, gl } = village.root();
    const program = (mesh: THREE.Mesh) => gl.properties.get(mesh.material).currentProgram;
    const mass = tileLayer(scene, 'cityBuildingMass');
    expect(mass).not.toBeNull();
    // Every Leaf wall is forest, a house, a hut or a stone: no cube is left.
    expect(tileLayer(scene, 'wallVisible')?.count ?? 0).toBe(0);
    // Its houses and crates share one program, as a city's do.
    expect(program(mass!)).toBe(program(tileLayer(scene, 'crateVisible')!));
    village.unmount();
  });

  it('compiles the figures\' shadow program in the countdown, though none starts in the key light\'s shadow', async () => {
    // A city has no versus monsters, so no figure starts under the key
    // light's shadow camera; the first to walk in used to link a program
    // mid-round (the shadow pass's depth program for the cast atlas).
    const start = cityState('rome');
    const view = await mount(start);
    view.run(200);
    const { gl } = view.root();
    const programs = () => gl.info.programs?.length ?? 0;
    const atGo = programs();
    expect(atGo).toBeGreaterThan(0);
    // P1 walks to the middle of the old 15x10 arena, where the shadow falls.
    await view.rerender({
      ...start,
      roundStartTicksRemaining: 0,
      players: start.players.map((player, index) => (
        index === 0 ? { ...player, x: 7, y: 4 } : player
      )),
    });
    view.run(200);
    expect(programs()).toBe(atGo);
    view.unmount();
  });

  it('dresses a city route in the city\'s look, whatever stage the setup names', async () => {
    const view = await mount(cityState('rome', { roundStartTicksRemaining: 0 }));
    view.run(50);
    const hemispheres: string[] = [];
    view.root().scene.traverse((object) => {
      const light = object as THREE.HemisphereLight;
      if (light.isHemisphereLight) hemispheres.push(`#${light.color.getHexString()}`);
    });
    expect(hemispheres).toEqual([CITY_LOOKS.rome.hemisphere.sky]);
    view.unmount();
  });
});

describe('GameScene3D round-start overview', () => {
  const playHeight = CAMERA_HEIGHT * MAX_FRAMING;

  async function countdown(selectedMap: 'rome' | 'hiddenLeaf', props: SceneProps = {}, round = 1) {
    let remaining = ROUND_START_COUNTDOWN_MS;
    const state = cityState(selectedMap, { round });
    const liveState = () => ({ ...state, roundStartTicksRemaining: remaining });
    const view = await mount(state, { ...props, liveState });
    const step = (ms: number) => {
      for (let done = 0; done < ms; done += 50) {
        remaining = Math.max(0, remaining - 50);
        view.run(50);
      }
    };
    return { view, step, height: () => view.camera().position.y };
  }

  it('cuts to the whole board, pushes in, and cuts back to the players a second before GO', async () => {
    const { view, step, height } = await countdown('rome');
    view.run(16);
    // Straight to a view far above any play framing: no sweep across the board.
    const opening = height();
    expect(opening).toBeGreaterThan(playHeight);
    step(1500);
    expect(height()).toBeLessThan(opening - 0.3);
    expect(height()).toBeGreaterThan(playHeight);
    // The last second of the countdown is on the players, in one cut.
    step(ROUND_START_COUNTDOWN_MS - OVERVIEW_END_MS - 1500 + 50);
    expect(height()).toBeLessThan(playHeight);
    view.unmount();
  });

  it('holds still and cuts under reduced motion', async () => {
    const preferences = { ...DEFAULT_GAME_PREFERENCES, reducedMotion: true };
    const { view, step, height } = await countdown('rome', { preferences });
    view.run(16);
    const opening = height();
    expect(opening).toBeGreaterThan(playHeight);
    step(1500);
    expect(height()).toBeCloseTo(opening, 5);
    step(ROUND_START_COUNTDOWN_MS - OVERVIEW_END_MS - 1500 + 50);
    expect(height()).toBeLessThan(playHeight);
    view.unmount();
  });

  it('stays on the players once skipped, in later rounds, and on village arenas', async () => {
    const skipped = await countdown('rome', { overviewSkipped: true });
    skipped.view.run(16);
    expect(skipped.height()).toBeLessThan(playHeight);
    skipped.view.unmount();

    const second = await countdown('rome', {}, 2);
    second.view.run(16);
    expect(second.height()).toBeLessThan(playHeight);
    second.view.unmount();

    const village = await countdown('hiddenLeaf');
    village.view.run(16);
    expect(village.height()).toBeLessThan(playHeight);
    village.view.unmount();
  });

  it('cuts back as soon as the overview is skipped mid-way', async () => {
    const { view, step, height } = await countdown('rome');
    view.run(16);
    step(500);
    expect(height()).toBeGreaterThan(playHeight);
    const state = cityState('rome');
    await view.rerender(state, {
      overviewSkipped: true,
      liveState: () => ({ ...state, roundStartTicksRemaining: 2400 }),
    });
    view.run(16);
    expect(height()).toBeLessThan(playHeight);
    view.unmount();
  });
});

describe('GameScene3D chase view', () => {
  const chase: GamePreferences = { ...DEFAULT_GAME_PREFERENCES, cameraView: 'chase', scenery: true };
  // One human seat, so the chase camera has a fighter to follow.
  function chaseState(extra: Partial<GameEngineState> = {}): GameEngineState {
    const state = cityState('rome', { roundStartTicksRemaining: 0, ...extra });
    return { ...state, config: { ...state.config, controllers: ['human', 'cpu-easy'] } };
  }
  const scaleOf = (object: THREE.Object3D) => {
    object.updateWorldMatrix(true, false);
    return new THREE.Vector3().setFromMatrixScale(object.matrixWorld);
  };
  const dangerTile = (scene: THREE.Scene) => {
    let found: THREE.InstancedMesh | null = null;
    scene.traverse((object) => {
      if (object.userData.chaseDangerTile) found = object as THREE.InstancedMesh;
    });
    return found as THREE.InstancedMesh | null;
  };

  it('stands the buildings, outskirts and landmarks taller in the chase view only', async () => {
    const landmarkLift = (scene: THREE.Scene) => {
      let lift = NaN;
      scene.traverse((object) => {
        if ((object as THREE.Mesh).material === LANDMARK_MATERIAL) lift = scaleOf(object.parent!).y;
      });
      return lift;
    };
    const lifts = {
      cityBuildingMass: CHASE_LIFT.buildings,
      cityBuildingDetail: CHASE_LIFT.buildings,
      cityOutskirts: CHASE_LIFT.outskirts,
    };
    const layers = Object.keys(lifts) as (keyof typeof lifts)[];
    const overhead = await mount(chaseState(), { preferences: { ...chase, cameraView: 'overhead' } });
    overhead.run(3000);
    layers.forEach((layer) => {
      expect(scaleOf(tileLayer(overhead.root().scene, layer)!).toArray()).toEqual([1, 1, 1]);
    });
    expect(landmarkLift(overhead.root().scene)).toBe(1);
    overhead.unmount();

    const behind = await mount(chaseState(), { preferences: chase });
    behind.run(3000);
    const { scene } = behind.root();
    // Upward only: every building keeps its cell's footprint.
    layers.forEach((layer) => {
      const [x, y, z] = scaleOf(tileLayer(scene, layer)!).toArray();
      expect([x, z]).toEqual([1, 1]);
      expect(y).toBeCloseTo(lifts[layer], 3);
    });
    expect(landmarkLift(scene)).toBeCloseTo(CHASE_LIFT.landmarks, 3);
    behind.unmount();
  });

  it('turns the chased fighter\'s own tile red under a bomb, linking no shader, in the chase view only', async () => {
    const start = chaseState();
    const [p1] = start.players;
    const lit = {
      ...start,
      bombs: [{
        id: 'b1',
        ownerId: start.players[1].id,
        x: Math.round(p1.x) + 1,
        y: Math.round(p1.y),
        range: 2,
        ticksRemaining: 2500,
        manualDetonation: false,
        kind: 'standard' as const,
      }],
    };
    const overhead = await mount(lit, { preferences: { ...chase, cameraView: 'overhead' } });
    overhead.run(3000);
    expect(dangerTile(overhead.root().scene)?.visible).toBe(false);
    overhead.unmount();

    const view = await mount(start, { preferences: chase });
    view.run(3000);
    const { scene, gl } = view.root();
    expect(dangerTile(scene)?.visible).toBe(false);
    const programs = gl.info.programs?.length ?? 0;
    await view.rerender(lit, { preferences: chase });
    view.run(200);
    const tile = dangerTile(scene)!;
    expect(tile.visible).toBe(true);
    const { opacity } = tile.material as THREE.MeshBasicMaterial;
    expect(opacity).toBeCloseTo(DANGER_TILE_OPACITY.reach, 2);
    const at = new THREE.Matrix4();
    tile.getMatrixAt(0, at);
    const [x, , z] = new THREE.Vector3().setFromMatrixPosition(at).toArray();
    const [cellX, , cellZ] = toWorld(Math.round(p1.x), Math.round(p1.y));
    expect([x, z]).toEqual([cellX, cellZ]);
    expect(gl.info.programs?.length ?? 0).toBe(programs);
    view.unmount();
  });
});
