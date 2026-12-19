import { gameReducer } from '../engine/reducer';
import { GameEngineState } from '../engine/types';
import { PLAYER_SPAWNS } from '../engine/constants';
import {
  createDailyChallenge,
  createDailyConfig,
  dailyDateKey,
  dailySeed,
  describeDailyObjective,
  formatDailyDate,
  isDailyDateKey,
} from './dailyChallenge';
import { getArenaMap } from './arenaMaps';

// Every day of a whole year, from a fixed start.
function daysFrom(start: string, count: number): string[] {
  const first = Date.parse(`${start}T00:00:00Z`);
  return Array.from({ length: count }, (_, day) => dailyDateKey(new Date(first + day * 86400000)));
}

const YEAR = daysFrom('2026-01-01', 365);

describe('daily challenge', () => {
  it('takes the UTC day, whatever the player\'s zone', () => {
    expect(dailyDateKey(new Date('2026-12-18T23:30:00-05:00'))).toBe('2026-12-19');
    expect(dailyDateKey(new Date('2026-12-19T00:30:00+09:00'))).toBe('2026-12-18');
    expect(formatDailyDate('2026-12-18')).toBe('Friday 18 December 2026');
  });

  it('accepts only real dates as day keys', () => {
    expect(isDailyDateKey('2026-12-18')).toBe(true);
    expect(isDailyDateKey('2026-02-30')).toBe(false);
    expect(isDailyDateKey('18-12-2026')).toBe(false);
    expect(isDailyDateKey(20261218)).toBe(false);
  });

  it('is the same challenge for the same date', () => {
    expect(createDailyChallenge('2026-12-18')).toEqual(createDailyChallenge('2026-12-18'));
    expect(createDailyConfig(createDailyChallenge('2026-12-18')))
      .toEqual(createDailyConfig(createDailyChallenge('2026-12-18')));
  });

  it('really differs from day to day', () => {
    const challenges = YEAR.map(createDailyChallenge);
    expect(new Set(YEAR.map(dailySeed)).size).toBe(YEAR.length);
    // Every arena, objective, rule and shinobi comes up across a year.
    expect(new Set(challenges.map((challenge) => challenge.arena.id)).size).toBe(10);
    expect(new Set(challenges.map((challenge) => challenge.setup.objective.kind)).size).toBe(3);
    expect(new Set(challenges.map((challenge) => challenge.modifier)).size).toBe(2);
    expect(new Set(challenges.map((challenge) => challenge.characterId)).size).toBe(6);
    // Two days on the same arena still differ in crates and enemies.
    const [first, second] = challenges.filter((challenge) => (
      challenge.arena.id === challenges[0].arena.id
    ));
    expect(second.rows).not.toEqual(first.rows);
    expect(second.setup.enemies).not.toEqual(first.setup.enemies);
    // Next-day neighbours are not copies.
    for (let day = 1; day < challenges.length; day += 1) {
      expect(challenges[day].rows).not.toEqual(challenges[day - 1].rows);
    }
  });

  it('only sets challenges a player can meet', () => {
    YEAR.forEach((dateKey) => {
      const { rows, setup, arena } = createDailyChallenge(dateKey);
      expect(getArenaMap(arena.id)?.playtestOnly).toBe(false);
      const spawn = PLAYER_SPAWNS[0];
      expect(rows[spawn.y][spawn.x]).toBe(' ');
      expect(setup.timeLimitMs).toBeGreaterThanOrEqual(60000);
      setup.enemies.forEach((enemy) => {
        expect(rows[enemy.y][enemy.x]).toBe(' ');
        expect(Math.abs(enemy.x - spawn.x) + Math.abs(enemy.y - spawn.y)).toBeGreaterThanOrEqual(8);
      });
      const crates = rows.flat().filter((cell) => cell === 'B').length;
      const { objective } = setup;
      if (objective.kind === 'hunt') {
        expect(objective.target).toBeGreaterThanOrEqual(1);
        expect(objective.target).toBeLessThanOrEqual(setup.enemies.length);
      }
      if (objective.kind === 'demolish') expect(objective.target * 3).toBeLessThan(crates);
      if (objective.kind === 'survive') expect(setup.bombLimit).toBeGreaterThanOrEqual(6);
      else expect(setup).not.toHaveProperty('bombLimit');
    });
  });

  it('plays as one shinobi on the day\'s map, enemies and rule', () => {
    const challenge = createDailyChallenge('2026-12-18');
    const state = gameReducer(null, {
      type: 'INIT', config: createDailyConfig(challenge),
    }) as GameEngineState;
    expect(state.config.mode).toBe('daily');
    expect(state.players.map((player) => player.characterId)).toEqual([challenge.characterId]);
    expect(state.monsters).toHaveLength(challenge.setup.enemies.length);
    expect(state.rngSeed).toBe(challenge.seed);
    expect(state.config.modifiers).toEqual([challenge.modifier]);
    expect(state.arenaRules).toBeTruthy();
    expect(state.challenge).toMatchObject({ result: 'running', enemyIds: state.monsters.map(({ id }) => id) });
  });

  it('says the objective in one line', () => {
    const base = { id: '2026-12-18', timeLimitMs: 140000, enemies: [] };
    const enemy = {
      kind: 'basic' as const, name: 'Rogue Genin', x: 9, y: 9,
    };
    expect(describeDailyObjective({
      ...base, objective: { kind: 'hunt', target: 2 }, enemies: [enemy, enemy, enemy],
    })).toBe('Defeat 2 of 3 enemies in 2:20');
    expect(describeDailyObjective({ ...base, objective: { kind: 'demolish', target: 40 } }))
      .toBe('Break 40 crates in 2:20');
    expect(describeDailyObjective({ ...base, objective: { kind: 'survive' }, bombLimit: 8 }))
      .toBe('Survive 2:20 with 8 bombs');
  });
});
