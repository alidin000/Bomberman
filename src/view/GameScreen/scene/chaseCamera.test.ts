import * as THREE from 'three';
import { Direction, GameConfig } from '../../../engine/types';
import {
  CHASE, CHASE_PIVOT_Y, ChaseFrame, ChaseView, FOLLOW, FORWARD_YAW, chaseKeysForward, chasePose,
  chaseRigFor, chasedSeat, followHeading, sightHeightBehind, startChaseView, startHeading,
  stepChaseView,
} from './chaseCamera';
import {
  FOG_NEAR_PAD, KEY_LIGHT_POSITION, ShadowBox, farCornerViewDepth, farEdgeViewDepth, groundAim,
  shadowBoxFor, shadowHalfFor,
} from './StageAtmosphere';
import { CAMERA_FOV_DEG } from './cameraFraming';

const WALL_HEIGHT = 0.94;
const FIGHTER_CHEST_Y = 0.6;
const FRAME_S = 1 / 60;
/** The engine walks a tenth of a cell every 28 ms. */
const CELLS_PER_FRAME = (0.1 / 28) * (1000 / 60);

const players = [{ id: 'player1' }, { id: 'player2' }, { id: 'player3' }];

describe('the chase camera heading', () => {
  it('starts looking into the board, whatever facing the fighter spawned with', () => {
    expect(startHeading(1, 13, 'up').forward).toBe('down');
    expect(startHeading(11, 13, 'down').forward).toBe('up');
    // The spawn facing alone does not turn the camera.
    const heading = startHeading(1, 13, 'up');
    expect(followHeading(heading, 'up', 0)).toBe(heading);
  });

  it('follows a new walk within half a cell, but not a tap taken back', () => {
    let heading = startHeading(11, 13, 'up');
    // A tap left and straight back: no swing either way.
    heading = followHeading(heading, 'left', 0.2);
    heading = followHeading(heading, 'up', 0.2);
    expect(heading.forward).toBe('up');
    heading = followHeading(heading, 'left', 0.2);
    expect(heading.forward).toBe('up');
    heading = followHeading(heading, 'left', FOLLOW.dwellCells - 0.2);
    expect(heading.forward).toBe('left');
    // Well short of round 4's cell and a half.
    expect(FOLLOW.dwellCells).toBeLessThanOrEqual(0.5);
  });

  it('comes round only after a long walk toward the camera', () => {
    let heading = startHeading(11, 13, 'up');
    // Stepping back to let a blast pass keeps the view.
    heading = followHeading(heading, 'down', 2);
    expect(heading.forward).toBe('up');
    heading = followHeading(heading, 'down', FOLLOW.reverseCells - 2);
    expect(heading.forward).toBe('down');
  });
});

