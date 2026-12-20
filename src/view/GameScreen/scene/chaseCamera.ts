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
  /**
   * How stiff the spring that swings the camera round to a new heading is
   * (1/s, critically damped): a quarter turn eases in and out, is half way
   * round in a quarter second and all but done in 0.7 s, and peaks near 230
   * degrees a second. The old exponential ease started at full speed, about
   * 630 degrees a second for a quarter.
   */
  turnSpring: 7,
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

/** `angle` (radians) brought into -pi..pi. */
export function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export type ChaseHeading = {
  /** The way the camera tracks: the fighter's walk. */
  forward: Direction;
  /** The fighter's facing the heading last saw, so only a change turns it. */
  lastFacing: Direction | undefined;
  /** Cells walked since `lastFacing` last changed. */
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
 * What a direction key means while the tracking camera swings round to a
 * new heading:
 * - `drawn`: the heading nearest the picture, so keys flip halfway round;
 * - `target`: the heading it swings to, from the moment it starts;
 * - `settled`: the heading it swung from, until the swing has ended.
 */
export type FollowKeys = 'drawn' | 'target' | 'settled';

export type FollowTuning = {
  /** Cells the fighter walks a new way before the camera turns to it. */
  dwellCells: number;
  /** Turning round (toward the camera) waits for a longer walk back. */
  reverseCells: number;
  keys: FollowKeys;
  /**
   * Free look comes back behind the fighter once they have walked this many
   * cells without the player looking round (Infinity: never by itself).
   */
  returnCells: number;
  /** Whether a change of the fighter's facing restarts that count. */
  returnResetsOnTurn: boolean;
};

/**
 * Tracking. The camera starts turning once the fighter has walked half a
 * cell the new way (about 0.15 s, so a tap that is taken back at once
 * swings nothing), and swings on a soft spring (CHASE.turnSpring). Turning
 * round waits for three cells walked back, past a two-cell retreat. The
 * keys keep their meaning until the swing has ended: a player who saw it
 * come half way round has caught up by then. Free look eases back behind
 * the fighter once they walk five cells straight on without looking round.
 *
 * Picked with a scripted trial: a simulated player walks two routes
 * through a pillar maze at nine reaction times (160 to 400 ms), pressing
 * keys for the view as they saw it. Keys that follow the picture made about
 * four times the wrong turns; a return that ignored turns, or came after
 * fewer cells, made wrong turns where five straight cells made none.
 */
export const FOLLOW: FollowTuning = {
  dwellCells: 0.5,
  reverseCells: 3,
  keys: 'settled',
  returnCells: 5,
  returnResetsOnTurn: true,
};

/** How far past halfway the free-look view turns before the keys follow it. */
export const LOOK_HYSTERESIS = (10 * Math.PI) / 180;
/** A swing this close to its heading has ended (`settled` keys). */
const SETTLED = (4 * Math.PI) / 180;
/**
 * `settled` keys never lag the picture by more than this: in a chain of
 * quick turns the swing may not end before the next, and the keys must not
 * stay a half turn from what the player sees.
 */
const KEYS_LAG = QUARTER + LOOK_HYSTERESIS;

/**
 * The tracking heading: the fighter's facing once they have walked that way
 * `follow.dwellCells` (`stepCells`: how far they moved since the last call,
 * in cells). A change of facing starts the count again from that step, so a
 * zigzag of taps never turns the camera back and forth.
 */
export function followHeading(
  heading: ChaseHeading,
  facing: Direction | undefined,
  stepCells: number,
  follow: Pick<FollowTuning, 'dwellCells' | 'reverseCells'> = FOLLOW
): ChaseHeading {
  if (facing === undefined) return heading;
  const travelled = (facing === heading.lastFacing ? heading.travelled : 0) + stepCells;
  const reverse = facing === OPPOSITE[heading.forward];
  const commit = facing !== heading.forward
    && travelled >= (reverse ? follow.reverseCells : follow.dwellCells);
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
 * The heading the keys follow in free look: the one nearest the view, but
 * only once the view is `LOOK_HYSTERESIS` past halfway to it, so a view
 * held near 45 degrees does not flip the keys back and forth.
 */
export function lookKeys(yaw: number, keys: Direction): Direction {
  const off = Math.abs(wrapAngle(yaw - FORWARD_YAW[keys]));
  return off <= QUARTER / 2 + LOOK_HYSTERESIS ? keys : nearestHeading(yaw);
}

/**
 * What the chase camera keeps between frames: the heading it tracks, the
 * yaw it draws and how fast that turns (radians a second), the yaw the turn
 * is heading for (not wrapped, so a turn keeps its way round), the
 * fighter's drawn cell last frame, whether the player has it in free look
 * (and how far the fighter walked since they last looked round), and the
 * heading the direction keys follow.
 */
export type ChaseView = {
  heading: ChaseHeading;
  yaw: number;
  yawSpeed: number;
  targetYaw: number;
  x: number;
  y: number;
  free: boolean;
  freeWalk: number;
  keys: Direction;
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
    heading,
    yaw,
    yawSpeed: 0,
    targetYaw: yaw,
    x,
    y,
    free: false,
    freeWalk: 0,
    keys: heading.forward,
  };
}

/** The heading the direction keys follow after this frame (see FollowKeys and lookKeys). */
function chaseKeys(view: ChaseView, rule: FollowKeys): Direction {
  if (view.free) return lookKeys(view.yaw, view.keys);
  if (rule === 'target') return view.heading.forward;
  if (rule === 'settled') {
    if (Math.abs(wrapAngle(view.yaw - view.targetYaw)) < SETTLED) return view.heading.forward;
    const lag = Math.abs(wrapAngle(view.yaw - FORWARD_YAW[view.keys]));
    return lag > KEYS_LAG ? nearestHeading(view.yaw) : view.keys;
  }
  return nearestHeading(view.yaw);
}

export type ChaseFrame = {
  /** The fighter's engine facing and drawn cell. */
  facing: Direction | undefined;
  x: number;
  y: number;
  /** How far the player turned the camera since the last frame (radians, right is +). */
  look?: number;
  /** The player asked for the view from behind the fighter. */
  recenter?: boolean;
  deltaSeconds: number;
  /** Swings cut straight to the new heading instead. */
  reducedMotion: boolean;
};

/**
 * One frame of the chase view, in place (the camera rig calls it every
 * frame, so it allocates only when the heading changes).
 *
 * Tracking: the heading follows the fighter's walk (`followHeading`), and
 * the yaw swings toward it on a critically damped spring
 * (CHASE.turnSpring), which eases in and out and carries its speed into a
 * second turn instead of jerking.
 *
 * Free look: any look input turns the drawn yaw directly, with nothing
 * eased, as a mouse does in a third-person game. A recenter (or, with
 * FOLLOW.returnCells, a walk without looking round) swings back to behind
 * the fighter and tracks again.
 */
/* eslint-disable no-param-reassign -- the view is per-frame camera state, stepped in place */
export function stepChaseView(
  view: ChaseView,
  frame: ChaseFrame,
  follow: FollowTuning = FOLLOW
): ChaseView {
  const step = Math.hypot(frame.x - view.x, frame.y - view.y);
  // A jump of more than a cell in one frame (a teleport, a replay seek)
  // is no walk: it must not count toward turning the camera.
  const walked = step > 1 ? 0 : step;
  view.x = frame.x;
  view.y = frame.y;
  const look = frame.look ?? 0;
  if (look !== 0) {
    // From the drawn view, mid-swing too: it stops where the player took it.
    view.free = true;
    view.yaw += look;
    view.targetYaw = view.yaw;
    view.yawSpeed = 0;
    view.freeWalk = 0;
  } else if (view.free) {
    if (frame.facing !== view.heading.lastFacing) {
      if (follow.returnResetsOnTurn) view.freeWalk = 0;
      view.heading = { ...view.heading, lastFacing: frame.facing };
    }
    view.freeWalk += walked;
  }
  if (frame.recenter || (view.free && look === 0 && view.freeWalk >= follow.returnCells)) {
    // Behind the fighter: the way they face, by the short way round.
    const forward = frame.facing ?? view.heading.forward;
    view.free = false;
    view.heading = { forward, lastFacing: frame.facing, travelled: 0 };
    view.targetYaw = view.yaw + wrapAngle(FORWARD_YAW[forward] - view.yaw);
  } else if (!view.free) {
    const before = view.heading.forward;
    view.heading = followHeading(view.heading, frame.facing, walked, follow);
    if (view.heading.forward !== before) {
      view.targetYaw += headingTurn(before, view.heading.forward, view.yawSpeed);
    }
  }
  if (!view.free) {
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
  }
  view.keys = chaseKeys(view, follow.keys);
  // Whole turns change nothing: keep the numbers small.
  const turns = Math.round(view.targetYaw / (Math.PI * 2));
  if (turns !== 0) {
    view.yaw -= turns * Math.PI * 2;
    view.targetYaw -= turns * Math.PI * 2;
  }
  return view;
}
/* eslint-enable no-param-reassign */

/** The heading the direction keys follow now. */
export function chaseKeysForward(view: ChaseView): Direction {
  return view.keys;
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
 * view), and the fighter it follows, as the camera rig last drew them, for
 * the scene parts that differ between the two views: the city cut-away, the
 * key light's shadow box, the scenery's height (chaseLift.ts) and the
 * fighter's danger tile (ChaseDangerTile.tsx).
 *
 * Nothing is lowered or hidden for the chase view: it is a 3D view, so every
 * building keeps one height in it, taller than overhead, wherever the camera is.
 */
export const chaseSight: { blend: number; playerId: string | null } = { blend: 0, playerId: null };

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
