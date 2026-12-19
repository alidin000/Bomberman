import { gameReducer } from './reducer';
import { createInitialState } from './initialState';
import { parseMapRows } from './mapLoader';
import { createBomb } from './bombs';
import { withBomb } from './entityIds.testutil';
import {
  CLOSE_ESCAPE_GAP, MATCH_EVENT_LOG_LIMIT, escapeGap, recordChainReactions, trackMatchEvents,
} from './matchStats';
import { GameConfig, GameEngineState, PlayerState } from './types';
import { TICK_MS } from './constants';

// The match's event log is what the post-match highlights read: who fell to
// whose bomb, chain reactions, pickups, close escapes and time survived.
const openArena = parseMapRows([
  'WWWWWWWWWWWWWWW',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'WWWWWWWWWWWWWWW',
].map((row) => row.split('')));

const config: GameConfig = {
  mode: 'local',
  numPlayers: 3,
  totalRounds: 3,
  selectedMap: 'map1',
  map: openArena,
  selectedCharacters: ['sasuke', 'naruto', 'gaara'],
  seed: 11,
};

function liveRound(): GameEngineState {
  return { ...createInitialState(config), roundStartTicksRemaining: 0, monsters: [] };
}

function place(
  state: GameEngineState,
  playerId: string,
  patch: Partial<PlayerState>
): GameEngineState {
  return {
    ...state,
    players: state.players.map((player) => (
      player.id === playerId ? { ...player, ...patch } : player
    )),
  };
}

// A plain cross bomb of `range`, lit on the map the way a dropped one is.
function lit(
  state: GameEngineState,
  ownerId: string,
  x: number,
  y: number,
  fuseMs: number,
  range = 2
): GameEngineState {
  const next = withBomb(state, (id) => createBomb(id, ownerId, x, y, range, false, 'standard', fuseMs));
  const map = next.map.map((row) => [...row]);
  map[y][x] = { range, coords: { x, y }, ownerId };
  return { ...next, map };
}

function tick(state: GameEngineState, times = 1): GameEngineState {
  let next = state;
  for (let i = 0; i < times; i += 1) next = gameReducer(next, { type: 'TICK', deltaMs: TICK_MS })!;
  return next;
}

