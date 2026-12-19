import { useEffect, useRef } from 'react';
import type { GameEngineState } from '../../engine/types';
import type { EngineStore } from '../../hooks/engineStore';
import { HapticCue, hapticsAvailable, playHaptic } from '../../input/haptics';
import { getTouchPreferences } from '../../input/touchPreferences';

/** A new blast this close (in cells, either way) is felt. */
export const BLAST_FEEL_CELLS = 2;

export type MatchHapticOptions = {
  /**
   * Blasts close by are the felt screen shake: Reduce motion turns both off.
   * The other cues tell the player something and stay.
   */
  blasts: boolean;
};

function newBlastNear(
  previous: GameEngineState,
  next: GameEngineState,
  x: number,
  y: number
): boolean {
  if (next.explosions === previous.explosions || next.explosions.length === 0) return false;
  const before = new Set(previous.explosions.map((cell) => `${cell.x},${cell.y}`));
  return next.explosions.some((cell) => (
    !before.has(`${cell.x},${cell.y}`)
    && Math.abs(cell.x - x) <= BLAST_FEEL_CELLS
    && Math.abs(cell.y - y) <= BLAST_FEEL_CELLS
  ));
}

/**
 * What the player's own fighter just went through between two published
 * states, as one vibration: the strongest of a knockout, a hit it survived,
 * a new blast close by, a pickup and a bomb it planted. Null for nothing,
 * and across a restart or into a new round (no comparison holds there).
 */
export function matchHapticCue(
  previous: GameEngineState | null,
  next: GameEngineState | null,
  playerId: string | undefined,
  options: MatchHapticOptions
): HapticCue | null {
  if (!previous || !next || previous === next || !playerId) return null;
  // The tick that ends a round moves the round number on, so only a rewind
  // (a restart) or a round that was not in play rules a comparison out.
  if (next.tick < previous.tick || previous.phase !== 'playing') return null;
  const before = previous.players.find((player) => player.id === playerId);
  const after = next.players.find((player) => player.id === playerId);
  if (!before || !after || !before.alive) return null;
  if (!after.alive) return 'knockout';
  const graceStarted = (after.survivalGraceMs ?? 0) > 0 && !((before.survivalGraceMs ?? 0) > 0);
  const healthLost = after.health !== undefined && before.health !== undefined
    && after.health < before.health;
  if (graceStarted || healthLost) return 'hit';
  if (options.blasts && newBlastNear(previous, next, Math.round(after.x), Math.round(after.y))) {
    return 'blast';
  }
  if (next.pickupMessages !== previous.pickupMessages) {
    const seen = new Set((previous.pickupMessages ?? []).map((message) => message.id));
    const picked = (next.pickupMessages ?? []).some((message) => (
      message.playerId === playerId && !seen.has(message.id)
    ));
    if (picked) return 'pickup';
  }
  if (after.activeBombs > before.activeBombs) return 'bomb';
  return null;
}

/**
 * Vibrates for the fighter in `slot` (this device's player) as the match in
 * `store` plays, when the player has match vibrations on and the device can
 * vibrate. Nothing plays in the background or for a replay (no caller).
 */
export function useMatchHaptics(
  store: EngineStore,
  slot: number | null,
  reducedMotion: boolean
): void {
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  useEffect(() => {
    if (slot === null) return undefined;
    let previous = store.getState();
    return store.subscribe(() => {
      const next = store.getState();
      if (next === previous) return;
      const before = previous;
      previous = next;
      if (!getTouchPreferences().haptics || document.visibilityState === 'hidden') return;
      if (!hapticsAvailable()) return;
      const cue = matchHapticCue(before, next, next?.players[slot]?.id, {
        blasts: !reducedRef.current,
      });
      if (cue) playHaptic(cue);
    });
  }, [store, slot]);
}
