import * as THREE from 'three';
import { GameConfig } from '../../../engine/types';
import {
  CHASE, blocksChaseSight, chasePose, chaseRigFor, chasedSeat, nextHeading, sightHeightBehind,
  startHeading,
} from './chaseCamera';
import { FOG_NEAR_PAD, farCornerViewDepth, farEdgeViewDepth } from './StageAtmosphere';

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

describe('scenery in the line of sight', () => {
  const sight = {
    active: true, eyeX: 0, eyeZ: 0, x: 0, z: -4,
  };

  it('hides what stands between the eye and the fighter, and beside the eye', () => {
    expect(blocksChaseSight(0.5, -2, sight)).toBe(true);
    expect(blocksChaseSight(2, 0.5, sight)).toBe(true);
  });

  it('keeps what stands well beside the line or past the fighter, and everything overhead', () => {
    expect(blocksChaseSight(3.5, -3, sight)).toBe(false);
    expect(blocksChaseSight(0, -8, sight)).toBe(false);
    expect(blocksChaseSight(0.5, -2, { ...sight, active: false })).toBe(false);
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
