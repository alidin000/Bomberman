import { vi } from 'vitest';
import {
  DAILY_DAYS_KEPT,
  beatsDailyBest,
  loadDailyBest,
  loadDailyResults,
  recentDailyResults,
  recordDailyAttempt,
} from './dailyProgress';

const run = (score: number, cleared = true, timeMs = 60000) => ({ score, cleared, timeMs });

describe('daily challenge results', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the best run of each day and counts every attempt', () => {
    expect(loadDailyBest('2026-12-18')).toBeNull();
    expect(recordDailyAttempt('2026-12-18', run(900))).toEqual({
      improved: true, best: { ...run(900), attempts: 1 },
    });
    expect(recordDailyAttempt('2026-12-18', run(400, false))).toEqual({
      improved: false, best: { ...run(900), attempts: 2 },
    });
    expect(recordDailyAttempt('2026-12-18', run(1200, true, 90000)).improved).toBe(true);
    expect(loadDailyBest('2026-12-18')).toEqual({ ...run(1200, true, 90000), attempts: 3 });
    // Another day keeps its own best.
    recordDailyAttempt('2026-12-19', run(300, false));
    expect(loadDailyBest('2026-12-18')?.score).toBe(1200);
    expect(loadDailyBest('2026-12-19')?.score).toBe(300);
  });

  it('ranks equal scores by the clear, then by the quicker run', () => {
    const best = { ...run(800, false, 50000), attempts: 1 };
    expect(beatsDailyBest(run(800, true, 90000), best)).toBe(true);
    expect(beatsDailyBest(run(800, false, 40000), best)).toBe(true);
    expect(beatsDailyBest(run(800, false, 50000), best)).toBe(false);
    expect(beatsDailyBest(run(799, true, 1000), best)).toBe(false);
  });

  it('keeps only the newest days', () => {
    for (let day = 1; day <= DAILY_DAYS_KEPT + 5; day += 1) {
      const date = new Date(Date.UTC(2026, 0, day)).toISOString().slice(0, 10);
      recordDailyAttempt(date, run(day));
    }
    const days = recentDailyResults(loadDailyResults()).map(([dateKey]) => dateKey);
    expect(days).toHaveLength(DAILY_DAYS_KEPT);
    expect(days[0]).toBe('2026-02-04');
    expect(days).not.toContain('2026-01-05');
  });

  it('drops what it cannot read and survives blocked storage', () => {
    localStorage.setItem('shinobiDailyResults', JSON.stringify({
      version: 1,
      days: {
        '2026-12-18': {
          score: 500, cleared: true, timeMs: 1000, attempts: 2,
        },
        '2026-13-40': {
          score: 500, cleared: true, timeMs: 1000, attempts: 2,
        },
        '2026-12-17': { score: 'lots' },
      },
    }));
    expect(Object.keys(loadDailyResults())).toEqual(['2026-12-18']);
    localStorage.setItem('shinobiDailyResults', '{not json');
    expect(loadDailyResults()).toEqual({});

    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(recordDailyAttempt('2026-12-18', run(100)).best.score).toBe(100);
    setItem.mockRestore();
  });
});
