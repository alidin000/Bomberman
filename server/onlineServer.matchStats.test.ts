// @vitest-environment node
import { readFileSync } from 'node:fs';
import { snapshotForDelivery } from './onlineServer';
import { parseMapRows } from '../src/engine/mapLoader';
import { GameConfig, GameEngineState } from '../src/engine/types';
import {
  advanceEngineFrame, applyEngineAction, createEngineLoop,
} from '../src/hooks/engineLoop';
import { MATCH_EVENT_LOG_LIMIT } from '../src/engine/matchStats';

// The match event log (GameEngineState.matchStats) rides in the state the
// server streams. It is one top-level key, replaced only on a step with an
// event, so a patch carries it only then, and its log is capped. This
// measures what it adds to full snapshots and to the patch stream.

const config: GameConfig = {
  mode: 'local',
  numPlayers: 4,
  totalRounds: 2,
  selectedMap: 'hiddenLeaf',
  stageId: 'hiddenLeaf',
  map: parseMapRows(readFileSync('public/maps/hiddenLeaf.txt', 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((row) => row.split(''))),
  selectedCharacters: ['naruto', 'deidara', 'gaara', 'sasuke'],
  seed: 4242,
  // CPUs stand in for four online players: they bomb, chain and pick up.
  controllers: ['cpu-hard', 'cpu-hard', 'cpu-normal', 'cpu-normal'],
};

// JSON leaves an undefined key out, as if the state never had it.
function withoutStats(state: GameEngineState): GameEngineState {
  return { ...state, matchStats: undefined };
}

function patchChars(before: GameEngineState, after: GameEngineState): number {
  const message = snapshotForDelivery({ needsFullSnapshot: false }, before, after, 0, 0, 1);
  return JSON.stringify(message).length;
}

describe('match event log in online snapshots', () => {
  it('adds little to full snapshots and rides only in patches of steps with an event', () => {
    const loop = createEngineLoop();
    applyEngineAction(loop, { type: 'INIT', config });
    let patches = 0;
    let patchesWithStats = 0;
    let withLog = 0;
    let withoutLog = 0;
    for (let frame = 0; frame < 20_000 && loop.state!.phase !== 'game_over'; frame += 1) {
      const before = loop.state!;
      if (before.phase === 'round_end') applyEngineAction(loop, { type: 'DISMISS_DIALOG' });
      else advanceEngineFrame(loop, 50);
      const after = loop.state!;
      if (after !== before) {
        const message = snapshotForDelivery({ needsFullSnapshot: false }, before, after, 0, 0, 1);
        patches += 1;
        if (message && 'patch' in message && message.patch && 'matchStats' in message.patch) {
          patchesWithStats += 1;
        }
        withLog += patchChars(before, after);
        withoutLog += patchChars(withoutStats(before), withoutStats(after));
      }
    }
    const final = loop.state!;
    expect(final.phase).toBe('game_over');
    const stats = final.matchStats!;
    expect(stats.log.length).toBeGreaterThan(0);
    expect(stats.log.length).toBeLessThanOrEqual(MATCH_EVENT_LOG_LIMIT);

    const full = JSON.stringify(final).length;
    const fullWithout = JSON.stringify(withoutStats(final)).length;
    const statsChars = full - fullWithout;
    // Measured at seed 4242 (two rounds, 3,276 ticks): the full snapshot is
    // 45.6k characters, 2.6k (6%) of them the event log, its 24 entries
    // capped. 68 of 3,397 patches carried it, adding 0.9% to the stream.
    expect(fullWithout).toBeGreaterThan(30_000);
    expect(statsChars).toBeLessThan(3_000);
    expect(statsChars / fullWithout).toBeLessThan(0.08);

    // Quiet steps (nearly all of them) do not resend it.
    expect(patchesWithStats).toBeGreaterThan(0);
    expect(patchesWithStats / patches).toBeLessThan(0.05);
    expect((withLog - withoutLog) / withoutLog).toBeLessThan(0.02);
  });
});
