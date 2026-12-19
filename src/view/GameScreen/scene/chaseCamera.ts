import { Direction, PlayerState } from '../../../engine/types';
import { GameConfig } from '../../../engine';
import { isCpuSlot } from '../../../ai/controllers';
import type { ChaseControls } from '../../../input/chaseSteering';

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
  /**
   * How stiff the spring that swings the camera round to a new heading is
   * (1/s, critically damped): a quarter turn eases in and out over about
   * half a second and peaks near 300 degrees a second. The old exponential
   * ease started at full speed, about 630 degrees a second for a quarter.
   */
  turnSpring: 9,
  /** How fast it blends between the overhead view and the chase (1/s). */
  blendRate: 2.6,
  /**
   * Screen shake in the chase view, as a share of the overhead view's. The
   * fighter is about 4.3 cells from this eye and about 16 from the overhead
   * one, so the same jolt moved the picture round them about three times
   * as far (2.1% of the width against 0.7%): a third keeps it the same.
   */
  shake: 0.33,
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
const CLOCKWISE: readonly Direction[] = ['up', 'right', 'down', 'left'];
const QUARTER = Math.PI / 2;

export type ChaseHeading = {
  /** Where the camera looks, and so what the up key means. */
  forward: Direction;
  /** The fighter's facing the heading last saw, so only a change turns it. */
  lastFacing: Direction | undefined;
  /** Cells walked since `lastFacing` last changed (lazy follow's commit). */
  travelled: number;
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
  return { forward: y < (mapHeight - 1) / 2 ? 'down' : 'up', lastFacing: facing, travelled: 0 };
}

/**
 * Lazy follow (input/chaseSteering.ts `lazy`): the camera turns to a new way
 * only once the fighter has walked this many cells along it, and turns round
 * only after a longer walk back toward it. A tap, a dodge into an alcove or a
 * step back to let a blast pass leaves the view where it was. In a scripted
 * trial (a pillar maze, nine reaction times) every distance from 1.3 to 1.8
 * cells made no wrong turns; 1.2 or less turned on short legs and flipped the
 * keys (they flip halfway through the swing) just as a player pressed for the
 * next junction on what the old view showed. A cell and a half sits in the
 * middle. Turning round waits for 3 cells, past a two-cell retreat.
 */
export const LAZY = { turnCells: 1.5, reverseCells: 3 } as const;

/**
 * Lazy follow's heading: the fighter's facing once they have kept walking
 * that way far enough (`stepCells`: how far they moved since the last call,
 * in cells). A change of facing starts the count again from that step, so a
 * zigzag never turns the camera.
 */
export function lazyHeading(
  heading: ChaseHeading,
  facing: Direction | undefined,
  stepCells: number,
  lazy: { turnCells: number; reverseCells: number } = LAZY
): ChaseHeading {
  if (facing === undefined) return heading;
  const travelled = (facing === heading.lastFacing ? heading.travelled : 0) + stepCells;
  const reverse = facing === OPPOSITE[heading.forward];
  const commit = facing !== heading.forward
    && travelled >= (reverse ? lazy.reverseCells : lazy.turnCells);
  if (!commit && facing === heading.lastFacing && stepCells === 0) return heading;
  return { forward: commit ? facing : heading.forward, lastFacing: facing, travelled };
}

/**
 * The yaw change from heading `from` to `to`: a quarter either way, or for a
 * half turn the way the camera already turns (`turning`, its yaw speed), so
 * two quick turns the same way keep going round instead of doubling back.
 */
export function headingTurn(from: Direction, to: Direction, turning = 0): number {
  const quarters = (CLOCKWISE.indexOf(to) - CLOCKWISE.indexOf(from) + 4) % 4;
  if (quarters === 2) return turning < 0 ? -Math.PI : Math.PI;
  return quarters === 3 ? -QUARTER : quarters * QUARTER;
}

/** The heading nearest a drawn yaw. */
export function nearestHeading(yaw: number): Direction {
  return CLOCKWISE[((Math.round(yaw / QUARTER) % 4) + 4) % 4];
}

/**
 * What the chase camera keeps between frames: the heading it follows, the
 * yaw it draws and how fast that turns (radians a second), the yaw the turn
 * is heading for (not wrapped, so a turn keeps its way round), and the
 * fighter's drawn cell last frame (lazy follow measures the walk).
 */
export type ChaseView = {
  heading: ChaseHeading;
  yaw: number;
  yawSpeed: number;
  targetYaw: number;
  x: number;
  y: number;
};

/** The view at the start of a round, already looking into the board. */
export function startChaseView(
  x: number,
  y: number,
  mapHeight: number,
  facing: Direction | undefined
): ChaseView {
  const heading = startHeading(y, mapHeight, facing);
  const yaw = FORWARD_YAW[heading.forward];
  return {
    heading, yaw, yawSpeed: 0, targetYaw: yaw, x, y,
  };
}

export type ChaseFrame = {
  controls: ChaseControls;
  /** The fighter's engine facing and drawn cell. */
  facing: Direction | undefined;
  x: number;
  y: number;
  /** Manual camera: where the player has turned it (input/chaseSteering.ts). */
  turnedTo?: Direction;
  deltaSeconds: number;
  /** Turns cut straight to the new heading instead of swinging round. */
  reducedMotion: boolean;
};

/**
 * One frame of the chase view, in place (the camera rig calls it every
 * frame, so it allocates only when the heading changes). The heading comes
 * from the player's own turns (manual) or the fighter's walk (lazy); the yaw
 * then swings toward it on a critically damped spring (CHASE.turnSpring),
 * which eases in and out and carries its speed into a second turn instead
 * of jerking.
 */