describe('the chase camera turn', () => {
  const frame = (patch: Partial<ChaseFrame>): ChaseFrame => ({
    facing: 'up',
    x: 7,
    y: 11,
    deltaSeconds: FRAME_S,
    reducedMotion: false,
    ...patch,
  });
  /** Walks the fighter `cells` cells `facing`, a frame at a time; the yaw each frame. */
  const walk = (
    view: ChaseView,
    facing: Direction,
    cells: number,
    patch: Partial<ChaseFrame> = {}
  ) => {
    const [dx, dy] = {
      up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
    }[facing];
    const yaws: number[] = [];
    for (let done = 0; done < cells; done += CELLS_PER_FRAME) {
      const x = view.x + dx * CELLS_PER_FRAME;
      const y = view.y + dy * CELLS_PER_FRAME;
      stepChaseView(view, frame({
        facing, x, y, ...patch,
      }));
      yaws.push(view.yaw);
    }
    return yaws;
  };
  const stand = (view: ChaseView, patch: Partial<ChaseFrame>, seconds: number) => {
    const yaws: number[] = [];
    for (let t = 0; t < seconds; t += FRAME_S) {
      stepChaseView(view, frame({ x: view.x, y: view.y, ...patch }));
      yaws.push(view.yaw);
    }
    return yaws;
  };
  const degrees = (radians: number) => (radians * 180) / Math.PI;

  it('eases a quarter turn in and out, at under half the old top speed', () => {
    const view = startChaseView(7, 11, 13, 'up');
    const yaws = [
      ...walk(view, 'right', FOLLOW.dwellCells + 0.05),
      ...stand(view, { facing: 'right' }, 1.5),
    ];
    const speeds = yaws.slice(1).map((yaw, index) => (yaw - yaws[index]) / FRAME_S);
    const peak = Math.max(...speeds.map(Math.abs));
    // The old exponential ease started at 7 x 90 degrees a second.
    expect(degrees(peak)).toBeLessThan(630 / 2);
    // It starts slow (eases in) instead of at its top speed...
    const first = speeds.findIndex((speed) => speed > 0);
    expect(speeds[first]).toBeLessThan(peak / 3);
    // ...is round within a second and a half, and never swings past.
    expect(view.yaw).toBeCloseTo(Math.PI / 2, 2);
    yaws.forEach((yaw) => expect(yaw).toBeLessThanOrEqual(Math.PI / 2 + 1e-6));
  });

  it('keeps the keys until the swing ends, while a held key walks on', () => {
    const view = startChaseView(7, 11, 13, 'up');
    walk(view, 'right', FOLLOW.dwellCells + 0.05);
    expect(view.heading.forward).toBe('right');
    // Past half way round on screen: "up" still walks up the board.
    while (view.yaw < Math.PI / 4 + 0.2) walk(view, 'right', CELLS_PER_FRAME);
    expect(chaseKeysForward(view)).toBe('up');
    // Round within the second.
    walk(view, 'right', 2.5);
    expect(chaseKeysForward(view)).toBe('right');
  });

  it('keeps going round when the fighter turns again mid-swing, the keys close behind', () => {
    const view = startChaseView(7, 11, 13, 'up');
    // Right, down and left in quick steps: the last one's short way round
    // from mid-swing would be back the way it came.
    const yaws: number[] = [];
    let keysLag = 0;
    const legs: [Direction, number][] = [
      ['right', 0.6], ['down', 0.6], ['left', 0.6], ['left', 5],
    ];
    legs.forEach(([facing, cells]) => {
      for (let done = 0; done < cells; done += CELLS_PER_FRAME) {
        walk(view, facing, CELLS_PER_FRAME);
        yaws.push(view.yaw);
        const off = view.yaw - FORWARD_YAW[chaseKeysForward(view)];
        keysLag = Math.max(keysLag, Math.abs(Math.atan2(Math.sin(off), Math.cos(off))));
      }
    });
    expect(view.heading.forward).toBe('left');
    expect(Math.sin(view.yaw)).toBeCloseTo(-1, 3);
    yaws.slice(1).forEach((yaw, index) => {
      const step = Math.atan2(Math.sin(yaw - yaws[index]), Math.cos(yaw - yaws[index]));
      expect(step).toBeGreaterThanOrEqual(-1e-9);
    });
    // The keys wait for each swing, but never stay a half turn from the picture.
    expect(degrees(keysLag)).toBeLessThan(105);
  });

  it('cuts straight to the new heading with reduced motion, keys and all', () => {
    const view = startChaseView(7, 11, 13, 'up');
    walk(view, 'right', FOLLOW.dwellCells + 0.05, { reducedMotion: true });
    expect(view.yaw).toBeCloseTo(Math.PI / 2);
    expect(chaseKeysForward(view)).toBe('right');
  });
});

