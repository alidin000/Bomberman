import { isDailyDateKey } from '../content/dailyChallenge';
import type { ChallengeScore } from '../engine/challenge';

// The daily challenge's results on this device: the best run and the number
// of finished attempts per UTC day. There is no server behind the daily, so
// this is the only scoreboard. Every read and write tolerates missing or
// blocked storage.

const DAILY_RESULTS_KEY = 'shinobiDailyResults';
const DAILY_RESULTS_VERSION = 1;
// Enough days for a week-on-week look back, small enough to never matter.
export const DAILY_DAYS_KEPT = 30;

export interface DailyBest {
  score: number;
  cleared: boolean;
  timeMs: number;
  attempts: number;
}

export type DailyResults = Record<string, DailyBest>;

function readBest(value: unknown): DailyBest | null {
  if (!value || typeof value !== 'object') return null;
  const entry = value as Record<string, unknown>;
  const number = (field: unknown) => (
    typeof field === 'number' && Number.isFinite(field) && field >= 0 ? Math.floor(field) : null
  );
  const score = number(entry.score);
  const timeMs = number(entry.timeMs);
  const attempts = number(entry.attempts);
  if (score === null || timeMs === null || attempts === null) return null;
  return {
    score, timeMs, attempts: Math.max(1, attempts), cleared: entry.cleared === true,
  };
}

export function loadDailyResults(): DailyResults {
  try {
    const stored = JSON.parse(localStorage.getItem(DAILY_RESULTS_KEY) ?? 'null');
    const days = stored && typeof stored === 'object' ? stored.days : null;
    if (!days || typeof days !== 'object') return {};
    const results: DailyResults = {};
    Object.keys(days).filter(isDailyDateKey).forEach((dateKey) => {
      const best = readBest(days[dateKey]);
      if (best) results[dateKey] = best;
    });
    return results;
  } catch {
    return {};
  }
}

export function loadDailyBest(dateKey: string): DailyBest | null {
  return loadDailyResults()[dateKey] ?? null;
}

/** The newest days first, "YYYY-MM-DD" order being date order. */
export function recentDailyResults(results: DailyResults): [string, DailyBest][] {
  return Object.entries(results).sort(([a], [b]) => (a < b ? 1 : -1));
}

/**
 * A run beats the best when it scores more; on equal scores a clear beats a
 * miss, then the quicker run wins.
 */
export function beatsDailyBest(run: ChallengeScore, best: DailyBest | null): boolean {
  if (!best) return true;
  if (run.score !== best.score) return run.score > best.score;
  if (run.cleared !== best.cleared) return run.cleared;
  return run.timeMs < best.timeMs;
}

/**
 * Saves one finished attempt at a day's challenge: it counts as an attempt,
 * and it becomes the day's best when it beats it. Keeps the newest
 * DAILY_DAYS_KEPT days.
 */
export function recordDailyAttempt(
  dateKey: string,
  run: ChallengeScore
): { best: DailyBest; improved: boolean } {
  const results = loadDailyResults();
  const previous = results[dateKey] ?? null;
  const improved = beatsDailyBest(run, previous);
  const attempts = (previous?.attempts ?? 0) + 1;
  const best: DailyBest = improved
    ? {
      score: run.score, cleared: run.cleared, timeMs: run.timeMs, attempts,
    }
    : { ...(previous as DailyBest), attempts };
  const kept = recentDailyResults({ ...results, [dateKey]: best }).slice(0, DAILY_DAYS_KEPT);
  try {
    localStorage.setItem(DAILY_RESULTS_KEY, JSON.stringify({
      version: DAILY_RESULTS_VERSION,
      days: Object.fromEntries(kept),
    }));
  } catch {
    // The result still shows for this visit when storage is unavailable.
  }
  return { best, improved };
}
