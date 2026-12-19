/* eslint-disable no-param-reassign -- the recorder is mutable loop-side state */
import { GameAction, GameConfig, GameEngineState } from '../engine';
import {
  PackedReplay,
  REPLAY_VERSION,
  ReplayStreamWriter,
  createReplayStreamWriter,
  replayStreamText,
  writeReplayAction,
} from '../network/replay';

// Records a local match as a packed replay while it is played: the config it
// started from, then every action the engine loop reduced, CPU players'
// included. Held moves repeat per display frame, so the actions themselves
// are the recording; the seed and the key presses alone would not replay.
// A step that changed nothing (a held move into a wall) replays the same
// without it, so it is left out.

/**
 * The longest stream kept, in characters. Three players with two CPUs write
 * about 200 a second of play, so this is well over an hour of a busy match;
 * a longer one stops recording rather than growing without bound.
 */
export const MAX_RECORDED_STREAM_CHARS = 1_000_000;

export type MatchRecorder = {
  // The INIT of the match being recorded; null while nothing is recorded.
  config: GameConfig | null;
  writer: ReplayStreamWriter;
  // The match just recorded to its end (a new object for each match); null
  // again as soon as the next match starts, so it is always this match's.
  finished: PackedReplay | null;
};

export function createMatchRecorder(): MatchRecorder {
  return { config: null, writer: createReplayStreamWriter(), finished: null };
}

function startsMatch(before: GameEngineState | null, action: GameAction): boolean {
  return action.type === 'INIT'
    || action.type === 'RESTART'
    || (action.type === 'DISMISS_DIALOG' && before?.phase === 'game_over');
}

/** Records one reducer step the loop just applied. */
export function recordMatchStep(
  recorder: MatchRecorder,
  before: GameEngineState | null,
  after: GameEngineState | null,
  action: GameAction
): void {
  if (!after) {
    recorder.config = null;
    return;
  }
  if (startsMatch(before, action)) {
    if (after === before) return;
    // A rematch or restart draws a fresh seed from the last match; its own
    // config replays it from scratch (createInitialState is all it ran).
    recorder.config = after.config;
    recorder.writer = createReplayStreamWriter();
    recorder.finished = null;
    return;
  }
  if (!recorder.config || after === before) return;
  if (
    !writeReplayAction(recorder.writer, action)
    || recorder.writer.text.length > MAX_RECORDED_STREAM_CHARS
  ) {
    recorder.config = null;
    return;
  }
  if (after.phase === 'game_over' && before?.phase !== 'game_over') {
    recorder.finished = {
      version: REPLAY_VERSION,
      config: recorder.config,
      stream: replayStreamText(recorder.writer),
    };
    recorder.config = null;
  }
}
