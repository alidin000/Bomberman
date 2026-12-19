import { gameReducer } from './reducer';
import { GameAction } from './actions';
import {
  ChallengeSetup, GameConfig, GameEngineState, Point,
} from './types';
import { TICK_MS } from './constants';
import { parseMapRows } from './mapLoader';
import { createBomb } from './bombs';
import { withBomb } from './entityIds.testutil';
import { VERSUS_ROUND_MS, isSuddenDeathMode } from './suddenDeath';
import { CHALLENGE_POINTS, getChallengeScore, getChallengeTimeLeftMs } from './challenge';

// A 15x10 arena: the player starts at (1,1); crates where a test puts them.
function rows(crates: Point[] = []): string[][] {
  return Array.from({ length: 10 }, (_, y) => Array.from({ length: 15 }, (__, x) => {
    if (y === 0 || y === 9 || x === 0 || x === 14) return 'W';
    return crates.some((crate) => crate.x === x && crate.y === y) ? 'B' : ' ';
  }));
}

function config(setup: Partial<ChallengeSetup>, crates: Point[] = [], seed = 11): GameConfig {
  return {
    mode: 'daily',
    numPlayers: 1,
    totalRounds: 1,
    selectedMap: 'test-arena',
    map: parseMapRows(rows(crates)),
    selectedCharacters: ['naruto'],
    seed,
    challenge: {
      id: '2026-12-18',
      objective: { kind: 'survive' },
      timeLimitMs: 30000,
      enemies: [],
      ...setup,
    },
  };
}

function reduce(state: GameEngineState | null, action: GameAction): GameEngineState {
  return gameReducer(state, action) as GameEngineState;
}

function start(matchConfig: GameConfig): GameEngineState {
  let state = reduce(null, { type: 'INIT', config: matchConfig });
  while (state.roundStartTicksRemaining > 0) state = reduce(state, { type: 'TICK', deltaMs: TICK_MS });
  return state;
}

function tickFor(state: GameEngineState, ms: number): GameEngineState {
  let next = state;
  for (let elapsed = 0; elapsed < ms && next.phase === 'playing'; elapsed += TICK_MS) {
    next = reduce(next, { type: 'TICK', deltaMs: TICK_MS });
  }
  return next;
}

// A bomb lit on (x, y) that belongs to nobody, so the player's bomb count
// and limit are untouched.
function charge(state: GameEngineState, x: number, y: number, range: number, fuseMs: number) {
  const next = withBomb(state, (id) => createBomb(id, 'test', x, y, range, false, 'standard', fuseMs));
  const map = next.map.map((row) => [...row]);
  map[y][x] = { range, coords: { x, y }, ownerId: 'test' };
  return { ...next, map };
}

