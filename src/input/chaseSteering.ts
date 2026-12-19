import { Direction } from '../engine/types';

/**
 * The chase camera looks along one of the four board directions. While it is
 * on, a direction key means "relative to the camera": up walks forward, down
 * steps back, left and right turn. The camera writes its forward direction
 * here (scene/chaseCamera.ts); the key handlers read it when a key goes down
 * and keep that board direction while the key is held, so holding "left"
 * walks one way instead of turning in circles as the camera swings round.
 * That holds through every camera turn: a turn changes what the next press
 * means, never where a held key walks.
 *
 * Only input is steered: the engine, the server and replays still see plain
 * board directions.
 */

/**
 * When the chase camera turns (Settings → Chase controls). Both send the
 * engine the same plain board directions.
 * - `lazy`: the camera turns to the way the fighter walks once they keep
 *   going that way (scene/chaseCamera.ts LAZY), so taps and short dodges do
 *   not swing it. The default.
 * - `manual`: the camera turns only when the player turns it: Q and E, a
 *   pad's shoulder buttons, or a sideways swipe on a touch screen.
 */
export type ChaseControls = 'lazy' | 'manual';
export const CHASE_CONTROLS: readonly ChaseControls[] = ['lazy', 'manual'];

/**
 * What a pad's left and right shoulder buttons press (input/gamepad.ts):
 * names no keyboard sends, so they turn the camera even where a player has
 * bound Q or E to something else.
 */
export const PAD_CHASE_TURN_KEYS = ['ChaseTurnLeft', 'ChaseTurnRight'] as const;

/**
 * Keys that turn the manual camera a quarter left (-1) or right (1). Q and E
 * are free in every default binding; comma and full stop stand in for a
 * player who binds Q or E.
 */
export const CHASE_TURN_KEYS: Readonly<Record<string, 1 | -1>> = {
  q: -1,
  e: 1,
  ',': -1,
  '.': 1,
  [PAD_CHASE_TURN_KEYS[0]]: -1,
  [PAD_CHASE_TURN_KEYS[1]]: 1,
};

export type ChaseSteering = {
  playerId: string;
  forward: Direction;
  /** Missing means `lazy`. */
  controls?: ChaseControls;
};

let steering: ChaseSteering | null = null;

export function setChaseSteering(next: ChaseSteering | null): void {
  if (next === steering) return;
  const same = next && steering
    && next.playerId === steering.playerId && next.forward === steering.forward
    && (next.controls ?? 'lazy') === (steering.controls ?? 'lazy');
  if (same) return;
  steering = next;
}

export function getChaseSteering(): ChaseSteering | null {
  return steering;
}

const CLOCKWISE: readonly Direction[] = ['up', 'right', 'down', 'left'];
const TURNS: Record<Direction, number> = {
  up: 0, right: 1, down: 2, left: 3,
};

/** A key's camera-relative direction as a board direction, with the camera looking `forward`. */
export function steerDirection(key: Direction, forward: Direction): Direction {
  return CLOCKWISE[(TURNS[forward] + TURNS[key]) % 4];
}

/** `forward` turned by `quarters` quarter turns, clockwise seen from above. */
export function turnedForward(forward: Direction, quarters: number): Direction {
  return CLOCKWISE[(((TURNS[forward] + quarters) % 4) + 4) % 4];
}

function steers(playerId: string | null): ChaseSteering | null {
  if (!steering || (playerId !== null && steering.playerId !== playerId)) return null;
  return steering;
}

/**
 * The board direction a direction key means now. `playerId` null (an online
 * screen plays one seat) steers whoever the camera chases.
 */
export function steerFor(playerId: string | null, key: Direction): Direction {
  const current = steers(playerId);
  return current ? steerDirection(key, current.forward) : key;
}

/**
 * Turns the manual camera by `quarters` quarter turns. The next key press
 * means the new forward at once (the camera eases round after it); keys
 * already held keep walking where they did. Returns whether it turned: not
 * in the overhead view, and not under lazy follow, which turns by itself.
 */
export function turnChase(playerId: string | null, quarters: number): boolean {
  const current = steers(playerId);
  if (!current || current.controls !== 'manual') return false;
  steering = { ...current, forward: turnedForward(current.forward, quarters) };
  return true;
}
