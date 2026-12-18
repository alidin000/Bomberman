/* eslint-disable no-param-reassign -- the playback object is the mutable replay owner */
import {
  gameReducer,
  GameAction,
  TICK_MS,
} from '../engine';
import {
  PackedReplay,
  ReplayStreamReader,
  countReplayTicks,
  createReplayStreamReader,
  readReplayAction,
} from '../network/replay';
import { EngineLoop, createEngineLoop, getMoveRepeatMs } from './engineLoop';
import { clearMotion, recordPlayerStep, recordTickMotion } from './motionStore';
import { clearCues, recordStepCues } from './cueStore';

// Plays a packed replay back through the reducer, in the same engine loop
// shape the live match used, so the normal scene draws it with the same
// interpolation and cues. The recording holds actions, not their times: a
// tick is due TICK_MS after the one before, and a move RepeatMs after that
// player's previous move, inside the tick it was recorded in.

/** How long a round's result holds before the next round starts. */
export const REPLAY_ROUND_BREAK_MS = 1600;

type ScheduledAction = { action: GameAction; dueMs: number };

export type ReplayPlayback = {
  loop: EngineLoop;
  reader: ReplayStreamReader;
  // Replay time played so far.
  clockMs: number;
  // When the latest tick was due, and the latest action of any kind.
  tickDueMs: number;
  lastDueMs: number;
  // When each player's latest move was due.
  moveDueMs: Record<string, number>;
  next: ScheduledAction | null;
  ticksPlayed: number;
  totalTicks: number;
  finished: boolean;
};

const RESET_ACTIONS = new Set<GameAction['type']>(['INIT', 'RESTART', 'DISMISS_DIALOG']);

/** Applies one recorded action at its due time, recording motion and cues like the live loop. */
function applyRecorded(loop: EngineLoop, action: GameAction, dueMs: number): void {
  const before = loop.state;
  const after = gameReducer(before, action);
  loop.state = after;
  const { motion } = loop;
  if (!before || !after || RESET_ACTIONS.has(action.type)) {
    clearMotion(motion);
    if (motion.cues) clearCues(motion.cues);
    return;
  }
  if (before === after) return;
  if (motion.cues) {
    const mover = action.type === 'MOVE' ? action.playerId : undefined;
    recordStepCues(motion.cues, before, after, dueMs, mover);
  }
  if (action.type === 'MOVE') {
    const player = before.players.find((item) => item.id === action.playerId);
    const repeatMs = player ? getMoveRepeatMs(player) : TICK_MS;
    recordPlayerStep(motion, before, after, action.playerId, dueMs, repeatMs);
    return;
  }
  recordTickMotion(motion, before, after, dueMs, action.type === 'TICK' ? action.deltaMs : TICK_MS);
}

function schedule(playback: ReplayPlayback, action: GameAction): ScheduledAction {
  let dueMs: number;
  if (action.type === 'TICK') {
    dueMs = Math.max(playback.lastDueMs, playback.tickDueMs + action.deltaMs);
    playback.tickDueMs = dueMs;
  } else if (action.type === 'DISMISS_DIALOG') {
    // The round's result stays up a moment, then the next round runs on.
    dueMs = Math.max(playback.lastDueMs, playback.tickDueMs) + REPLAY_ROUND_BREAK_MS;
    playback.tickDueMs = dueMs;
  } else if (action.type === 'MOVE') {
    const player = playback.loop.state?.players.find((item) => item.id === action.playerId);
    const repeatMs = player ? getMoveRepeatMs(player) : TICK_MS;
    const previous = playback.moveDueMs[action.playerId] ?? -Infinity;
    const wanted = Math.min(
      playback.tickDueMs + TICK_MS,
      Math.max(playback.tickDueMs, previous + repeatMs)
    );
    dueMs = Math.max(playback.lastDueMs, wanted);
    playback.moveDueMs[action.playerId] = dueMs;
  } else {
    dueMs = Math.max(playback.lastDueMs, playback.tickDueMs);
  }
  playback.lastDueMs = dueMs;
  return { action, dueMs };
}

export function createReplayPlayback(replay: PackedReplay): ReplayPlayback {
  const loop = createEngineLoop();
  applyRecorded(loop, { type: 'INIT', config: replay.config }, 0);
  return {
    loop,
    reader: createReplayStreamReader(replay.stream),
    clockMs: 0,
    tickDueMs: 0,
    lastDueMs: 0,
    moveDueMs: {},
    next: null,
    ticksPlayed: 0,
    totalTicks: countReplayTicks(replay.stream),
    finished: false,
  };
}

/** Plays `deltaMs` of replay time: every action due by then, in order. */
export function advanceReplayPlayback(playback: ReplayPlayback, deltaMs: number): void {
  playback.clockMs += Math.max(0, deltaMs);
  while (!playback.finished) {
    if (!playback.next) {
      const action = readReplayAction(playback.reader);
      if (!action) {
        playback.finished = true;
        break;
      }
      playback.next = schedule(playback, action);
    }
    if (playback.next.dueMs > playback.clockMs) break;
    const { action, dueMs } = playback.next;
    playback.next = null;
    applyRecorded(playback.loop, action, dueMs);
    if (action.type === 'TICK') playback.ticksPlayed += 1;
  }
  // One clock for glides and poses: it runs on through round results.
  playback.loop.motion.simTimeMs = playback.clockMs;
  if (playback.loop.motion.cues) playback.loop.motion.cues.clockMs = playback.clockMs;
}

/** Plays the whole replay at once: the state it ends on. */
export function playReplayToEnd(replay: PackedReplay) {
  const playback = createReplayPlayback(replay);
  while (!playback.finished) advanceReplayPlayback(playback, 60_000);
  return playback.loop.state;
}
