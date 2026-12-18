import { GameEngineState, TICK_MS } from '../engine';
import { PackedReplay, countReplayTicks, isPackedReplay } from './replay';

// The last few local matches, kept in localStorage so a replay outlives the
// result screen. Storage is small (about 5 MB per site, shared with saves and
// settings), so the list is capped by count and by size, oldest out first.

export const REPLAYS_STORAGE_KEY = 'shinobiReplays';
export const MAX_SAVED_REPLAYS = 3;
/** Characters the whole list may take (JSON), about 2.4 MB as UTF-16. */
export const MAX_REPLAY_STORAGE_CHARS = 1_200_000;

export type SavedReplaySummary = {
  // Names by slot, as the result screen showed them ("P1 Naruto").
  players: string[];
  // The match result line ("Naruto wins the match!").
  result: string;
  selectedMap: string;
  rounds: number;
  durationMs: number;
};

export type SavedReplay = {
  id: string;
  savedAt: number;
  summary: SavedReplaySummary;
  replay: PackedReplay;
};

function isSavedReplay(value: unknown): value is SavedReplay {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  const summary = entry.summary as Record<string, unknown> | undefined;
  return typeof entry.id === 'string'
    && typeof entry.savedAt === 'number'
    && typeof summary === 'object' && summary !== null
    && Array.isArray(summary.players)
    && typeof summary.result === 'string'
    && isPackedReplay(entry.replay);
}

/** The saved replays, newest first. Unreadable or outdated entries are skipped. */
export function loadSavedReplays(storage: Storage = localStorage): SavedReplay[] {
  try {
    const raw = storage.getItem(REPLAYS_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isSavedReplay) : [];
  } catch {
    return [];
  }
}

/** What the replay list shows about a finished match. */
export function summarizeMatch(state: GameEngineState, replay: PackedReplay): SavedReplaySummary {
  return {
    players: state.players.map((player, index) => `P${index + 1} ${player.name}`),
    // Its first sentence: the rest names how each player fell.
    result: /^[^.!?]*[.!?]/.exec(state.resultMessage)?.[0] ?? 'Match over',
    selectedMap: state.config.selectedMap,
    rounds: state.round,
    durationMs: countReplayTicks(replay.stream) * TICK_MS,
  };
}

/**
 * Saves a replay at the front of the list, dropping the oldest past
 * MAX_SAVED_REPLAYS or MAX_REPLAY_STORAGE_CHARS (or when storage is full).
 * Returns the saved list, or null when even the replay alone does not fit.
 */
export function saveReplay(
  entry: SavedReplay,
  storage: Storage = localStorage
): SavedReplay[] | null {
  let list = [entry, ...loadSavedReplays(storage).filter((saved) => saved.id !== entry.id)]
    .slice(0, MAX_SAVED_REPLAYS);
  while (list.length > 0) {
    const raw = JSON.stringify(list);
    if (raw.length <= MAX_REPLAY_STORAGE_CHARS) {
      try {
        storage.setItem(REPLAYS_STORAGE_KEY, raw);
        return list;
      } catch {
        // Storage is full of other things: make room from the oldest.
      }
    }
    if (list.length === 1) break;
    list = list.slice(0, -1);
  }
  return null;
}