describe('free look', () => {
  const frame = (patch: Partial<ChaseFrame>): ChaseFrame => ({
    facing: 'up',
    x: 7,
    y: 11,
    deltaSeconds: FRAME_S,
    reducedMotion: false,
    ...patch,
  });
  const look = (view: ChaseView, degrees: number) => stepChaseView(view, frame({
    x: view.x, y: view.y, facing: view.heading.lastFacing, look: (degrees * Math.PI) / 180,
  }));
  const walkRight = (view: ChaseView, cells: number, patch: Partial<ChaseFrame> = {}) => {
    for (let done = 0; done < cells; done += CELLS_PER_FRAME) {
      stepChaseView(view, frame({
        facing: 'right', x: view.x + CELLS_PER_FRAME, y: view.y, ...patch,
      }));
    }
  };

  it('turns the view by the look itself and holds it while the fighter walks', () => {
    const view = startChaseView(7, 11, 13, 'up');
    look(view, 30);
    expect(view.free).toBe(true);
    expect(view.yaw).toBeCloseTo(Math.PI / 6);
    walkRight(view, 2);
    expect(view.yaw).toBeCloseTo(Math.PI / 6);
  });

  it('moves the keys only once the view is well past half way to the next heading', () => {
    const view = startChaseView(7, 11, 13, 'up');
    look(view, 50);
    expect(chaseKeysForward(view)).toBe('up');
    look(view, 6);
    expect(chaseKeysForward(view)).toBe('right');
    // Back a little across 45 degrees: no flip back yet.
    look(view, -14);
    expect(chaseKeysForward(view)).toBe('right');
    look(view, -10);
    expect(chaseKeysForward(view)).toBe('up');
  });

  it('swings back behind the fighter the short way on a recenter, and tracks again', () => {
    const view = startChaseView(7, 11, 13, 'up');
    look(view, -150);
    walkRight(view, 1);
    let { yaw } = view;
    let turned = 0;
    stepChaseView(view, frame({
      facing: 'right', x: view.x, y: view.y, recenter: true,
    }));
    expect(view.free).toBe(false);
    for (let frames = 0; frames < 90; frames += 1) {
      turned += Math.atan2(Math.sin(view.yaw - yaw), Math.cos(view.yaw - yaw));
      ({ yaw } = view);
      walkRight(view, CELLS_PER_FRAME);
    }
    // From -150 degrees, behind a fighter facing right (+90) is 120 degrees
    // back the other way, not 240 on round.
    expect(turned).toBeCloseTo((-120 * Math.PI) / 180, 2);
    expect(Math.sin(view.yaw)).toBeCloseTo(1, 3);
    expect(chaseKeysForward(view)).toBe('right');
  });

  it(`comes back by itself after ${FOLLOW.returnCells} cells walked straight on without looking round`, () => {
    const view = startChaseView(7, 11, 13, 'up');
    look(view, 90);
    walkRight(view, FOLLOW.returnCells - 1);
    // A turn starts the count again.
    stepChaseView(view, frame({ facing: 'up', x: view.x, y: view.y - 0.1 }));
    walkRight(view, FOLLOW.returnCells - 0.5);
    expect(view.free).toBe(true);
    // So does a look.
    look(view, 1);
    walkRight(view, FOLLOW.returnCells - 0.5);
    expect(view.free).toBe(true);
    walkRight(view, 0.6);
    expect(view.free).toBe(false);
    expect(view.heading.forward).toBe('right');
  });
});

