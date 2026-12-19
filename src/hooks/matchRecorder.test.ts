/* eslint-disable no-param-reassign */
import { readFileSync } from 'node:fs';
import { parseMapRows } from '../engine/mapLoader';
import { GameConfig, GameEngineState } from '../engine/types';
import {
  EngineLoop, advanceEngineFrame, applyEngineAction, createEngineLoop,
} from './engineLoop';
import { createMatchRecorder } from './matchRecorder';
import { playReplayToEnd } from './replayPlayback';
import {
  PackedReplay,
  decodeReplayStream,
  isPackedReplay,
  playRecording,
  replayStreamText,
  unpackReplay,
} from '../network/replay';

// A local match is recorded as the actions the engine loop reduced, CPU
// players' moves and bombs included, and replays to the identical state.

function stageMap(mapId: string) {
  return parseMapRows(readFileSync(`public/maps/${mapId}.txt`, 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((row) => row.split('')));
}

// A human seat and two CPUs, best of three.
const config: GameConfig = {
  mode: 'local',
  numPlayers: 3,
  totalRounds: 3,
  selectedMap: 'hiddenLeaf',
  stageId: 'hiddenLeaf',
  map: stageMap('hiddenLeaf'),
  selectedCharacters: ['naruto', 'deidara', 'gaara'],
  seed: 90210,
  controllers: ['human', 'cpu-hard', 'cpu-normal'],
};

// Display frames are uneven: held moves repeat per frame, so the number of
// moves between two ticks varies with them.
const FRAMES_MS = [1000 / 60, 1000 / 30, 7, 1000 / 60, 52, 1000 / 144, 140];

function recordingLoop(): EngineLoop {
  const loop = createEngineLoop();
  loop.recorder = createMatchRecorder();
  return loop;
}

/**
 * Plays until the match is over: the human seat walks and bombs now and
 * then, pauses once, and each round result is dismissed.
 */
function playMatch(loop: EngineLoop, maxFrames = 60_000): void {
  for (let frame = 0; frame < maxFrames; frame += 1) {
    const state = loop.state!;
    if (state.phase === 'game_over') return;
    if (state.phase === 'round_end') {
      applyEngineAction(loop, { type: 'DISMISS_DIALOG' });
    } else {
      if (frame === 400) applyEngineAction(loop, { type: 'PAUSE' });
      if (frame === 401) applyEngineAction(loop, { type: 'RESUME' });
      if (frame % 90 === 0 && state.players[0].alive) {
        const direction = (['right', 'down', 'left', 'up'] as const)[(frame / 90) % 4];
        applyEngineAction(loop, { type: 'MOVE', playerId: 'player1', direction });
        loop.activeMovement.player1 = { accumulatorMs: 0, direction, key: 'k' };
      }
      if (frame % 90 === 45) applyEngineAction(loop, { type: 'DROP_BOMB', playerId: 'player1' });
    }
    advanceEngineFrame(loop, FRAMES_MS[frame % FRAMES_MS.length]);
  }
}

describe('match recorder', () => {
  it('replays a best-of-three with CPU players to the identical final state', () => {
    const loop = recordingLoop();
    applyEngineAction(loop, { type: 'INIT', config });
    playMatch(loop);
    const live = loop.state as GameEngineState;
    expect(live.phase).toBe('game_over');
    expect(live.round).toBeGreaterThan(1);

    const replay = loop.recorder!.finished as PackedReplay;
    expect(replay).not.toBeNull();
    // The CPUs' decisions are in the stream as ordinary actions.
    expect(replay.stream).toMatch(/b2/);
    expect(replay.stream).toMatch(/m3[udlr]/);
    expect(replay.stream).toMatch(/n/);

    // Through storage (JSON), then the reducer alone, then the playback driver.
    const stored: unknown = JSON.parse(JSON.stringify(replay));
    expect(isPackedReplay(stored)).toBe(true);
    const restored = stored as PackedReplay;
    expect(playRecording(unpackReplay(restored))).toEqual(live);
    expect(playReplayToEnd(restored)).toEqual(live);
    // The event log the highlights read replays too.
    expect(live.matchStats).toBeDefined();
  });

  it('records a rematch from its own fresh seed', () => {
    const loop = recordingLoop();
    applyEngineAction(loop, { type: 'INIT', config: { ...config, totalRounds: 1 } });
    playMatch(loop);
    const first = loop.recorder!.finished;
    expect(first).not.toBeNull();

    applyEngineAction(loop, { type: 'RESTART' });
    expect(loop.state!.config.seed).not.toBe(config.seed);
    // The result screen offers only the match it shows.
    for (let frame = 0; frame < 200; frame += 1) advanceEngineFrame(loop, 1000 / 60);
    expect(loop.recorder!.finished).toBeNull();

    playMatch(loop);
    const second = loop.recorder!.finished as PackedReplay;
    expect(second).not.toBe(first);
    expect(second.config.seed).toBe(loop.state!.config.seed);
    expect(playReplayToEnd(second)).toEqual(loop.state);
  });

  it('leaves out steps that change nothing', () => {
    const loop = recordingLoop();
    applyEngineAction(loop, { type: 'INIT', config: { ...config, totalRounds: 1 } });
    for (let frame = 0; frame < 300; frame += 1) advanceEngineFrame(loop, 1000 / 60);
    const { writer } = loop.recorder!;
    const written = () => decodeReplayStream(replayStreamText(writer)).length;
    const before = written();
    // Walk up until something blocks the way, and on into it.
    let moved = 0;
    for (let i = 0; i < 80; i += 1) {
      const { y } = loop.state!.players[0];
      applyEngineAction(loop, { type: 'MOVE', playerId: 'player1', direction: 'up' });
      if (loop.state!.players[0].y !== y) moved += 1;
    }
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(80);
    expect(written() - before).toBe(moved);
  });
});
