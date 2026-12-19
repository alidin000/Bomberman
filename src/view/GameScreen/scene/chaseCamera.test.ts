import * as THREE from 'three';
import { GameConfig } from '../../../engine/types';
import {
  CHASE, chasePose, chaseRigFor, chasedSeat, nextHeading, sightHeightBehind,
  startHeading,
} from './chaseCamera';
import {
  FOG_NEAR_PAD, KEY_LIGHT_POSITION, ShadowBox, farCornerViewDepth, farEdgeViewDepth, groundAim,
  shadowBoxFor, shadowHalfFor,
} from './StageAtmosphere';

const WALL_HEIGHT = 0.94;
const FIGHTER_CHEST_Y = 0.6;

const players = [{ id: 'player1' }, { id: 'player2' }, { id: 'player3' }];

describe('the chase camera heading', () => {
  it('starts looking into the board, whatever facing the fighter spawned with', () => {
    expect(startHeading(1, 13, 'up').forward).toBe('down');
    expect(startHeading(11, 13, 'down').forward).toBe('up');
    // The spawn facing alone does not turn the camera.
    const heading = startHeading(1, 13, 'up');
    expect(nextHeading(heading, 'up')).toBe(heading);
  });

  it('turns with the fighter, but stepping back does not swing it round', () => {
    let heading = startHeading(11, 13, undefined);
    heading = nextHeading(heading, 'left');
    expect(heading.forward).toBe('left');
    // Back (the down key) walks toward the camera.
    heading = nextHeading(heading, 'right');
    expect(heading.forward).toBe('left');
    // Forward again, then a real turn.
    heading = nextHeading(heading, 'left');
    expect(heading.forward).toBe('left');
    heading = nextHeading(heading, 'up');
    expect(heading.forward).toBe('up');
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

  it('sees the fighter over a wall right behind them, on wide and tall screens', () => {
    // The wall cell behind starts half a cell back; its top is the low point.
    [16 / 9, 0.45].forEach((aspect) => {
      const height = sightHeightBehind(0.5, FIGHTER_CHEST_Y, chaseRigFor(aspect));
      expect(height).toBeGreaterThan(WALL_HEIGHT);
    });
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