describe('match event log', () => {
  it('credits a fall to the rival whose bomb it was, and a self-kill to no one', () => {
    let state = place(liveRound(), 'player1', { x: 3, y: 3 });
    state = place(state, 'player2', { x: 4, y: 3 });
    state = place(state, 'player3', { x: 9, y: 6 });
    state = lit(state, 'player1', 3, 3, TICK_MS);
    state = tick(state);
    // P1's own bomb under P1's feet and a rival beside it: both fall.
    expect(state.players[0].alive).toBe(false);
    expect(state.players[1].alive).toBe(false);

    const stats = state.matchStats!;
    expect(stats.players.player1).toMatchObject({ eliminations: 1, selfEliminations: 1, falls: 1 });
    expect(stats.players.player2).toMatchObject({ eliminations: 0, selfEliminations: 0, falls: 1 });
    const falls = stats.log.filter((event) => event.kind === 'elimination');
    expect(falls).toEqual([
      expect.objectContaining({
        playerId: 'player1', byPlayerId: 'player1', cause: 'blast', round: 1
      }),
      expect.objectContaining({
        playerId: 'player2', byPlayerId: 'player1', cause: 'blast', round: 1
      }),
    ]);
  });

  it('counts time survived per player: to the fall, and to the round end for the winner', () => {
    let state = place(liveRound(), 'player2', { x: 9, y: 6 });
    state = place(state, 'player3', { x: 12, y: 8 });
    state = tick(state, 20);
    // P1 falls to their own bomb in tick 21, P2 in tick 41; P3 wins, so
    // outlasts P2 by the tick that ended the round.
    state = lit(place(state, 'player1', { x: 3, y: 3 }), 'player1', 3, 3, TICK_MS);
    state = tick(state, 20);
    state = lit(place(state, 'player2', { x: 9, y: 6 }), 'player2', 9, 6, TICK_MS);
    state = tick(state);
    expect(state.phase).toBe('round_end');

    const ticksLived = (id: string) => state.matchStats!.players[id].survivalTicks;
    expect(ticksLived('player1')).toBe(20);
    expect(ticksLived('player2')).toBe(40);
    expect(ticksLived('player3')).toBe(41);
    expect(state.matchStats!.roundStartTick).toBe(41);

    // The next round counts from where this one ended (P1 falls in its
    // first tick, living none of it), and keeps the log.
    let next = gameReducer(state, { type: 'DISMISS_DIALOG' })!;
    next = { ...next, roundStartTicksRemaining: 0 };
    next = lit(place(next, 'player1', { x: 3, y: 3 }), 'player1', 3, 3, TICK_MS);
    next = tick(next);
    expect(next.matchStats!.players.player1.survivalTicks).toBe(20);
    expect(next.matchStats!.players.player1.selfEliminations).toBe(2);
  });

  it('counts each life once when a fallen ninja regroups (campaign and raid lives)', () => {
    let state = tick(place(liveRound(), 'player2', { x: 9, y: 6 }), 10);
    state = lit(place(state, 'player1', { x: 3, y: 3 }), 'player1', 3, 3, TICK_MS);
    state = tick(state); // P1 falls in tick 11, having lived 10.
    state = tick(state, 9);
    // The engine brings P1 back at tick 20, as a shared life would.
    const revived = {
      ...state,
      players: state.players.map((player) => (
        player.id === 'player1' ? { ...player, alive: true, deathCause: undefined } : player
      )),
    };
    state = trackMatchEvents(state, revived, { type: 'TICK', deltaMs: TICK_MS })!;
    state = tick(state, 5);
    state = lit(place(state, 'player1', { x: 3, y: 3 }), 'player1', 3, 3, TICK_MS);
    state = tick(state); // Falls again in tick 26: 5 more.

    const own = state.matchStats!.players.player1;
    expect(own.falls).toBe(2);
    expect(own.survivalTicks).toBe(10 + 5);
  });

  it('measures a chain reaction from the bomb that started it', () => {
    let state = place(liveRound(), 'player1', { x: 1, y: 8 });
    state = place(state, 'player2', { x: 13, y: 1 });
    state = place(state, 'player3', { x: 13, y: 8 });
    // P2's bomb sets off P1's, which sets off P3's: one chain of three.
    state = lit(state, 'player2', 3, 3, TICK_MS);
    state = lit(state, 'player1', 5, 3, 2000);
    state = lit(state, 'player3', 7, 3, 2000);
    // A lone bomb going off the same tick is no chain.
    state = lit(state, 'player1', 11, 6, TICK_MS);
    state = tick(state);

    expect(state.bombs).toEqual([]);
    expect(state.matchStats!.players.player2.biggestChain).toBe(3);
    expect(state.matchStats!.players.player1?.biggestChain ?? 0).toBe(0);
    expect(state.matchStats!.log).toEqual([
      {
        kind: 'chain', round: 1, tick: 1, playerId: 'player2', length: 3
      },
    ]);
  });

  it('counts power-ups picked up', () => {
    let state = place(liveRound(), 'player1', { x: 3, y: 3 });
    const map = state.map.map((row) => [...row]);
    map[3][4] = 'AddBomb';
    map[3][5] = 'BlastRangeUp';
    state = { ...state, map };
    for (let step = 0; step < 20; step += 1) {
      state = gameReducer(state, { type: 'MOVE', playerId: 'player1', direction: 'right' })!;
    }
    expect(state.players[0].x).toBe(5);
    expect(state.matchStats!.players.player1.powerUps).toBe(2);
    // Ticks that only age the pickup messages count nothing more.
    expect(tick(state, 5).matchStats!.players.player1.powerUps).toBe(2);
  });

  it('logs a close escape over the edge of a blast, not standing beside or diagonal to it', () => {
    // The blast's cross: (6..10, 4) and (8, 2..6).
    let state = place(liveRound(), 'player1', { x: 9, y: 4.9 }); // leaning into the arm
    state = place(state, 'player2', { x: 10, y: 5 }); // on the tile beside the arm's end
    state = place(state, 'player3', { x: 11, y: 5 }); // diagonal to the arm's end
    state = lit(state, 'player1', 8, 4, TICK_MS);
    state = tick(state);

    expect(state.players.every((player) => player.alive)).toBe(true);
    const stats = state.matchStats!;
    expect(stats.players.player1).toMatchObject({ closeEscapes: 1, closestEscape: 0.25 });
    expect(stats.players.player2).toBeUndefined();
    expect(stats.players.player3).toBeUndefined();
    expect(stats.log).toEqual([
      {
        kind: 'closeEscape', round: 1, tick: 1, playerId: 'player1', gap: 0.25
      },
    ]);
  });

  it('keeps the closest escape, measured from the body a flame burns', () => {
    expect(escapeGap({ x: 3, y: 3 }, { x: 3, y: 3 })).toBe(0);
    // A body 0.65 cells off a flame cell's centre is still burnt.
    expect(escapeGap({ x: 3.65, y: 3 }, { x: 3, y: 3 })).toBe(0);
    expect(escapeGap({ x: 3.7, y: 3 }, { x: 3, y: 3 })).toBe(0.05);
    expect(escapeGap({ x: 4, y: 3 }, { x: 3, y: 3 })).toBeGreaterThan(CLOSE_ESCAPE_GAP);
    expect(escapeGap({ x: 4, y: 4 }, { x: 3, y: 3 })).toBeGreaterThan(CLOSE_ESCAPE_GAP);

    // Running off the end of a ray: just clear of it.
    let state = place(liveRound(), 'player1', { x: 6.7, y: 4 });
    state = lit(state, 'player2', 4, 4, TICK_MS);
    state = tick(state);
    expect(state.players[0].alive).toBe(true);
    expect(state.matchStats!.players.player1.closestEscape).toBe(0.05);
  });

  it('keeps the log to its limit while the counters keep everything', () => {
    let state = liveRound();
    for (let i = 0; i < MATCH_EVENT_LOG_LIMIT + 6; i += 1) {
      state = recordChainReactions({ ...state, tick: i }, [{ ownerId: 'player1', length: 2 + (i % 3) }]);
    }
    expect(state.matchStats!.log).toHaveLength(MATCH_EVENT_LOG_LIMIT);
    expect(state.matchStats!.log[0]).toMatchObject({ tick: 6 });
    expect(state.matchStats!.players.player1.biggestChain).toBe(4);
  });

  it('leaves the stats object alone on a step with no event, and a new match starts without', () => {
    let state = place(liveRound(), 'player1', { x: 3, y: 3 });
    state = lit(state, 'player1', 3, 3, TICK_MS);
    state = tick(state);
    const { matchStats } = state;
    expect(matchStats).toBeDefined();
    // Online rooms send changed top-level keys: a quiet tick must not resend it.
    expect(tick(state).matchStats).toBe(matchStats);
    expect(gameReducer(state, { type: 'MOVE', playerId: 'player2', direction: 'left' })!.matchStats)
      .toBe(matchStats);

    expect(gameReducer(state, { type: 'RESTART' })!.matchStats).toBeUndefined();
    expect(gameReducer(null, { type: 'INIT', config })!.matchStats).toBeUndefined();
  });
});