describe('the chase camera rig', () => {
  it('sits behind the fighter and aims ahead of them', () => {
    // Looking east (+x): the eye is west of the fighter, the aim east.
    const { eye, aim } = chasePose(2, 3, Math.PI / 2);
    expect(eye[0]).toBeCloseTo(2 - CHASE.back);
    expect(eye[2]).toBeCloseTo(3);
    expect(aim[0]).toBeCloseTo(2 + CHASE.ahead);
  });

  describe('at the board\'s edge', () => {
    // A 15 x 13 board's slab (world units); the fighter on the first row,
    // looking down the board, with the border row and the trees behind them.
    const bounds = {
      minX: -7.55, maxX: 7.55, minZ: -5.05, maxZ: 7.55,
    };
    const [x, z] = [-6, -3.5];
    /** The angle between where the camera looks and the fighter's chest. */
    const chestOffAxis = ({ eye, aim }: { eye: number[]; aim: number[] }) => {
      const view = new THREE.Vector3(aim[0] - eye[0], aim[1] - eye[1], aim[2] - eye[2]);
      const chest = new THREE.Vector3(x - eye[0], CHASE_PIVOT_Y - eye[1], z - eye[2]);
      return view.angleTo(chest);
    };

    it('keeps the eye over the board at full height, and the fighter where it was on screen', () => {
      [16 / 9, 0.45].forEach((aspect) => {
        const rig = chaseRigFor(aspect);
        const full = chasePose(x, z, Math.PI, rig);
        const kept = chasePose(x, z, Math.PI, rig, bounds);
        // The full boom hung the eye past the slab, over the scenery round it.
        expect(full.eye[2]).toBeLessThan(bounds.minZ);
        expect(kept.eye[2]).toBeCloseTo(bounds.minZ);
        expect(kept.eye[1]).toBe(rig.height);
        expect(chestOffAxis(kept)).toBeCloseTo(chestOffAxis(full), 6);
        // Looking over the border row: a cell behind the fighter, the line
        // to the chest is well above the full boom's.
        const over = (pose: { eye: number[] }) => CHASE_PIVOT_Y
          + ((pose.eye[1] - CHASE_PIVOT_Y) * 1) / (z - pose.eye[2]);
        expect(over(kept)).toBeGreaterThan(over(full) + 0.8);
      });
    });

    it('leaves the boom whole away from the edge', () => {
      expect(chasePose(0, 2, Math.PI, chaseRigFor(16 / 9), bounds))
        .toEqual(chasePose(0, 2, Math.PI, chaseRigFor(16 / 9)));
    });
  });

  it('sees the fighter over a wall right behind them, on wide and tall screens', () => {
    // The wall cell behind starts half a cell back; its top is the low point.
    [16 / 9, 0.45].forEach((aspect) => {
      const height = sightHeightBehind(0.5, FIGHTER_CHEST_Y, chaseRigFor(aspect));
      expect(height).toBeGreaterThan(WALL_HEIGHT);
    });
  });
});

describe('screen shake in the chase view', () => {
  /** How far (share of the screen's width) a sideways jolt of `shift` moves the fighter. */
  const joltOnScreen = (
    eye: [number, number, number],
    aim: [number, number, number],
    fov: number,
    shift: number
  ) => {
    const camera = new THREE.PerspectiveCamera(fov, 16 / 9, 0.1, 200);
    const at = (dx: number) => {
      camera.position.set(eye[0] + dx, eye[1], eye[2]);
      camera.lookAt(aim[0] + dx, aim[1], aim[2]);
      camera.updateMatrixWorld();
      return new THREE.Vector3(0, FIGHTER_CHEST_Y, 0).project(camera).x / 2;
    };
    return Math.abs(at(shift) - at(0));
  };

  it('moves the picture round the fighter about as far as the overhead view does', () => {
    const shift = 0.18;
    const overhead = joltOnScreen([0, 13.2, 9.6], [0, 0, 0], CAMERA_FOV_DEG, shift);
    const { eye, aim } = chasePose(0, 0, 0);
    const chase = joltOnScreen(eye, aim, CHASE.fovDeg, shift * CHASE.shake);
    expect(chase / overhead).toBeGreaterThan(0.8);
    expect(chase / overhead).toBeLessThan(1.25);
    // Unscaled, the near camera would shake about three times as hard.
    expect(joltOnScreen(eye, aim, CHASE.fovDeg, shift) / overhead).toBeGreaterThan(2.4);
  });
});

