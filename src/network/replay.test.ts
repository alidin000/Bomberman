import {
  REPLAY_VERSION,
  ReplayFrame,
  countReplayTicks,
  decodeReplayStream,
  exportReplay,
  importReplay,
  isPackedReplay,
  packReplay,
  playRecording,
  recordReplay,
  replayActions,
  unpackReplay,
} from './replay';
import { GameAction } from '../engine/actions';
import { gameReducer } from '../engine/reducer';
import { TICK_MS } from '../engine/constants';
import { GameConfig, GameEngineState } from '../engine/types';
import { loadStageMapRows, parseMapRows } from '../engine/mapLoader';
import { defaultMap } from '../constants/contants';
import { getStageDefinition, StageId } from '../content';

// An online arena room, built the way the server's createConfig builds one.
function arenaRoom(stageId: StageId, seed: number): GameConfig {
  const stage = getStageDefinition(stageId);
  return {
    mode: 'onlinePreview',
    numPlayers: 2,
    totalRounds: 3,
    selectedMap: stage.mapId,
    stageId: stage.id,
    map: parseMapRows(loadStageMapRows(stage.mapId)),
    selectedCharacters: ['naruto', 'sasuke'],
    seed,
  };
}

describe('replay', () => {
  it('replays a seeded match to the identical state', () => {
    const config = {
      numPlayers: 2,
      totalRounds: 1,
      selectedMap: 'map1',
      map: parseMapRows(defaultMap),
      seed: 424242,
    };
    const frames: ReplayFrame[] = [
      { tick: 0, action: { type: 'TICK', deltaMs: 3000 } },
      { tick: 1, action: { type: 'DROP_BOMB', playerId: 'player1' } },
      ...Array.from({ length: 80 }, (_, index) => ({
        tick: index + 2,
        action: { type: 'TICK', deltaMs: 50 } as GameAction,
      })),
    ];

    const first = replayActions({ type: 'INIT', config }, frames);
    const second = replayActions({ type: 'INIT', config }, frames);

    // Guard against a vacuous pass: the bomb must actually have gone off.
    expect(first!.tick).toBeGreaterThan(0);
    expect(first!.bombs).toEqual([]);
    expect(first!.rngSeed).not.toBe(config.seed);
    expect(second).toEqual(first);
  });

  it('replays a match recorded while another room ran to the same state, ids included', () => {
    // Room A is recorded the way the server runs it: its ticks interleave
    // with room B's, and B starts between A's enemy casts.
    const init: GameAction = { type: 'INIT', config: arenaRoom('hiddenCloud', 4242) };
    const frames: ReplayFrame[] = [];
    let live = gameReducer(null, init) as GameEngineState;
    let other: GameEngineState | null = null;
    const record = (action: GameAction) => {
      frames.push({ tick: live.tick, action });
      live = gameReducer(live, action) as GameEngineState;
    };
    const otherDoes = (action: GameAction) => {
      other = gameReducer(other, action);
    };
    for (let step = 0; step < 200 && live.tick < 50; step += 1) {
      record({ type: 'TICK', deltaMs: TICK_MS });
      if (other) otherDoes({ type: 'TICK', deltaMs: TICK_MS });
      if (live.tick === 40 && !other) {
        otherDoes({ type: 'INIT', config: arenaRoom('hiddenLeaf', 777) });
        otherDoes({ type: 'TICK', deltaMs: 3000 });
        otherDoes({ type: 'DROP_BOMB', playerId: 'player1' });
        record({ type: 'DROP_BOMB', playerId: 'player1' });
      }
    }

    const replayed = replayActions(init, frames);

    // Guard against a vacuous pass: A minted a bomb and enemy hazards after
    // B started, and they are still live at the end.
    expect(other).not.toBeNull();
    expect(live.bombs).toHaveLength(1);
    expect(live.hazards.length).toBeGreaterThan(2);
    expect(replayed).toEqual(live);
  });

  it('imports valid replay recordings', () => {
    const raw = exportReplay({
      version: REPLAY_VERSION,
      initialState: null,
      frames: [
        { tick: 1, action: { type: 'PAUSE' } },
        { tick: 2, action: { type: 'RESUME' } },
      ],
    });

    expect(importReplay(raw).frames).toHaveLength(2);
  });

  it('rejects malformed replay recordings', () => {
    expect(() => importReplay(JSON.stringify({
      version: 1,
      initialState: null,
      frames: [],
    }))).toThrow(/Invalid replay/);
    expect(() => importReplay(JSON.stringify({
      version: REPLAY_VERSION,
      initialState: null,
      frames: [{ tick: 1, action: { type: 'MOVE', playerId: 'player1' } }],
    }))).toThrow(/Invalid replay/);
  });

  describe('packed recordings', () => {
    const config = {
      numPlayers: 2,
      totalRounds: 1,
      selectedMap: 'map1',
      map: parseMapRows(defaultMap),
      seed: 77,
    };
    // Every action a local match records, in a played order.
    const actions: GameAction[] = [
      { type: 'TICK', deltaMs: TICK_MS },
      { type: 'TICK', deltaMs: TICK_MS },
      { type: 'TICK', deltaMs: TICK_MS },
      { type: 'MOVE', playerId: 'player1', direction: 'right' },
      {
        type: 'MOVE', playerId: 'player2', direction: 'up', fallbackDirection: 'left'
      },
      { type: 'TICK', deltaMs: TICK_MS },
      { type: 'DROP_BOMB', playerId: 'player2' },
      { type: 'DETONATE_BOMBS', playerId: 'player1' },
      { type: 'USE_ULTIMATE', playerId: 'player1' },
      { type: 'PLACE_OBSTACLE', playerId: 'player2' },
      { type: 'TICK', deltaMs: 33.5 },
      { type: 'PAUSE' },
      { type: 'RESUME' },
      { type: 'SKIP_BOSS_INTRO' },
      { type: 'DISMISS_DIALOG' },
      {
        type: 'MOVE', playerId: 'player4', direction: 'down', fallbackDirection: 'right'
      },
      { type: 'RESTART' },
      { type: 'TICK', deltaMs: TICK_MS },
    ];
    const recording = recordReplay(null, [
      { tick: 0, action: { type: 'INIT', config } },
      ...actions.map((action) => ({ tick: 0, action })),
    ]);

    it('round-trips every recorded action through the packed stream', () => {
      const packed = packReplay(recording)!;
      expect(packed.version).toBe(REPLAY_VERSION);
      expect(packed.stream).toBe('t3m1rm2uLtb2x1u1o2T33.5;prknm4dRzt');
      expect(decodeReplayStream(packed.stream)).toEqual(actions);
      expect(countReplayTicks(packed.stream)).toBe(6);
      // Frames come back labelled with the ticks before them.
      const { frames } = unpackReplay(packed);
      expect(frames.map((frame) => frame.action))
        .toEqual(recording.frames.map((frame) => frame.action));
      expect(frames.map((frame) => frame.tick))
        .toEqual([0, 0, 1, 2, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5]);
    });

    it('replays a packed match to the same state as its frames', () => {
      const played = recordReplay(null, [
        { tick: 0, action: { type: 'INIT', config } },
        ...Array.from({ length: 70 }, (_, i) => ({ tick: i, action: { type: 'TICK', deltaMs: TICK_MS } as GameAction })),
        { tick: 70, action: { type: 'DROP_BOMB', playerId: 'player1' } },
        ...Array.from({ length: 80 }, (_, i) => ({ tick: 70 + i, action: { type: 'TICK', deltaMs: TICK_MS } as GameAction })),
      ]);
      const packed = packReplay(played)!;
      const stored: unknown = JSON.parse(JSON.stringify(packed));
      expect(isPackedReplay(stored)).toBe(true);
      expect(playRecording(unpackReplay(stored as typeof packed))).toEqual(playRecording(played));
    });

    it('does not pack what it cannot write, and rejects streams it cannot read', () => {
      expect(packReplay(recordReplay(null, []))).toBeNull();
      expect(packReplay(recordReplay(null, [
        { tick: 0, action: { type: 'INIT', config } },
        { tick: 0, action: { type: 'ACCEPT_REQUEST', playerId: 'player1', requestId: 'r1' } },
      ]))).toBeNull();
      ['q', 'm1', 'm1q', 'm0r', 'b', 'T12', 'T;', 't0'].forEach((stream) => {
        expect(() => decodeReplayStream(stream)).toThrow(/Invalid replay/);
        expect(isPackedReplay({ version: REPLAY_VERSION, config, stream })).toBe(false);
      });
      expect(isPackedReplay({ version: REPLAY_VERSION - 1, config, stream: 't' })).toBe(false);
      expect(isPackedReplay({ version: REPLAY_VERSION, config: { numPlayers: 2 }, stream: 't' })).toBe(false);
    });
  });
});
