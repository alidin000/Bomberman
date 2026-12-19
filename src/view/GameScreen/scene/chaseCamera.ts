import { Direction, PlayerState } from '../../../engine/types';
import { GameConfig } from '../../../engine';
import { isCpuSlot } from '../../../ai/controllers';

/**
 * The chase camera: low behind one fighter, looking the way they last chose
 * to go. It is a view only (and steers that player's keys, see
 * input/chaseSteering.ts); the engine never knows it is on.
 *
 * World units are cells. The figure stands on the floor (y 0) with its chest
 * at about 0.6 and its head at about 1.15; walls are 0.94 tall.
 */
export const CHASE = {
  /** Cells behind the fighter. */
  back: 3.4,
  /** Eye height above the floor. */
  height: 3.3,
  /** The aim sits this many cells ahead of the fighter... */
  ahead: 2.2,
  /** ...this high, so the fighter stands in the lower third of the screen. */
  aimY: 0.4,
  /** Wider than the overhead 48 degrees, to see the side lanes. */
  fovDeg: 58,
  /**
   * A portrait phone shows a narrow slice at the same field of view: there the
   * camera sits this much further back and higher, and sees wider.
   */
  portrait: { back: 4.4, height: 4.6, fovDeg: 70 },
  /** How fast the camera swings round to a new heading (1/s). */
  turnRate: 7,
  /** How fast it blends between the overhead view and the chase (1/s). */
  blendRate: 2.6,
} as const;

/** Yaw for each heading: 0 looks up the board (-z), as the overhead view does. */
export const FORWARD_YAW: Record<Direction, number> = {
  up: 0,
  right: Math.PI / 2,
  down: Math.PI,
  left: -Math.PI / 2,
};

const OPPOSITE: Record<Direction, Direction> = {
  up: 'down', down: 'up', left: 'right', right: 'left',
};

export type ChaseHeading = {
  /** Where the camera looks, and so what the up key means. */
  forward: Direction;
  /** The fighter's facing the heading last saw, so only a change turns it. */
  lastFacing: Direction | undefined;
};

/**
 * A fresh heading at the start of a round: look into the board along its
 * length, not at the wall behind the spawn. The facing a fighter spawns with
 * is noted but does not turn the camera.
 */
export function startHeading(
  y: number,
  mapHeight: number,
  facing: Direction | undefined
): ChaseHeading {
  return { forward: y < (mapHeight - 1) / 2 ? 'down' : 'up', lastFacing: facing };
}

/**
 * Follow the fighter's facing when it changes, except a reversal: stepping
 * back (the down key) walks toward the camera instead of swinging it round
 * 180 degrees, which would flip what every key means mid-step.
 */
export function nextHeading(heading: ChaseHeading, facing: Direction | undefined): ChaseHeading {
  if (facing === undefined || facing === heading.lastFacing) return heading;
  const forward = facing === OPPOSITE[heading.forward] ? heading.forward : facing;
  return { forward, lastFacing: facing };
}

/** Eases `current` toward `target` the short way round. */
export function turnYaw(
  current: number,
  target: number,
  deltaSeconds: number,
  rate: number = CHASE.turnRate
): number {
  const turn = Math.PI * 2;
  const diff = ((((target - current) % turn) + turn * 1.5) % turn) - Math.PI;
  return current + diff * (1 - Math.exp(-deltaSeconds * rate));
}

export type ChaseRig = { back: number; height: number; fovDeg: number };

/** The rig for a screen shape: landscape at 1.2 and wider, portrait at 0.6 and narrower. */
export function chaseRigFor(aspect: number): ChaseRig {
  const portrait = Math.min(1, Math.max(0, (1.2 - aspect) / 0.6));
  const mix = (wide: number, tall: number) => wide + (tall - wide) * portrait;
  return {
    back: mix(CHASE.back, CHASE.portrait.back),
    height: mix(CHASE.height, CHASE.portrait.height),
    fovDeg: mix(CHASE.fovDeg, CHASE.portrait.fovDeg),
  };
}

export type ChasePose = {
  eye: [number, number, number];
  aim: [number, number, number];
};

/** The camera for a fighter at world (x, z), looking along `yaw`. */
export function chasePose(
  x: number,
  z: number,
  yaw: number,
  rig: ChaseRig = chaseRigFor(16 / 9)
): ChasePose {
  const forwardX = Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);
  return {
    eye: [x - forwardX * rig.back, rig.height, z - forwardZ * rig.back],
    aim: [x + forwardX * CHASE.ahead, CHASE.aimY, z + forwardZ * CHASE.ahead],
  };
}

/**
 * How high the line from the eye to a point on the fighter at `pointY` is
 * `cellsBehind` cells behind the fighter. Above a wall's 0.94 means a wall
 * there does not hide that point.
 */
export function sightHeightBehind(
  cellsBehind: number,
  pointY: number,
  rig: ChaseRig = chaseRigFor(16 / 9)
): number {
  return pointY + (rig.height - pointY) * (cellsBehind / rig.back);
}

/**
 * The line of sight from the chase camera to its fighter, on the ground plane,
 * for scenery that could stand in it (StageLandmarks). The camera rig writes
 * it every frame; `active` is off whenever the chase view is.
 */
export const chaseSight = {
  active: false, eyeX: 0, eyeZ: 0, x: 0, z: 0,
};

/** Scenery this close to the sight line (cells) is hidden while the chase view is on... */
export const SIGHT_CLEARANCE = 1.7;
/** ...and this close to the eye, where even a tree off the line fills the screen. */
export const EYE_CLEARANCE = 2.6;

/**
 * True when scenery standing at world (x, z) would hide the fighter: near the
 * ground line from the eye to the fighter (just past the fighter included),
 * or right beside the eye.
 */
export function blocksChaseSight(
  x: number,
  z: number,
  sight: typeof chaseSight = chaseSight
): boolean {
  if (!sight.active) return false;
  const lineX = sight.x - sight.eyeX;
  const lineZ = sight.z - sight.eyeZ;
  const length2 = lineX * lineX + lineZ * lineZ;
  const toX = x - sight.eyeX;
  const toZ = z - sight.eyeZ;
  if (toX * toX + toZ * toZ < EYE_CLEARANCE * EYE_CLEARANCE) return true;
  if (length2 === 0) return false;
  const t = (toX * lineX + toZ * lineZ) / length2;
  if (t < 0 || t > 1.15) return false;
  const offX = toX - lineX * t;
  const offZ = toZ - lineZ * t;
  return offX * offX + offZ * offZ < SIGHT_CLEARANCE * SIGHT_CLEARANCE;
}

/**
 * The player this screen's chase camera follows: an online screen's own seat,
 * or the one human seat of a local match (CPU seats do not count). Two or more
 * humans share one screen: no chase (that would need split screen).
 */
export function chasedSeat(
  config: GameConfig,
  players: readonly Pick<PlayerState, 'id'>[],
  ownSeat: number | null
): number | null {
  if (ownSeat !== null) return ownSeat < players.length ? ownSeat : null;
  let human: number | null = null;
  for (let slot = 0; slot < players.length; slot += 1) {
    if (!isCpuSlot(config, slot)) {
      if (human !== null) return null;
      human = slot;
    }
  }
  return human;
}