/* eslint-disable no-param-reassign -- the view is per-frame camera state, stepped in place */
export function stepChaseView(view: ChaseView, frame: ChaseFrame): ChaseView {
  const before = view.heading.forward;
  if (frame.controls === 'manual') {
    if (frame.turnedTo && frame.turnedTo !== before) {
      view.heading = { ...view.heading, forward: frame.turnedTo };
    }
  } else {
    const step = Math.hypot(frame.x - view.x, frame.y - view.y);
    // A jump of more than a cell in one frame (a teleport, a replay seek)
    // is no walk: it must not count toward turning the camera.
    view.heading = lazyHeading(view.heading, frame.facing, step > 1 ? 0 : step);
  }
  view.x = frame.x;
  view.y = frame.y;
  if (view.heading.forward !== before) {
    view.targetYaw += headingTurn(before, view.heading.forward, view.yawSpeed);
  }
  if (frame.reducedMotion) {
    view.yaw = view.targetYaw;
    view.yawSpeed = 0;
  } else {
    const stiffness = CHASE.turnSpring;
    const offset = view.yaw - view.targetYaw;
    const decay = Math.exp(-stiffness * frame.deltaSeconds);
    const pull = (view.yawSpeed + stiffness * offset) * frame.deltaSeconds;
    view.yaw = view.targetYaw + (offset + pull) * decay;
    view.yawSpeed = (view.yawSpeed - stiffness * pull) * decay;
  }
  // Whole turns change nothing: keep the numbers small.
  const turns = Math.round(view.targetYaw / (Math.PI * 2));
  if (turns !== 0) {
    view.yaw -= turns * Math.PI * 2;
    view.targetYaw -= turns * Math.PI * 2;
  }
  return view;
}
/* eslint-enable no-param-reassign */

/**
 * The heading the direction keys follow. Manual: the player's own turn, at
 * once, since they know where they turned. Lazy: the heading nearest the
 * drawn yaw, so a key means what the picture shows, and flips halfway
 * through a swing rather than the moment the camera decides to turn.
 */
export function chaseKeysForward(view: ChaseView, controls: ChaseControls): Direction {
  return controls === 'manual' ? view.heading.forward : nearestHeading(view.yaw);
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

/** The ground rectangle (world units) the chase camera's eye stays over: the board's slab. */
export type ChaseBounds = { minX: number; maxX: number; minZ: number; maxZ: number };

/** The fighter's chest: a shortened boom keeps it where it was on screen. */
export const CHASE_PIVOT_Y = 0.6;
/** The boom never shortens below this share of its length. */
export const CHASE_MIN_BOOM = 0.3;

/**
 * The share of the boom that keeps the eye over `bounds` (1 when it is
 * already over them), for a fighter at (x, z) and a boom reaching (dx, dz)
 * behind them on the ground.
 */
function boomInside(x: number, z: number, dx: number, dz: number, bounds: ChaseBounds): number {
  let share = 1;
  if (x + dx < bounds.minX) share = Math.min(share, (bounds.minX - x) / dx);
  if (x + dx > bounds.maxX) share = Math.min(share, (bounds.maxX - x) / dx);
  if (z + dz < bounds.minZ) share = Math.min(share, (bounds.minZ - z) / dz);
  if (z + dz > bounds.maxZ) share = Math.min(share, (bounds.maxZ - z) / dz);
  return Math.max(CHASE_MIN_BOOM, share);
}

/**
 * The camera for a fighter at world (x, z), looking along `yaw`. With
 * `bounds`, the eye stays over the board. Near its edge the full boom hung
 * the eye over the trees and houses round the board (and the tall border
 * row itself), which stood between it and the fighter at most round
 * starts. There the boom shortens and the eye keeps its height, so it looks
 * down over that border, and the view tips down by as much as the line to
 * the fighter's chest steepened: the fighter keeps its place on screen.
 * Nothing is lowered or hidden.
 */
export function chasePose(
  x: number,
  z: number,
  yaw: number,
  rig: ChaseRig = chaseRigFor(16 / 9),
  bounds: ChaseBounds | null = null
): ChasePose {
  const forwardX = Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);
  const share = bounds ? boomInside(x, z, -forwardX * rig.back, -forwardZ * rig.back, bounds) : 1;
  const back = rig.back * share;
  // How far below the view's centre the chest sits with the full boom.
  const chestBelow = Math.atan2(rig.height - CHASE_PIVOT_Y, rig.back)
    - Math.atan2(rig.height - CHASE.aimY, rig.back + CHASE.ahead);
  const pitch = Math.atan2(rig.height - CHASE_PIVOT_Y, back) - chestBelow;
  // From the eye to the aim, along the ground (back + ahead for the full boom).
  const reach = (rig.height - CHASE.aimY) / Math.tan(pitch);
  return {
    eye: [x - forwardX * back, rig.height, z - forwardZ * back],
    aim: [x + forwardX * (reach - back), CHASE.aimY, z + forwardZ * (reach - back)],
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
 * How far the chase view is blended in (0 is the overhead view, 1 the chase
 * view), as the camera rig last drew it, for the scene parts that differ
 * between the two views: the city cut-away and the key light's shadow box.
 *
 * Nothing is lowered or hidden for the chase view: it is a 3D view, so
 * buildings and landmarks keep their full height in it.
 */
export const chaseSight = { blend: 0 };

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
