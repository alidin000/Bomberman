import type {
  ArenaModifierId,
  ChallengeEnemy,
  ChallengeObjective,
  ChallengeSetup,
  GameConfig,
  MonsterKind,
  Point,
} from '../engine/types';
import { PLAYER_SPAWNS } from '../engine/constants';
import { parseMapRows } from '../engine/mapLoader';
import { nextRandom } from '../engine/random';
import { ARENA_MODIFIER_IDS } from '../engine/arenaModifiers';
import { ARENA_MAPS, ArenaMapEntry, arenaMapRows } from './arenaMaps';
import { CHARACTER_DEFINITIONS } from './characters';
import type { CharacterId, StageId } from './types';

// The daily challenge: one arena a day, the same for every player that day.
// The UTC date seeds everything a player meets: the arena, the shinobi, the
// crates (layout and drops), the enemies and where they stand, the arena
// rule, and the objective with its clock and bomb limit. Nothing is fetched:
// every copy of the game derives the same challenge from the date alone.

export const DAILY_PATH = '/daily';
export const DAILY_PLAY_PATH = '/daily/play';

export type DailyObjectiveKind = ChallengeObjective['kind'];

export interface DailyChallenge {
  /** The UTC day, "2026-12-18". */
  dateKey: string;
  seed: number;
  arena: ArenaMapEntry;
  characterId: CharacterId;
  modifier: ArenaModifierId;
  setup: ChallengeSetup;
  /** The arena's rows with the day's crates. */
  rows: string[][];
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** The UTC day `now` falls on, as "YYYY-MM-DD". */
export function dailyDateKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function isDailyDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_KEY.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  // "2026-02-30" parses to March: only a date that comes back as itself counts.
  return Number.isFinite(time) && dailyDateKey(new Date(time)) === value;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * "Friday 18 December 2026": the UTC day whatever the player's zone, spelled
 * the same in every browser (Intl's punctuation differs between engines).
 */
export function formatDailyDate(dateKey: string): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** FNV-1a over the date: a 32-bit seed every copy of the game agrees on. */
/* eslint-disable no-bitwise -- 32-bit hashing */
export function dailySeed(dateKey: string): number {
  const text = `explosive-shinobi-daily:${dateKey}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}
/* eslint-enable no-bitwise */

class Draws {
  private seed: number;

  constructor(seed: number) {
    this.seed = seed;
  }

  next(): number {
    const draw = nextRandom(this.seed);
    this.seed = draw.seed;
    return draw.value;
  }

  /** A whole number from min to max, both included. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }

  weighted<T extends string>(weights: Readonly<Record<T, number>>): T {
    const entries = Object.entries(weights) as [T, number][];
    let roll = this.next() * entries.reduce((sum, [, weight]) => sum + weight, 0);
    for (let index = 0; index < entries.length; index += 1) {
      roll -= entries[index][1];
      if (roll < 0) return entries[index][0];
    }
    return entries[entries.length - 1][0];
  }
}

// The cities are listed for the daily as for Local Arena; the playtest's
// control map is not.
const DAILY_ARENAS = ARENA_MAPS.filter((entry) => !entry.playtestOnly);
const OBJECTIVES: readonly DailyObjectiveKind[] = ['hunt', 'demolish', 'survive'];

const ENEMY_NAMES: Record<MonsterKind, string> = {
  basic: 'Rogue Genin',
  smart: 'Rogue Chunin',
  ghost: 'Mist Shade',
  fork: 'ANBU Hunter',
};

// A survival day sends the chasers; a hunt mixes in more of the slow ones.
const ENEMY_WEIGHTS: Record<DailyObjectiveKind, Record<MonsterKind, number>> = {
  hunt: {
    basic: 3, smart: 2, ghost: 2, fork: 1,
  },
  demolish: {
    basic: 2, smart: 1, ghost: 1, fork: 1,
  },
  survive: {
    basic: 1, smart: 3, ghost: 2, fork: 2,
  },
};

// The player starts in the first versus spawn; the crates leave its corner
// open, and no enemy starts within this many steps of it.
const SPAWN = PLAYER_SPAWNS[0];
const SPAWN_OPEN_STEPS = 2;
const ENEMY_MIN_STEPS = 8;
const ENEMY_SPACING_STEPS = 3;

const steps = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** The arena's walls with the day's crates: every open cell rolled again. */
function dailyRows(base: string[][], density: number, draws: Draws): string[][] {
  const height = base.length;
  return base.map((row, y) => row.map((cell, x) => {
    if (cell !== ' ' && cell !== 'B') return cell;
    const border = y === 0 || y === height - 1 || x === 0 || x === row.length - 1;
    if (border) return cell;
    const roll = draws.next();
    if (steps({ x, y }, SPAWN) <= SPAWN_OPEN_STEPS) return ' ';
    return roll < density ? 'B' : ' ';
  }));
}

/** Open cells the player can reach on foot once crates are cleared. */
function reachableFloor(rows: string[][]): Point[] {
  const seen = new Set<string>([`${SPAWN.x},${SPAWN.y}`]);
  const queue: Point[] = [SPAWN];
  for (let head = 0; head < queue.length; head += 1) {
    const { x, y } = queue[head];
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
      const next = { x: x + dx, y: y + dy };
      const cell = rows[next.y]?.[next.x];
      const key = `${next.x},${next.y}`;
      if (cell === undefined || cell === 'W' || seen.has(key)) return;
      seen.add(key);
      queue.push(next);
    });
  }
  return queue.filter(({ x, y }) => rows[y][x] === ' ');
}

function placeEnemies(
  rows: string[][],
  count: number,
  objective: DailyObjectiveKind,
  draws: Draws
): ChallengeEnemy[] {
  const candidates = reachableFloor(rows).filter((cell) => steps(cell, SPAWN) >= ENEMY_MIN_STEPS);
  const enemies: ChallengeEnemy[] = [];
  const pool = [...candidates];
  while (enemies.length < count && pool.length > 0) {
    const [cell] = pool.splice(Math.floor(draws.next() * pool.length), 1);
    if (enemies.every((enemy) => steps(enemy, cell) >= ENEMY_SPACING_STEPS)) {
      const kind = draws.weighted(ENEMY_WEIGHTS[objective]);
      enemies.push({
        kind, name: ENEMY_NAMES[kind], x: cell.x, y: cell.y,
      });
    }
  }
  return enemies;
}

const roundTo5s = (seconds: number) => Math.round(seconds / 5) * 5 * 1000;

/** The day's challenge. Pure: the same date always gives the same challenge. */
export function createDailyChallenge(dateKey: string): DailyChallenge {
  const seed = dailySeed(dateKey);
  const draws = new Draws(seed);
  const arena = draws.pick(DAILY_ARENAS);
  const characterId = draws.pick(CHARACTER_DEFINITIONS).id;
  const kind = draws.pick(OBJECTIVES);
  const modifier = draws.pick(ARENA_MODIFIER_IDS);
  const density = 0.3 + draws.next() * 0.25;
  const rows = dailyRows(arenaMapRows(arena.id), density, draws);

  let objective: ChallengeObjective;
  let enemyCount: number;
  let timeLimitMs: number;
  let bombLimit: number | undefined;
  if (kind === 'hunt') {
    enemyCount = draws.int(5, 8);
    const target = Math.max(4, enemyCount - draws.int(0, 2));
    objective = { kind, target };
    timeLimitMs = roundTo5s(40 + 20 * target);
  } else if (kind === 'demolish') {
    enemyCount = draws.int(2, 4);
    const target = draws.int(6, 10) * 5;
    objective = { kind, target };
    timeLimitMs = roundTo5s(60 + target);
  } else {
    enemyCount = draws.int(5, 8);
    objective = { kind };
    timeLimitMs = roundTo5s(draws.int(60, 90));
    bombLimit = draws.int(6, 12);
  }
  const enemies = placeEnemies(rows, enemyCount, kind, draws);
  // A hunt never asks for more enemies than stand on the map.
  if (objective.kind === 'hunt') {
    objective = { kind: 'hunt', target: Math.min(objective.target, enemies.length) };
  }

  return {
    dateKey,
    seed,
    arena,
    characterId,
    modifier,
    rows,
    setup: {
      id: dateKey,
      objective,
      timeLimitMs,
      ...(bombLimit === undefined ? {} : { bombLimit }),
      enemies,
    },
  };
}

/** The match the challenge plays: one shinobi, one round, the day's seed. */
export function createDailyConfig(challenge: DailyChallenge): GameConfig {
  const { arena } = challenge;
  return {
    mode: 'daily',
    numPlayers: 1,
    totalRounds: 1,
    selectedMap: arena.id,
    map: parseMapRows(challenge.rows),
    stageId: arena.family === 'village' ? arena.id as StageId : undefined,
    selectedCharacters: [challenge.characterId],
    seed: challenge.seed,
    modifiers: [challenge.modifier],
    challenge: challenge.setup,
  };
}

/** "2:15" */
export function formatChallengeClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** The objective in one line: "Defeat 5 of 7 enemies in 2:20". */
export function describeDailyObjective(setup: ChallengeSetup): string {
  const clock = formatChallengeClock(setup.timeLimitMs);
  const { objective } = setup;
  if (objective.kind === 'hunt') {
    return `Defeat ${objective.target} of ${setup.enemies.length} enemies in ${clock}`;
  }
  if (objective.kind === 'demolish') return `Break ${objective.target} crates in ${clock}`;
  return `Survive ${clock} with ${setup.bombLimit ?? 'unlimited'} bombs`;
}

/** The objective's short name: "Hunt", "Demolition", "Survival". */
export function dailyObjectiveTitle(kind: DailyObjectiveKind): string {
  if (kind === 'hunt') return 'Hunt';
  if (kind === 'demolish') return 'Demolition';
  return 'Survival';
}
