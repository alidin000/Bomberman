import { GameMap } from '../model/gameItem';
import {
  ChallengeResult, ChallengeState, GameConfig, GameEngineState, MonsterState,
} from './types';
import { TICK_MS } from './constants';
import { placeBomb } from './bombs';
import { spawn } from './monsterSpawns';

// The daily challenge (`mode: 'daily'`). The day's seed decides the setup
// (content/dailyChallenge.ts) and it travels in `config.challenge`; this file
// keeps its clock and counts, limits the bomb key and ends the match.
// Everything else plays by the ordinary rules. The clock runs in engine
// ticks (TICK_MS each) from GO, so the state changes only when a count does.

export function isChallengeConfig(config: Pick<GameConfig, 'mode' | 'challenge'>): boolean {
  return config.mode === 'daily' && !!config.challenge;
}

/** The day's enemies, standing where the setup put them. */
export function createChallengeEnemies(config: GameConfig): MonsterState[] {
  if (!isChallengeConfig(config)) return [];
  return (config.challenge?.enemies ?? []).map((enemy, index) => spawn({
    id: `daily-enemy-${index + 1}`,
    name: enemy.name,
    x: enemy.x,
    y: enemy.y,
    kind: enemy.kind,
  }));
}

const crateCounts = new WeakMap<GameMap, number>();

// The board changes identity only when something on it does, so most ticks
// read the count back.
function countCrates(map: GameMap): number {
  const cached = crateCounts.get(map);
  if (cached !== undefined) return cached;
  let count = 0;
  for (let y = 0; y < map.length; y += 1) {
    const row = map[y];
    for (let x = 0; x < row.length; x += 1) {
      if (row[x] === 'Box') count += 1;
    }
  }
  crateCounts.set(map, count);
  return count;
}

/** The state with the challenge's clock started; unchanged outside it. */
export function withChallenge(state: GameEngineState): GameEngineState {
  const setup = state.config.challenge;
  if (!isChallengeConfig(state.config) || !setup) return state;
  const challenge: ChallengeState = {
    startTick: state.tick,
    deadlineTick: state.tick + Math.ceil(setup.timeLimitMs / TICK_MS),
    enemyIds: state.monsters.map((monster) => monster.id),
    defeated: 0,
    cratesAtStart: countCrates(state.map),
    cratesBroken: 0,
    bombsLeft: setup.bombLimit ?? null,
    result: 'running',
  };
  return { ...state, challenge };
}

/**
 * The bomb key under a bomb limit: refused once the bombs are spent, and a
 * bomb that was placed spends one. Without a limit it is plain placeBomb.
 */
export function placeBombWithinLimit(state: GameEngineState, playerId: string): GameEngineState {
  const { challenge } = state;
  if (!challenge || challenge.bombsLeft === null) return placeBomb(state, playerId);
  if (challenge.bombsLeft <= 0) return state;
  const next = placeBomb(state, playerId);
  if (next.entityIds?.bomb === state.entityIds?.bomb) return next;
  return { ...next, challenge: { ...challenge, bombsLeft: challenge.bombsLeft - 1 } };
}

function countDefeated(challenge: ChallengeState, monsters: MonsterState[]): number {
  let alive = 0;
  for (let index = 0; index < monsters.length; index += 1) {
    if (challenge.enemyIds.includes(monsters[index].id)) alive += 1;
  }
  return challenge.enemyIds.length - alive;
}

function withCounts(state: GameEngineState, challenge: ChallengeState): GameEngineState {
  const defeated = countDefeated(challenge, state.monsters);
  const cratesBroken = Math.max(0, challenge.cratesAtStart - countCrates(state.map));
  if (defeated === challenge.defeated && cratesBroken === challenge.cratesBroken) return state;
  return { ...state, challenge: { ...challenge, defeated, cratesBroken } };
}

function objectiveMet(state: GameEngineState, challenge: ChallengeState): boolean {
  const objective = state.config.challenge?.objective;
  if (objective?.kind === 'hunt') return challenge.defeated >= objective.target;
  if (objective?.kind === 'demolish') return challenge.cratesBroken >= objective.target;
  return false;
}

function deathSummary(state: GameEngineState): string {
  return state.players
    .map((player) => (player.alive ? '' : player.deathReason ?? ''))
    .filter(Boolean)
    .join(' ');
}

function endChallenge(
  state: GameEngineState,
  challenge: ChallengeState,
  result: Exclude<ChallengeResult, 'running'>,
  resultMessage: string
): GameEngineState {
  return {
    ...state,
    challenge: { ...challenge, result, endTick: state.tick },
    resultMessage,
    phase: 'game_over',
    roundProcessed: true,
    paused: true,
  };
}

/**
 * Brings the counts up to date and ends the challenge: failed when the
 * player falls (a fall on the deciding tick counts as a fall), cleared once
 * the objective holds, and when the time runs out, cleared for a survival
 * objective and failed for the others.
 */
export function settleChallenge(state: GameEngineState): GameEngineState {
  if (state.roundProcessed || state.phase !== 'playing' || !state.challenge) return state;
  const counted = withCounts(state, state.challenge);
  const challenge = counted.challenge as ChallengeState;
  if (challenge.result !== 'running') return counted;
  const fallen = counted.players.length > 0 && counted.players.every((player) => !player.alive);
  if (fallen) {
    const summary = deathSummary(counted);
    return endChallenge(counted, challenge, 'failed', summary ? `${summary} Challenge failed.` : 'Challenge failed.');
  }
  if (objectiveMet(counted, challenge)) {
    return endChallenge(counted, challenge, 'cleared', 'Challenge cleared.');
  }
  if (counted.tick < challenge.deadlineTick) return counted;
  return counted.config.challenge?.objective.kind === 'survive'
    ? endChallenge(counted, challenge, 'cleared', 'Survived to the bell. Challenge cleared.')
    : endChallenge(counted, challenge, 'failed', 'Time is up. Challenge failed.');
}

/** Time left on the challenge's clock, in ms. */
export function getChallengeTimeLeftMs(state: GameEngineState): number {
  const { challenge } = state;
  if (!challenge) return 0;
  const now = challenge.endTick ?? state.tick;
  return Math.max(0, (challenge.deadlineTick - now) * TICK_MS);
}

// Points: every enemy and crate counts, and a clear adds a bonus for the
// seconds and the bombs left, so two clears of the same day still rank.
export const CHALLENGE_POINTS = {
  enemy: 100,
  crate: 10,
  clear: 500,
  secondLeft: 10,
  bombLeft: 25,
} as const;

export interface ChallengeScore {
  score: number;
  cleared: boolean;
  // Time played, GO to the end (or to now while it runs).
  timeMs: number;
}

export function getChallengeScore(state: GameEngineState): ChallengeScore {
  const { challenge } = state;
  if (!challenge) return { score: 0, cleared: false, timeMs: 0 };
  const cleared = challenge.result === 'cleared';
  const now = challenge.endTick ?? state.tick;
  const secondsLeft = Math.floor(getChallengeTimeLeftMs(state) / 1000);
  const score = challenge.defeated * CHALLENGE_POINTS.enemy
    + challenge.cratesBroken * CHALLENGE_POINTS.crate
    + (cleared
      ? CHALLENGE_POINTS.clear
        + secondsLeft * CHALLENGE_POINTS.secondLeft
        + (challenge.bombsLeft ?? 0) * CHALLENGE_POINTS.bombLeft
      : 0);
  return { score, cleared, timeMs: Math.max(0, now - challenge.startTick) * TICK_MS };
}
