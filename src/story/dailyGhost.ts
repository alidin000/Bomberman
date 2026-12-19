import { isDailyDateKey } from '../content/dailyChallenge';
import { REPLAY_VERSION } from '../network/replay';

// The ghost of the day's best daily run on this device: that run's packed
// action stream (replay.ts). Its INIT is the day's config, which every copy
// of the game derives from the date, so only the stream is kept, and only
// for one day: a new day's best replaces it. Every read and write tolerates
// missing or blocked storage, and a stream an older build recorded (another
// REPLAY_VERSION) is dropped, since it would walk a different path.

const DAILY_GHOST_KEY = 'shinobiDailyGhost';
const DAILY_GHOST_SHOWN_KEY = 'shinobiDailyGhostShown';
const DAILY_GHOST_VERSION = 1;
// A daily lasts a few minutes at most, a few kilobytes of stream; this only
// keeps a damaged entry from being read.
export const MAX_GHOST_STREAM_CHARS = 400_000;

export interface DailyGhost {
  dateKey: string;
  stream: string;
}

/** The ghost kept for this day, or null (none, another day's, or unreadable). */
export function loadDailyGhost(dateKey: string): DailyGhost | null {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(DAILY_GHOST_KEY) ?? 'null');
    if (!stored || typeof stored !== 'object') return null;
    const entry = stored as Record<string, unknown>;
    if (
      entry.version !== DAILY_GHOST_VERSION
      || entry.replayVersion !== REPLAY_VERSION
      || entry.dateKey !== dateKey
      || typeof entry.stream !== 'string'
      || entry.stream.length === 0
      || entry.stream.length > MAX_GHOST_STREAM_CHARS
    ) return null;
    return { dateKey, stream: entry.stream };
  } catch {
    return null;
  }
}

/**
 * Keeps a new best run as the day's ghost; null (a best run that was not
 * recorded) clears the old one, so the ghost is never a slower run.
 * Returns what is kept now.
 */
export function saveDailyGhost(dateKey: string, stream: string | null): DailyGhost | null {
  const ghost = stream && isDailyDateKey(dateKey) && stream.length <= MAX_GHOST_STREAM_CHARS
    ? { dateKey, stream }
    : null;
  try {
    if (ghost) {
      localStorage.setItem(DAILY_GHOST_KEY, JSON.stringify({
        version: DAILY_GHOST_VERSION, replayVersion: REPLAY_VERSION, ...ghost,
      }));
    } else {
      localStorage.removeItem(DAILY_GHOST_KEY);
    }
  } catch {
    // Storage full or blocked: the ghost still runs for this visit.
  }
  return ghost;
}

/** Whether the ghost is drawn; on unless the player turned it off. */
export function loadDailyGhostShown(): boolean {
  try {
    return localStorage.getItem(DAILY_GHOST_SHOWN_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveDailyGhostShown(shown: boolean): void {
  try {
    localStorage.setItem(DAILY_GHOST_SHOWN_KEY, shown ? 'on' : 'off');
  } catch {
    // The choice still holds for this visit.
  }
}
