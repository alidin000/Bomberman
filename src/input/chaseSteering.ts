import { Direction } from '../engine/types';

/**
 * The chase camera looks along one of the four board directions. While it is
 * on, a direction key means "relative to the camera": up walks forward, down
 * steps back, left and right turn. The camera writes its forward direction
 * here (scene/chaseCamera.ts); the key handlers read it when a key goes down
 * and keep that board direction while the key is held, so holding "left"
 * walks one way instead of turning in circles as the camera swings round.
 *
 * Only input is steered: the engine, the server and replays still see plain
 * board directions.
 */
export type ChaseSteering = { playerId: string; forward: Direction };

let steering: ChaseSteering | null = null;

export function setChaseSteering(next: ChaseSteering | null): void {
  if (next === steering) return;
  const same = next && steering
    && next.playerId === steering.playerId && next.forward === steering.forward;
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

/**
 * The board direction a direction key means now. `playerId` null (an online
 * screen plays one seat) steers whoever the camera chases.
 */
export function steerFor(playerId: string | null, key: Direction): Direction {
  if (!steering || (playerId !== null && steering.playerId !== playerId)) return key;
  return steerDirection(key, steering.forward);
}
