import { useEffect, useRef, useState } from 'react';
import {
  chaseLookEnabled, lookChase, recenterChase, setChaseLookEnabled, subscribeChaseSteering,
} from './chaseSteering';

// Free look for the chase camera (input/chaseSteering.ts): the mouse on a
// desktop, a finger dragged across the arena on a touch screen. A pad's
// right stick turns it from the pad poll (input/padHub.ts).

/** The arena's 3D canvas sits in an element with this attribute (GameScene3D). */
export const ARENA_ATTRIBUTE = 'data-chase-arena';

/** Mouse: a quarter turn for 450 px of movement at 100% look speed. */
export const MOUSE_QUARTER_PX = 450;
/**
 * Touch: a quarter turn for a drag across 40% of the screen's short side,
 * about 165 px on a 412 px wide phone, either way up.
 */
export const TOUCH_QUARTER_SHARE = 0.4;
/**
 * One mouse event moving further than this is a browser hiccup, not a
 * hand: Chromium can report a jump of hundreds of px in the first event
 * after the pointer locks.
 */
const MOUSE_SPIKE_PX = 300;

const QUARTER = Math.PI / 2;

/** The turn (radians, right is +) for a locked mouse moving `movementX` px. */
export function mouseLookRadians(movementX: number): number {
  if (!Number.isFinite(movementX) || Math.abs(movementX) > MOUSE_SPIKE_PX) return 0;
  return (movementX / MOUSE_QUARTER_PX) * QUARTER;
}

/**
 * The turn for a finger dragged `dx` px sideways on a screen whose short
 * side is `side` px: drag right to look right, as in phone action games.
 * Only the sideways part turns: there is no tilt.
 */
export function touchLookRadians(dx: number, side: number): number {
  if (side <= 0) return 0;
  return (dx / (TOUCH_QUARTER_SHARE * side)) * QUARTER;
}

/**
 * Whether a press landed on the arena itself: its 3D canvas, not the HUD,
 * the touch controls (their own layer), the minimap or a menu.
 */
export function isArenaTarget(target: EventTarget | null): target is HTMLCanvasElement {
  return target instanceof HTMLCanvasElement && target.closest(`[${ARENA_ATTRIBUTE}]`) !== null;
}

/**
 * HUD boxes drawn over the arena that let a touch through to it (they take
 * no input themselves): the round clock, the match status strip, the
 * mission line, the sudden death banner and the minimap. A finger that
 * lands on one starts no look. `data-chase-hud` marks any other.
 */
export const HUD_OVER_ARENA = [
  '[data-chase-hud]',
  '[aria-label="match status"] > *',
  '[aria-label="mission objective"]',
  '[aria-label="sudden death"]',
  '[aria-label="minimap"]',
].join(', ');

/** Whether the point (client px) is on a HUD box over the arena. */
export function onHudOverArena(x: number, y: number): boolean {
  return Array.from(document.querySelectorAll(HUD_OVER_ARENA)).some((element) => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0
      && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  });
}

type ChaseLookOptions = {
  /** Look input reaches the camera: a round in play, no menu or dialog up. */
  enabled: boolean;
  /** Look speed, 1 is 100% (Settings → Look speed). */
  speed: number;
  /**
   * The mouse lock went while play went on (Esc, another window): the
   * screen pauses, as Esc does without the lock.
   */
  onLockLost?: () => void;
};

function shortSide(): number {
  return Math.min(window.innerWidth, window.innerHeight);
}

/**
 * Mouse: a click on the arena captures the pointer (pointer lock), and from
 * then on moving the mouse turns the camera, as in a third-person game.
 * Losing the lock (Esc, switching windows) calls `onLockLost`, so the game
 * pauses the way Esc always did and the cursor is back for the menu. The
 * lock is let go whenever look input is off (a menu, a dialog, a round
 * end) or the chase view goes, so the cursor is never stuck hidden; the
 * next click on the arena takes it again. A middle click recenters.
 *
 * Touch: one finger that lands on the open arena (not on the stick, a
 * button or the HUD: see HUD_OVER_ARENA) turns the camera as it
 * drags. The stick and the buttons keep their own fingers, so one thumb
 * can walk while the other looks.
 *
 * Returns whether the mouse is captured.
 */
export function useChaseLook({ enabled, speed, onLockLost }: ChaseLookOptions): boolean {
  const [locked, setLocked] = useState(false);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const lostRef = useRef(onLockLost);
  lostRef.current = onLockLost;

  useEffect(() => {
    setChaseLookEnabled(enabled, speed);
  }, [enabled, speed]);
  useEffect(() => () => setChaseLookEnabled(false), []);

  useEffect(() => {
    // A lock this hook lets go of itself is no reason to pause.
    let releasing = false;
    let drag: { id: number; x: number } | null = null;
    const lockTarget = () => {
      const element = document.pointerLockElement;
      return element instanceof HTMLCanvasElement && isArenaTarget(element) ? element : null;
    };
    const release = () => {
      if (!lockTarget()) return;
      releasing = true;
      document.exitPointerLock?.();
    };
    const down = (event: PointerEvent) => {
      if (!enabledRef.current) return;
      const captured = lockTarget() !== null;
      if (!captured && !isArenaTarget(event.target)) return;
      if (event.pointerType === 'mouse') {
        if (event.button === 1) {
          // No autoscroll: the middle button puts the camera behind.
          event.preventDefault();
          recenterChase();
          return;
        }
        if (event.button !== 0 || captured || !chaseLookEnabled()) return;
        const asked = (event.target as HTMLCanvasElement).requestPointerLock?.() as unknown;
        // Newer browsers answer with a promise; a refusal (Esc pressed a
        // moment ago, an embedded frame) just leaves the cursor free.
        if (asked instanceof Promise) asked.catch(() => undefined);
        return;
      }
      if (drag === null && !onHudOverArena(event.clientX, event.clientY)) {
        drag = { id: event.pointerId, x: event.clientX };
      }
    };
    const move = (event: PointerEvent) => {
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      drag.x = event.clientX;
      if (enabledRef.current && dx !== 0) lookChase(touchLookRadians(dx, shortSide()));
    };
    const up = (event: PointerEvent) => {
      if (drag?.id === event.pointerId) drag = null;
    };
    const mouseMove = (event: MouseEvent) => {
      if (!enabledRef.current || !lockTarget()) return;
      const turn = mouseLookRadians(event.movementX);
      if (turn !== 0) lookChase(turn);
    };
    const lockChange = () => {
      const now = lockTarget() !== null;
      setLocked(now);
      if (now) return;
      const wasOurs = releasing;
      releasing = false;
      drag = null;
      if (!wasOurs && enabledRef.current) lostRef.current?.();
    };
    // The chase view went (the fighter is out, the round is over): give
    // the cursor back.
    const viewChange = () => {
      if (!chaseLookEnabled()) release();
    };
    const unsubscribe = subscribeChaseSteering(viewChange);
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    document.addEventListener('mousemove', mouseMove);
    document.addEventListener('pointerlockchange', lockChange);
    document.addEventListener('pointerlockerror', lockChange);
    return () => {
      unsubscribe();
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      document.removeEventListener('mousemove', mouseMove);
      document.removeEventListener('pointerlockchange', lockChange);
      document.removeEventListener('pointerlockerror', lockChange);
      release();
    };
  }, []);

  // A menu, a dialog or a round end: let the cursor go at once.
  useEffect(() => {
    if (enabled || !locked) return;
    const element = document.pointerLockElement;
    if (element && isArenaTarget(element)) document.exitPointerLock?.();
  }, [enabled, locked]);

  return locked;
}
