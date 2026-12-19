import { gameReducer } from '../../engine/reducer';
import { GameAction } from '../../engine/actions';
import { TICK_MS } from '../../engine/constants';
import { Direction, GameConfig, GameEngineState } from '../../engine/types';
import { createMatchRecorder, recordMatchStep } from '../../hooks/matchRecorder';
import { PackedReplay } from '../../network/replay';
import { GhostStep } from './dailyGhostTrack';

export interface DailyRun {
  replay: PackedReplay;
  stream: string;
  /** Where the run's ninja stood as each engine tick ended. */
  steps: GhostStep[];
}

const DIRECTIONS: Direction[] = ['right', 'down', 'left', 'up'];

/**
 * Plays daily runs the way the engine loop does, recording each one: the
 * ninja walks a square and drops a bomb now and then, until the run ends.
 * Returns each run's stream and where its ninja stood at each engine tick.
 */
export function playDailyRuns(config: GameConfig, count: number): DailyRun[] {
  const recorder = createMatchRecorder();
  // Assigned in step(): TypeScript cannot see that from the loops.
  let state = null as GameEngineState | null;
  let steps: GhostStep[] = [];
  const step = (action: GameAction) => {
    const before = state;
    state = gameReducer(before, action);
    recordMatchStep(recorder, before, state, action);
    // Where the ninja stands as each tick ends: the last state at that tick.
    const [player] = (state as GameEngineState).players;
    steps[(state as GameEngineState).tick] = {
      x: player.x, y: player.y, facing: player.facing, alive: player.alive,
    };
  };
  const runs: DailyRun[] = [];
  step({ type: 'INIT', config });
  for (let run = 0; run < count; run += 1) {
    steps = [];
    if (run > 0) step({ type: 'RESTART' });
    for (let frame = 0; frame < 6000 && state?.phase !== 'game_over'; frame += 1) {
      // A different walk each run, so a ghost from the wrong run shows.
      const direction = DIRECTIONS[Math.floor(frame / (9 + run * 4)) % 4];
      if (frame % 2 === 0) step({ type: 'MOVE', playerId: 'player1', direction });
      if (frame > 200 && frame % (97 + run * 31) === 0) {
        step({ type: 'DROP_BOMB', playerId: 'player1' });
      }
      step({ type: 'TICK', deltaMs: TICK_MS });
    }
    if (!recorder.finished) throw new Error(`run ${run} did not finish`);
    runs.push({ replay: recorder.finished, stream: recorder.finished.stream, steps });
  }
  return runs;
}
