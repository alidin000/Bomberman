import { parseMapRows } from '../engine/mapLoader';
import { defaultMap } from '../constants/contants';
import { GameConfig, GameEngineState } from '../engine/types';
import { PackedReplay, REPLAY_VERSION } from '../network/replay';
import {
  REPLAY_ROUND_BREAK_MS,
  advanceReplayPlayback,
  createReplayPlayback,
  playReplayToEnd,
} from './replayPlayback';

// A replay holds the order of actions, not their times. Playback puts ticks
// TICK_MS apart, a player's moves their repeat time apart inside the tick
// they were recorded in, and a pause for each round's result.

const config: GameConfig = {
  numPlayers: 2,
  totalRounds: 3,
  selectedMap: 'map1',
  selectedCharacters: ['naruto', 'gaara'],
  map: parseMapRows(defaultMap),
};

function replayOf(stream: string): PackedReplay {
  return { version: REPLAY_VERSION, config, stream };
}

function x(state: GameEngineState | null): number {
  return state!.players[0].x;
}

describe('replay playback', () => {
  it('plays ticks 50 ms apart and a player\'s moves at their repeat pace', () => {
    // Moves count only once the 3 s round countdown (60 ticks) is over.
    const playback = createReplayPlayback(replayOf('t61m1rm1rt'));
    const state = () => playback.loop.state;
    const start = x(state());

    advanceReplayPlayback(playback, 49);
    expect(playback.ticksPlayed).toBe(0);
    advanceReplayPlayback(playback, 1);
    expect(playback.ticksPlayed).toBe(1);

    // The 61st tick (3050 ms) and the first move with it.
    advanceReplayPlayback(playback, 3000);
    expect(playback.ticksPlayed).toBe(61);
    const afterOne = x(state());
    expect(afterOne).toBeGreaterThan(start);

    // The next move waits for the 28 ms repeat.
    advanceReplayPlayback(playback, 27);
    expect(x(state())).toBe(afterOne);
    advanceReplayPlayback(playback, 1);
    expect(x(state())).toBeGreaterThan(afterOne);

    advanceReplayPlayback(playback, 21);
    expect(playback.ticksPlayed).toBe(61);
    advanceReplayPlayback(playback, 1);
    expect(playback.ticksPlayed).toBe(62);
    expect(playback.totalTicks).toBe(62);
    expect(playback.finished).toBe(true);
  });

  it('holds a round result before the next round runs on', () => {
    const playback = createReplayPlayback(replayOf('tnt'));
    advanceReplayPlayback(playback, 50 + REPLAY_ROUND_BREAK_MS + 49);
    expect(playback.ticksPlayed).toBe(1);
    advanceReplayPlayback(playback, 1);
    expect(playback.ticksPlayed).toBe(2);
  });

  it('ends on the same state at any frame rate', () => {
    const replay = replayOf('t62m1rm1dm2lt2b1m1dt4m2ut9');
    const playback = createReplayPlayback(replay);
    while (!playback.finished) advanceReplayPlayback(playback, 1000 / 60);

    expect(playback.loop.state).toEqual(playReplayToEnd(replay));
  });
});