describe('daily challenge rules', () => {
  it('starts its clock at GO with the day\'s enemies on the board', () => {
    const state = start(config({
      objective: { kind: 'hunt', target: 1 },
      enemies: [{
        kind: 'basic', name: 'Rogue Genin', x: 10, y: 6,
      }],
    }));
    expect(state.monsters.map(({ id, x, y }) => ({ id, x, y })))
      .toEqual([{ id: 'daily-enemy-1', x: 10, y: 6 }]);
    expect(state.challenge).toMatchObject({
      result: 'running', defeated: 0, bombsLeft: null, enemyIds: ['daily-enemy-1'],
    });
    expect(getChallengeTimeLeftMs(state)).toBe(30000);
    // Versus sudden death never runs: the challenge has its own clock.
    expect(isSuddenDeathMode(state)).toBe(false);
  });

  it('clears a hunt once enough enemies fall, and scores the clear', () => {
    let state = start(config({
      objective: { kind: 'hunt', target: 1 },
      enemies: [
        {
          kind: 'basic', name: 'Rogue Genin', x: 10, y: 6,
        },
        {
          kind: 'basic', name: 'Rogue Genin', x: 10, y: 2,
        },
      ],
    }, [{ x: 6, y: 6 }]));
    // A blast on the first enemy before its first step (700 ms).
    state = tickFor(charge(state, 10, 6, 1, TICK_MS), 3 * TICK_MS);
    expect(state.phase).toBe('game_over');
    expect(state.challenge).toMatchObject({ result: 'cleared', defeated: 1 });
    expect(state.resultMessage).toBe('Challenge cleared.');
    const score = getChallengeScore(state);
    const secondsLeft = Math.floor(getChallengeTimeLeftMs(state) / 1000);
    expect(score).toEqual({
      cleared: true,
      timeMs: (state.challenge!.endTick! - state.challenge!.startTick) * TICK_MS,
      score: CHALLENGE_POINTS.enemy + CHALLENGE_POINTS.clear
        + secondsLeft * CHALLENGE_POINTS.secondLeft,
    });
  });

  it('clears a demolition once enough crates are broken', () => {
    let state = start(config({ objective: { kind: 'demolish', target: 2 } }, [
      { x: 6, y: 5 }, { x: 8, y: 5 }, { x: 12, y: 8 },
    ]));
    state = tickFor(charge(state, 7, 5, 1, TICK_MS), 2 * TICK_MS);
    expect(state.challenge).toMatchObject({ result: 'cleared', cratesBroken: 2 });
    expect(getChallengeScore(state).score)
      .toBeGreaterThanOrEqual(2 * CHALLENGE_POINTS.crate + CHALLENGE_POINTS.clear);
  });

  it('fails a hunt when the time runs out, and clears a survival then', () => {
    const hunt = tickFor(start(config({
      objective: { kind: 'hunt', target: 1 },
      timeLimitMs: 2000,
      enemies: [{
        kind: 'basic', name: 'Rogue Genin', x: 12, y: 7,
      }],
    })), 2100);
    expect(hunt.challenge).toMatchObject({ result: 'failed' });
    expect(hunt.resultMessage).toBe('Time is up. Challenge failed.');
    expect(getChallengeScore(hunt).cleared).toBe(false);

    const survival = tickFor(start(config({ timeLimitMs: 2000 })), 2100);
    expect(survival.challenge).toMatchObject({ result: 'cleared' });
    expect(getChallengeTimeLeftMs(survival)).toBe(0);
  });

  it('fails when the player falls', () => {
    let state = start(config({ timeLimitMs: 60000 }));
    state = tickFor(charge(state, 2, 1, 2, TICK_MS), 3 * TICK_MS);
    expect(state.players[0].alive).toBe(false);
    expect(state.challenge).toMatchObject({ result: 'failed' });
    expect(state.resultMessage).toMatch(/Challenge failed\.$/);
  });

  it('stops the bomb key once the bomb limit is spent', () => {
    let state = start(config({ bombLimit: 2, timeLimitMs: 120000 }));
    const dropAndClear = (current: GameEngineState) => {
      const dropped = reduce(current, { type: 'DROP_BOMB', playerId: 'player1' });
      // Walk four cells along the open row, out of the blast, and wait it
      // out, so the next drop is not blocked by it.
      let next = dropped;
      for (let step = 0; step < 40; step += 1) {
        next = reduce(next, { type: 'MOVE', playerId: 'player1', direction: 'right' });
        next = reduce(next, { type: 'TICK', deltaMs: TICK_MS });
      }
      return { dropped, after: tickFor(next, 4000) };
    };
    const first = dropAndClear(state);
    expect(first.dropped.bombs).toHaveLength(1);
    expect(first.dropped.challenge!.bombsLeft).toBe(1);
    state = first.after;
    const second = dropAndClear(state);
    expect(second.dropped.bombs).toHaveLength(1);
    expect(second.dropped.challenge!.bombsLeft).toBe(0);
    state = second.after;
    expect(state.phase).toBe('playing');
    const refused = reduce(state, { type: 'DROP_BOMB', playerId: 'player1' });
    expect(refused.bombs).toEqual([]);
    expect(refused.challenge!.bombsLeft).toBe(0);
  });

  it('runs past the versus round time without a pressure block', () => {
    const state = tickFor(
      start(config({ timeLimitMs: VERSUS_ROUND_MS + 20000 })),
      VERSUS_ROUND_MS + 5000
    );
    expect(state.phase).toBe('playing');
    expect(state.pressureBlocksPlaced).toBe(0);
  });

  it('replays the day\'s seed on a retry, unlike a versus restart', () => {
    const daily = tickFor(start(config({ timeLimitMs: 1000 })), 1100);
    expect(daily.phase).toBe('game_over');
    const retried = reduce(daily, { type: 'RESTART' });
    expect(retried.rngSeed).toBe(start(config({ timeLimitMs: 1000 })).rngSeed);
    expect(retried.config.seed).toBe(11);
    const again = reduce(daily, { type: 'DISMISS_DIALOG' });
    expect(again.config.seed).toBe(11);
    expect(again.challenge).toMatchObject({ result: 'running', defeated: 0 });
  });

  it('leaves the other modes without a challenge', () => {
    const versus = start({ ...config({}), mode: 'local', numPlayers: 2 });
    expect(versus).not.toHaveProperty('challenge');
    expect(getChallengeScore(versus)).toEqual({ score: 0, cleared: false, timeMs: 0 });
  });
});
