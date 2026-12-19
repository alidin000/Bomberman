import { gameReducer } from './reducer';
import { createInitialState } from './initialState';
import { parseMapRows } from './mapLoader';
import { SHARED_SCREEN_MAX_DELTA_X, SHARED_SCREEN_MAX_DELTA_Y, sharesScreen } from './players';
import { Direction, GameConfig, GameEngineState } from './types';

// 40x24 open arena: room to walk well past the 12x8 shared screen.
const openArena = parseMapRows(Array.from({ length: 24 }, (_, y) => (
  y === 0 || y === 23 ? 'W'.repeat(40) : `W${' '.repeat(38)}W`
)).map((row) => row.split('')));

const local: GameConfig = {
  mode: 'local',
  numPlayers: 2,
  totalRounds: 1,
  selectedMap: 'map1',
  map: openArena,
  selectedCharacters: ['naruto', 'sasuke'],
  seed: 1,
};

// What the server starts for an online arena room (server/onlineServer.ts).
const onlineArena: GameConfig = { ...local, mode: 'onlinePreview', sharedScreen: false };

function liveRound(config: GameConfig, positions: { x: number; y: number }[]): GameEngineState {
  const state = createInitialState(config);
  return {
    ...state,
    roundStartTicksRemaining: 0,
    monsters: [],
    players: state.players.map((player, index) => ({ ...player, ...positions[index] })),
  };
}

function move(state: GameEngineState, playerId: string, direction: Direction, steps: number) {
  let next = state;
  for (let step = 0; step < steps; step += 1) {
    next = gameReducer(next, { type: 'MOVE', playerId, direction })!;
  }
  return next;
}

describe('the shared-screen tether', () => {
  it('holds local players to one screen, and lets online players roam', () => {
    // Two players 12 cells apart, at the limit; player 2 walks 10 cells on.
    const start = [{ x: 5, y: 5 }, { x: 5 + SHARED_SCREEN_MAX_DELTA_X, y: 5 }];
    const localMoved = move(liveRound(local, start), 'player2', 'right', 100);
    expect(localMoved.players[1].x).toBe(5 + SHARED_SCREEN_MAX_DELTA_X);

    const onlineMoved = move(liveRound(onlineArena, start), 'player2', 'right', 100);
    expect(onlineMoved.players[1].x).toBeCloseTo(5 + SHARED_SCREEN_MAX_DELTA_X + 10);
  });

  it('lets online players part further than the escape stretch, down the map too', () => {
    const start = [{ x: 5, y: 2 }, { x: 5, y: 2 + SHARED_SCREEN_MAX_DELTA_Y }];
    const localMoved = move(liveRound(local, start), 'player2', 'down', 120);
    expect(localMoved.players[1].y).toBe(2 + SHARED_SCREEN_MAX_DELTA_Y);

    const onlineMoved = move(liveRound(onlineArena, start), 'player2', 'down', 120);
    expect(onlineMoved.players[1].y).toBeCloseTo(2 + SHARED_SCREEN_MAX_DELTA_Y + 12);
  });

  it('is on only for local matches with more than one player', () => {
    expect(sharesScreen(local)).toBe(true);
    expect(sharesScreen({ ...local, numPlayers: 3 })).toBe(true);
    // A recording or match from before the flag keeps the tether.
    expect(sharesScreen({ ...local, sharedScreen: undefined })).toBe(true);
    expect(sharesScreen({ ...local, numPlayers: 1 })).toBe(false);
    expect(sharesScreen(onlineArena)).toBe(false);
    // Campaign missions: one local player, or online co-op seats.
    expect(sharesScreen({ ...local, mode: 'solo' })).toBe(false);
    expect(sharesScreen({ ...local, mode: 'solo', sharedScreen: false })).toBe(false);
  });
});
