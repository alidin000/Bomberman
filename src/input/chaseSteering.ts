import { Direction } from '../engine/types';

/**
 * The chase camera looks along one of the four board directions as far as
 * the keys are concerned. While it is on, a direction key means "relative
 * to the camera": up walks forward, down steps back, left and right turn.
 * The camera writes that forward direction here (scene/chaseCamera.ts); the
 * key handlers read it when a key goes down and keep that board direction
 * while the key is held, so holding "left" walks one way instead of turning
 * in circles as the camera swings round. That holds through every camera
 * turn: a turn changes what the next press means, never where a held key
 * walks.
 *
 * The camera has two states. Tracking: it follows the fighter, looking the
 * way they walk. Free look: the player has turned it (the mouse, a finger
 * dragged across the arena, a pad's right stick) and it stays where they
 * put it, until they ask for the view from behind again (R, a middle click,
 * the right stick's click, or the Behind button on a touch screen), or
 * walk on for a while without looking round.
 *
 * Only input is steered: the engine, the server and replays still see plain
 * board directions, and turning the camera sends nothing anywhere.
 */
export type ChaseSteering = {
  playerId: string;
  forward: Direction;
  /** Free look: the player turned the camera themselves. */
  free?: boolean;
};

/** What a pad's right stick click presses (input/gamepad.ts): a name no keyboard sends. */
export const PAD_CHASE_RECENTER_KEY = 'ChaseRecenter';

/**
 * Keys that bring the camera back behind the fighter. R is free in every
 * default binding (P1 `w a s d 2 1 3 4`, P2 the arrows and `o i p [`, P3
 * `u h j k 7 6 8 9`); a player who binds it keeps their binding.
 */
export const CHASE_RECENTER_KEYS: ReadonlySet<string> = new Set(['r', PAD_CHASE_RECENTER_KEY]);

let steering: ChaseSteering | null = null;
const listeners = new Set<() => void>();

// Look input waits here for the camera's next frame (scene/chaseCamera.ts).
let lookOn = false;
let lookSpeed = 1;
let pendingLook = 0;
let recenterAsked = false;

export function setChaseSteering(next: ChaseSteering | null): void {
  if (next === steering) return;
  const same = next && steering
    && next.playerId === steering.playerId && next.forward === steering.forward
    && Boolean(next.free) === Boolean(steering.free);
  if (same) return;
  // Listeners draw whether the chase view is up and in free look.
  const shown = Boolean(next) !== Boolean(steering)
    || Boolean(next?.free) !== Boolean(steering?.free);
  steering = next;
  if (!next) {
    pendingLook = 0;
    recenterAsked = false;
  }
  if (shown) listeners.forEach((listener) => listener());
}

export function getChaseSteering(): ChaseSteering | null {
  return steering;
}

/** Called when the chase view comes or goes, or enters or leaves free look. */
export function subscribeChaseSteering(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * Whether look input reaches the camera: only while a round is in play with
 * no menu or dialog up (the screen sets it, input/chaseLook.ts). `speed`
 * scales every turn (Settings → Look speed, 1 is 100%).
 */
export function setChaseLookEnabled(on: boolean, speed = 1): void {
  lookOn = on;
  lookSpeed = speed;
  if (!on) {
    pendingLook = 0;
    recenterAsked = false;
  }
}

export function chaseLookEnabled(): boolean {
  return lookOn && steering !== null;
}

/**
 * Turns the chase camera by `radians` (right is positive), entering free
 * look. Returns whether it took the turn: not in the overhead view, and not
 * while a menu is up.
 */
export function lookChase(radians: number): boolean {
  if (!chaseLookEnabled() || !Number.isFinite(radians)) return false;
  pendingLook += radians * lookSpeed;
  return true;
}

/** Asks for the view from behind the fighter again. Returns whether it was taken. */
export function recenterChase(): boolean {
  if (!chaseLookEnabled()) return false;
  recenterAsked = true;
  pendingLook = 0;
  return true;
}

/** The look input since the camera last read it (radians), once. */
export function takeChaseLook(): number {
  const look = pendingLook;
  pendingLook = 0;
  return look;
}

/** Whether a recenter was asked for since the camera last read it, once. */
export function takeChaseRecenter(): boolean {
  const asked = recenterAsked;
  recenterAsked = false;
  return asked;
}

const CLOCKWISE: readonly Direction[] = ['up', 'right', 'down', 'left'];
const TURNS: Record<Direction, number> = {
  up: 0, right: 1, down: 2, left: 3,
};

/** A key's camera-relative direction as a board direction, with the camera looking `forward`. */
export function steerDirection(key: Direction, forward: Direction): Direction {
  return CLOCKWISE[(TURNS[forward] + TURNS[key]) % 4];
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
