import { formatChallengeClock } from '../../content/dailyChallenge';
import type { DailyBest } from '../../story/dailyProgress';

export const DAILY_TITLE = 'Daily Challenge';

// There is no server behind the daily: say where the scores live.
export const DAILY_LOCAL_NOTE = 'Scores are kept on this device only. There is no online leaderboard.';

/** "1,230" */
export function formatDailyScore(score: number): string {
  return score.toLocaleString('en-US');
}

/** "1,230 points · cleared in 1:42 · 3 tries", or "Not played yet". */
export function describeDailyBest(best: DailyBest | null): string {
  if (!best) return 'Not played yet';
  const clock = formatChallengeClock(best.timeMs);
  const outcome = best.cleared ? `cleared in ${clock}` : `not cleared (${clock})`;
  const tries = best.attempts === 1 ? '1 try' : `${best.attempts} tries`;
  return `${formatDailyScore(best.score)} points · ${outcome} · ${tries}`;
}