describe('the fog in front of the chase camera', () => {
  it('starts past the whole board when the camera looks south from the north edge', () => {
    // Board 15 x 13 cells; the eye over the north edge, looking down the board.
    const board = {
      minX: -7.5, maxX: 7.5, minZ: -5, maxZ: 8,
    };
    const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 200);
    // The fighter 3.4 cells in, the eye behind them over the north edge.
    camera.position.set(0, CHASE.height, -2.1 - CHASE.back);
    camera.lookAt(0, CHASE.aimY, -2.1 + CHASE.ahead);
    camera.updateMatrixWorld();
    const forward = camera.getWorldDirection(new THREE.Vector3());
    const fighterDepth = new THREE.Vector3(0, FIGHTER_CHEST_Y, -2.1)
      .sub(camera.position)
      .dot(forward);
    // The old measure, from the north edge, put the fog in front of the fighter.
    expect(farEdgeViewDepth(camera, board.minZ) + FOG_NEAR_PAD).toBeLessThan(fighterDepth);
    // The south corners are about 13 cells ahead: the fog starts past them.
    expect(farCornerViewDepth(camera, board)).toBeGreaterThan(12);
  });
});

describe('the key light\'s shadows in the chase view', () => {
  // Board 15 x 13 cells, as in the fog test above.
  const board = {
    minX: -7.5, maxX: 7.5, minZ: -5, maxZ: 8,
  };
  /** Whether the light's camera, set up as three sets it up, holds every slab corner. */
  const coversSlab = (box: ShadowBox) => {
    const [lx, ly, lz] = KEY_LIGHT_POSITION;
    const light = new THREE.OrthographicCamera(-box.half, box.half, box.half, -box.half, 1, 80);
    light.position.set(box.x + lx, ly, box.z + lz);
    light.lookAt(box.x, 0, box.z);
    light.updateMatrixWorld();
    return [board.minX, board.maxX].every((x) => [board.minZ, board.maxZ].every((z) => {
      const corner = new THREE.Vector3(x, 0, z).applyMatrix4(light.matrixWorldInverse);
      return Math.abs(corner.x) <= box.half && Math.abs(corner.y) <= box.half;
    }));
  };

  it('fall across the whole board, not only round where the camera looks', () => {
    // The fighter on the top-left spawn cell, looking down the board.
    const camera = new THREE.PerspectiveCamera(CHASE.fovDeg, 16 / 9, 0.1, 200);
    camera.position.set(-6, CHASE.height, -3.5 - CHASE.back);
    camera.lookAt(-6, CHASE.aimY, -3.5 + CHASE.ahead);
    camera.updateMatrixWorld();
    const ground = groundAim(camera, new THREE.Vector3());
    const distance = camera.position.distanceTo(ground);
    const box = (chase: number) => shadowBoxFor(
      ground.x,
      ground.z,
      distance,
      board,
      chase,
      { x: 0, z: 0, half: 0 }
    );
    // The overhead view's box round the aim left the far right without shadows.
    expect(coversSlab(box(0))).toBe(false);
    expect(coversSlab(box(1))).toBe(true);
    // No coarser than the overhead view's own box over this board.
    expect(box(1).half).toBeLessThanOrEqual(shadowHalfFor(Math.hypot(13.2, 9.6)));
  });

  it('leave the overhead view\'s box as it was', () => {
    expect(shadowBoxFor(1, 2, 16, board, 0, { x: 0, z: 0, half: 0 }))
      .toEqual({ x: 1, z: 2, half: shadowHalfFor(16) });
  });
});

describe('who the chase camera follows', () => {
  const local = (controllers: GameConfig['controllers']) => ({
    numPlayers: 3, controllers,
  }) as GameConfig;

  it('follows the one human against CPUs, and nobody when humans share the screen', () => {
    expect(chasedSeat(local(['human', 'cpu-normal', 'cpu-normal'] as never), players, null)).toBe(0);
    expect(chasedSeat(local(['cpu-normal', 'human', 'cpu-normal'] as never), players, null)).toBe(1);
    expect(chasedSeat(local(['human', 'human', 'cpu-normal'] as never), players, null)).toBeNull();
  });

  it('follows its own seat online', () => {
    expect(chasedSeat(local(['human', 'human', 'human'] as never), players, 2)).toBe(2);
    expect(chasedSeat(local(['human', 'human', 'human'] as never), players, 5)).toBeNull();
  });
});
