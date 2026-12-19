import { GameEngineState, TICK_MS } from '../engine';
import {
  PackedReplay, REPLAY_VERSION, countReplayTicks, isPackedReplay,
} from './replay';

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

function isSummary(value: unknown): value is SavedReplaySummary {
  if (typeof value !== 'object' || value === null) return false;
  const summary = value as Record<string, unknown>;
  return Array.isArray(summary.players)
    && summary.players.every((name) => typeof name === 'string')
    && typeof summary.result === 'string'
    && typeof summary.selectedMap === 'string'
    && typeof summary.rounds === 'number'
    && typeof summary.durationMs === 'number';
}

function isSavedReplay(value: unknown): value is SavedReplay {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return typeof entry.id === 'string'
    && typeof entry.savedAt === 'number'
    && isSummary(entry.summary)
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

/** Why a stored replay cannot be played. */
export type ReplayProblem = 'old-version' | 'unreadable';

/**
 * One stored replay as the replay list shows it, playable or not. A newer
 * build cannot play an older one (the rules may have changed), and storage
 * can hold anything, so the list keeps what it cannot play and offers to
 * delete it instead of hiding it.
 */
export type ListedReplay = {
  // Unique within the list: the saved id, or its place when it has none.
  key: string;
  id: string | null;
  index: number;
  savedAt: number | null;
  summary: SavedReplaySummary | null;
  replay: PackedReplay | null;
  problem: ReplayProblem | null;
};

function listedEntry(value: unknown, index: number, seen: Set<string>): ListedReplay {
  const entry = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
  const id = typeof entry.id === 'string' && !seen.has(entry.id) ? entry.id : null;
  if (id) seen.add(id);
  const replay = isPackedReplay(entry.replay) ? entry.replay : null;
  let problem: ReplayProblem | null = null;
  if (!replay) {
    const version = (entry.replay as { version?: unknown } | undefined)?.version;
    problem = typeof version === 'number' && version !== REPLAY_VERSION ? 'old-version' : 'unreadable';
  }
  return {
    key: id ?? `#${index}`,
    id,
    index,
    savedAt: typeof entry.savedAt === 'number' ? entry.savedAt : null,
    summary: isSummary(entry.summary) ? entry.summary : null,
    replay,
    problem,
  };
}

/** The key for stored data that is not a list at all. */
export const UNREADABLE_REPLAYS_KEY = '#all';

/**
 * Every stored replay, newest first, each marked playable or why not.
 * Stored data that is not a list shows as one unreadable entry.
 */
export function listSavedReplays(storage: Storage = localStorage): ListedReplay[] {
  let raw: string | null;
  try {
    raw = storage.getItem(REPLAYS_STORAGE_KEY);
  } catch {
    return [];
  }
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (!Array.isArray(parsed)) {
    return [{
      key: UNREADABLE_REPLAYS_KEY,
      id: null,
      index: 0,
      savedAt: null,
      summary: null,
      replay: null,
      problem: 'unreadable',
    }];
  }
  const seen = new Set<string>();
  return parsed.map((value, index) => listedEntry(value, index, seen));
}

/**
 * Removes one listed replay (matched by its id, else its place) and returns
 * the list left. The unreadable stand-in clears the stored data.
 */
export function deleteSavedReplay(
  target: Pick<ListedReplay, 'key' | 'id' | 'index'>,
  storage: Storage = localStorage
): ListedReplay[] {
  try {
    if (target.key === UNREADABLE_REPLAYS_KEY) {
      storage.removeItem(REPLAYS_STORAGE_KEY);
      return [];
    }
    const raw = storage.getItem(REPLAYS_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) {
      storage.removeItem(REPLAYS_STORAGE_KEY);
      return [];
    }
    // Another tab may have saved since the list was read: find it by id.
    const byId = target.id === null ? -1 : parsed.findIndex((value) => (
      typeof value === 'object' && value !== null && (value as { id?: unknown }).id === target.id
    ));
    const at = target.id === null ? target.index : byId;
    if (at >= 0 && at < parsed.length) {
      const rest = parsed.filter((_, index) => index !== at);
      if (rest.length === 0) storage.removeItem(REPLAYS_STORAGE_KEY);
      else storage.setItem(REPLAYS_STORAGE_KEY, JSON.stringify(rest));
    }
  } catch {
    // Storage refused: the list below shows what is still there.
  }
  return listSavedReplays(storage);
}
