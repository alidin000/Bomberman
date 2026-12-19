import { useEffect } from 'react';
import { turnChase } from './chaseSteering';

/** A swipe this long (CSS px), mostly sideways and this quick, turns the chase camera. */
export const SWIPE_MIN_PX = 48;
export const SWIPE_MAX_MS = 600;

/**
 * The quarter turn a finger's sideways swipe asks for, or 0: a swipe to the
 * right looks right, as dragging to look does in phone action games, and as
 * E and the right shoulder button do. A slow drag or a mostly upright swipe
 * is not a turn.
 */
export function swipeTurn(dx: number, dy: number, ms: number): -1 | 0 | 1 {
  const sideways = Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) >= Math.abs(dy) * 1.5;
  if (ms > SWIPE_MAX_MS || !sideways) return 0;
  return dx > 0 ? 1 : -1;
}

/**
 * Touch screens turn the manual chase camera with a sideways swipe across
 * the arena itself: the touch pad and buttons sit on their own layer, so a
 * swipe that starts on the canvas is never a press.
 */
export function useChaseSwipe(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return undefined;
    const starts = new Map<number, { x: number; y: number; at: number }>();
    const down = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || !(event.target instanceof HTMLCanvasElement)) return;
      starts.set(event.pointerId, { x: event.clientX, y: event.clientY, at: event.timeStamp });
    };
    const up = (event: PointerEvent) => {
      const start = starts.get(event.pointerId);
      if (!start) return;
      starts.delete(event.pointerId);
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      const turn = swipeTurn(dx, dy, event.timeStamp - start.at);
      if (turn !== 0) turnChase(null, turn);
    };
    const cancel = (event: PointerEvent) => {
      starts.delete(event.pointerId);
    };
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
  }, [enabled]);
}
