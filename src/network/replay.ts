import { gameReducer } from '../engine/reducer';
import { GameAction } from '../engine/actions';
import { Direction, GameConfig, GameEngineState } from '../engine/types';
import { TICK_MS } from '../engine/constants';

// Bumped whenever simulation rules change, since an older recording would
// replay differently. v2: seeded drops, countdown freeze, lingering flames.
// v3: versus monsters never start inside pillars, crates or a spawn's reach;
// Naruto bomb cap, survival grace, charge pickups, orphaned manual bombs;
// enemy hazard timing, fading water clones, respawn holds.
// v4: a ninja in danger may stretch the shared screen and pass other ninjas;
// blasts and flames burn a smaller body (FLAME_HURT_RADIUS); campaign
// difficulty and lives; body flicker lands where it warned.
// v5: multi-round matches end once a ninja has won most of the rounds.
// v6: Ghost and Shield picked up on the map wear off like the others.
// v7: this round's rule changes: a route puzzle objective between the defense
// and the mini boss gate; scripted defense waves (wave enemies that reach the
// seal hit it once and leave; the seal holds 300 HP during waves); training
// mode (Training Dojo rooms): room goals end the round, preset charges,
// scripted patrol sentries, no crate drops and no sudden death; campaign
// loadouts from the village hub (config.loadout) apply at INIT, and a retry
// or restart drops the one-mission consumables; the campaign boss's entrance
// freezes the arena for BOSS_INTRO_MS (SKIP_BOSS_INTRO ends it early).
// v8: campaign stage layouts: per-village player spawns; secret rooms (a
// room's cracked wall drops nothing, walking into the room reveals its
// secret); a walled boss arena whose gates open when the boss unlocks, with
// the boss appearing at the arena's centre. SIMULATION_VERSION follows.
// v9: Normal campaign enemies move and detect like Hard's (Normal keeps its
// lives and gentler ability timing). SIMULATION_VERSION follows.
// v10: the village square in every campaign mission: no bombs, blasts,
// enemies, boss hazards or wave entries inside it, its props block movement,
// players in it cannot be hurt or tracked; the request board's requests
// (ACCEPT_REQUEST, marked cells from their own seed) and the stall
// (CAMPAIGN_PURCHASE), both taken while paused, from config.village.
// SIMULATION_VERSION follows.
// v11: bomb, boss hazard and enemy hazard ids come from counters in the match
// state (bomb-1, bomb-2, ...), not from counters every room in the process
// shared; they keep counting through a match's rounds. SIMULATION_VERSION
// follows.
// v12: one bump for the December 2026 changes, which ship together.
// - A match whose config says `sharedScreen: false` (every online room) no
//   longer keeps players within one shared screen of each other.
// - Boss raids (config.bossRaid): the mission starts in its boss arena with
//   the boss out and its entrance after the countdown, the seats in the
//   arena's corners, no square, objectives, burrows, waves or fog, the gates
//   shut; the boss's health and attack pace scale with the players; one
//   shared pool of lives regroups the fallen in the corner farthest from the
//   boss.
// - The match keeps an event log (GameEngineState.matchStats: falls, chain
//   reactions, pickups, close escapes, time survived) for the post-match
//   highlights; rules are unchanged. Recordings may also be packed: the
//   INIT config plus the action stream as short tokens (packReplay).
// - Arena rules (config.modifiers): volatile crates that light themselves
//   and powder crates that burst when broken, both marked from the
//   round's seed. The daily challenge mode (config.challenge): the day's
//   enemies, a bomb limit, its own clock and end, no sudden death, and a
//   restart keeps the day's seed.
// SIMULATION_VERSION follows.
export const REPLAY_VERSION = 12;

export interface ReplayFrame {
  // A label for the frame's place in time. Recordings made by the engine
  // loop (and packed ones) count the TICK actions before this one.
  tick: number;
  action: GameAction;
}

export interface ReplayRecording {
  version: typeof REPLAY_VERSION;
  initialState: GameEngineState | null;
  frames: ReplayFrame[];
}

export function recordReplay(
  initialState: GameEngineState | null,
  frames: ReplayFrame[]
): ReplayRecording {
  return { version: REPLAY_VERSION, initialState, frames };
}

export function replayActions(
  initialAction: GameAction,
  frames: ReplayFrame[]
): GameEngineState | null {
  let state = gameReducer(null, initialAction);
  frames.forEach((frame) => {
    state = gameReducer(state, frame.action);
  });
  return state;
}

/** Runs a recording from its initial state (or nothing) through every frame. */
export function playRecording(recording: ReplayRecording): GameEngineState | null {
  let state = recording.initialState;
  recording.frames.forEach((frame) => {
    state = gameReducer(state, frame.action);
  });
  return state;
}

export function exportReplay(recording: ReplayRecording): string {
  return JSON.stringify(recording);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isDirection(value: unknown): boolean {
  return value === 'up' || value === 'down' || value === 'left' || value === 'right';
}

function hasPlayerId(action: Record<string, unknown>): boolean {
  return typeof action.playerId === 'string' && action.playerId.length > 0;
}

function isGameAction(value: unknown): value is GameAction {
  if (!isRecord(value) || typeof value.type !== 'string') return false;

  switch (value.type) {
    case 'INIT':
      return isRecord(value.config)
        && typeof value.config.numPlayers === 'number'
        && typeof value.config.totalRounds === 'number'
        && typeof value.config.selectedMap === 'string'
        && Array.isArray(value.config.map);
    case 'MOVE':
      return hasPlayerId(value) && isDirection(value.direction)
        && (value.fallbackDirection === undefined || isDirection(value.fallbackDirection));
    case 'DROP_BOMB':
    case 'DETONATE_BOMBS':
    case 'USE_ULTIMATE':
    case 'PLACE_OBSTACLE':
      return hasPlayerId(value);
    case 'TICK':
      return typeof value.deltaMs === 'number' && Number.isFinite(value.deltaMs);
    case 'PAUSE':
    case 'RESUME':
    case 'DISMISS_DIALOG':
    case 'RESTART':
    case 'SKIP_BOSS_INTRO':
      return true;
    default:
      return false;
  }
}

function isReplayFrame(value: unknown): value is ReplayFrame {
  return isRecord(value)
    && typeof value.tick === 'number'
    && Number.isFinite(value.tick)
    && value.tick >= 0
    && isGameAction(value.action);
}

function isReplayRecording(value: unknown): value is ReplayRecording {
  return isRecord(value)
    && value.version === REPLAY_VERSION
    && (value.initialState === null || isRecord(value.initialState))
    && Array.isArray(value.frames)
    && value.frames.every(isReplayFrame);
}

export function importReplay(raw: string): ReplayRecording {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Invalid replay: JSON could not be parsed.');
  }

  if (!isReplayRecording(parsed)) {
    throw new Error('Invalid replay: schema validation failed.');
  }

  return parsed;
}

// Packed recordings. A local match reduces about a hundred actions a second
// (every repeat of every held move, every tick), too many to keep a few
// matches as JSON frames in localStorage. A packed recording keeps the INIT
// config and writes each later action as a short token:
//   t, t<n>          one tick of TICK_MS, or n of them in a row
//   T<ms>;           one tick of another length
//   m<s><d>[<F>]     MOVE: player slot digit (player1 is 1), direction
//                    u/d/l/r, then the fallback direction as a capital
//   b<s> x<s> u<s> o<s>  DROP_BOMB, DETONATE_BOMBS, USE_ULTIMATE, PLACE_OBSTACLE
//   p r n k z        PAUSE, RESUME, DISMISS_DIALOG, SKIP_BOSS_INTRO, RESTART
// The village square's actions have no token, so a campaign mission with
// them does not pack.

export interface PackedReplay {
  version: typeof REPLAY_VERSION;
  // The INIT the match started from.
  config: GameConfig;
  stream: string;
}

const DIRECTION_CODES: Record<Direction, string> = {
  up: 'u', down: 'd', left: 'l', right: 'r',
};
const CODE_DIRECTIONS: Record<string, Direction> = {
  u: 'up', d: 'down', l: 'left', r: 'right',
};
const PLAYER_OPS = {
  DROP_BOMB: 'b', DETONATE_BOMBS: 'x', USE_ULTIMATE: 'u', PLACE_OBSTACLE: 'o',
} as const;
type PlayerOpType = keyof typeof PLAYER_OPS;
const OP_PLAYER_ACTIONS: Record<string, PlayerOpType> = {
  b: 'DROP_BOMB', x: 'DETONATE_BOMBS', u: 'USE_ULTIMATE', o: 'PLACE_OBSTACLE',
};
const PLAIN_OPS = {
  PAUSE: 'p', RESUME: 'r', DISMISS_DIALOG: 'n', SKIP_BOSS_INTRO: 'k', RESTART: 'z',
} as const;
type PlainOpType = keyof typeof PLAIN_OPS;
const OP_PLAIN_ACTIONS: Record<string, PlainOpType> = {
  p: 'PAUSE', r: 'RESUME', n: 'DISMISS_DIALOG', k: 'SKIP_BOSS_INTRO', z: 'RESTART',
};

function slotDigit(playerId: string): string | null {
  return /^player[1-9]$/.test(playerId) ? playerId.slice(6) : null;
}

/** The token for one action other than a TICK_MS tick, or null without one. */
function actionToken(action: GameAction): string | null {
  switch (action.type) {
    case 'TICK':
      return Number.isFinite(action.deltaMs) ? `T${action.deltaMs};` : null;
    case 'MOVE': {
      const slot = slotDigit(action.playerId);
      if (!slot) return null;
      const fallback = action.fallbackDirection
        ? DIRECTION_CODES[action.fallbackDirection].toUpperCase()
        : '';
      return `m${slot}${DIRECTION_CODES[action.direction]}${fallback}`;
    }
    case 'DROP_BOMB':
    case 'DETONATE_BOMBS':
    case 'USE_ULTIMATE':
    case 'PLACE_OBSTACLE': {
      const slot = slotDigit(action.playerId);
      return slot ? `${PLAYER_OPS[action.type]}${slot}` : null;
    }
    case 'PAUSE':
    case 'RESUME':
    case 'DISMISS_DIALOG':
    case 'SKIP_BOSS_INTRO':
    case 'RESTART':
      return PLAIN_OPS[action.type];
    default:
      return null;
  }
}

// The writer and the reader are cursors their functions move on.
/* eslint-disable no-param-reassign */
/** Builds a packed stream one action at a time (the engine loop's recorder). */
export type ReplayStreamWriter = {
  text: string;
  // TICK_MS ticks waiting to be written as one run.
  runTicks: number;
  // TICK actions written so far, the run included.
  ticks: number;
};

export function createReplayStreamWriter(): ReplayStreamWriter {
  return { text: '', runTicks: 0, ticks: 0 };
}

function runText(ticks: number): string {
  if (ticks === 0) return '';
  return ticks === 1 ? 't' : `t${ticks}`;
}

/** Appends one action. False (and nothing written) when it has no token. */
export function writeReplayAction(writer: ReplayStreamWriter, action: GameAction): boolean {
  if (action.type === 'TICK' && action.deltaMs === TICK_MS) {
    writer.runTicks += 1;
    writer.ticks += 1;
    return true;
  }
  const token = actionToken(action);
  if (token === null) return false;
  writer.text += runText(writer.runTicks) + token;
  writer.runTicks = 0;
  if (action.type === 'TICK') writer.ticks += 1;
  return true;
}

/** The stream written so far, its last run of ticks included. */
export function replayStreamText(writer: ReplayStreamWriter): string {
  return writer.text + runText(writer.runTicks);
}

function invalidStream(index: number): Error {
  return new Error(`Invalid replay: unreadable action at ${index}.`);
}

/** Reads a packed stream back one action at a time. */
export type ReplayStreamReader = {
  stream: string;
  index: number;
  // Ticks of the current run still to hand out.
  runLeft: number;
};

export function createReplayStreamReader(stream: string): ReplayStreamReader {
  return { stream, index: 0, runLeft: 0 };
}

function readDigits(reader: ReplayStreamReader): string {
  const start = reader.index;
  while (reader.index < reader.stream.length && /[0-9]/.test(reader.stream[reader.index])) {
    reader.index += 1;
  }
  return reader.stream.slice(start, reader.index);
}

function readSlot(reader: ReplayStreamReader): string {
  const digit = reader.stream[reader.index];
  if (!digit || !/[1-9]/.test(digit)) throw invalidStream(reader.index);
  reader.index += 1;
  return `player${digit}`;
}

/** The next action, or null at the end. Throws on a stream it cannot read. */
export function readReplayAction(reader: ReplayStreamReader): GameAction | null {
  if (reader.runLeft > 0) {
    reader.runLeft -= 1;
    return { type: 'TICK', deltaMs: TICK_MS };
  }
  const { stream } = reader;
  if (reader.index >= stream.length) return null;
  const at = reader.index;
  const op = stream[at];
  reader.index += 1;
  if (op === 't') {
    const digits = readDigits(reader);
    const count = digits ? Number(digits) : 1;
    if (!Number.isSafeInteger(count) || count < 1) throw invalidStream(at);
    reader.runLeft = count - 1;
    return { type: 'TICK', deltaMs: TICK_MS };
  }
  if (op === 'T') {
    const end = stream.indexOf(';', reader.index);
    const deltaMs = end < 0 ? NaN : Number(stream.slice(reader.index, end));
    if (end <= reader.index || !Number.isFinite(deltaMs)) throw invalidStream(at);
    reader.index = end + 1;
    return { type: 'TICK', deltaMs };
  }
  if (op === 'm') {
    const playerId = readSlot(reader);
    const direction = CODE_DIRECTIONS[stream[reader.index]];
    if (!direction) throw invalidStream(at);
    reader.index += 1;
    const fallback = stream[reader.index] ?? '';
    if (!/^[UDLR]$/.test(fallback)) return { type: 'MOVE', playerId, direction };
    reader.index += 1;
    return {
      type: 'MOVE', playerId, direction, fallbackDirection: CODE_DIRECTIONS[fallback.toLowerCase()],
    };
  }
  const playerAction = OP_PLAYER_ACTIONS[op];
  if (playerAction) return { type: playerAction, playerId: readSlot(reader) };
  const plainAction = OP_PLAIN_ACTIONS[op];
  if (plainAction) return { type: plainAction };
  throw invalidStream(at);
}

/* eslint-enable no-param-reassign */

/** Every action of a packed stream. Throws on a stream it cannot read. */
export function decodeReplayStream(stream: string): GameAction[] {
  const reader = createReplayStreamReader(stream);
  const actions: GameAction[] = [];
  for (let action = readReplayAction(reader); action; action = readReplayAction(reader)) {
    actions.push(action);
  }
  return actions;
}

/** How many ticks a packed stream holds, without building its actions. */
export function countReplayTicks(stream: string): number {
  let ticks = 0;
  for (let index = 0; index < stream.length; index += 1) {
    if (stream[index] === 'T') ticks += 1;
    if (stream[index] === 't') {
      let end = index + 1;
      while (end < stream.length && stream[end] >= '0' && stream[end] <= '9') end += 1;
      ticks += end > index + 1 ? Number(stream.slice(index + 1, end)) : 1;
      index = end - 1;
    }
  }
  return ticks;
}

/**
 * Packs a recording that starts with its INIT. Null when it does not, or
 * when an action has no token (see above).
 */
export function packReplay(recording: ReplayRecording): PackedReplay | null {
  const [first, ...rest] = recording.frames;
  if (recording.initialState !== null || first?.action.type !== 'INIT') return null;
  const writer = createReplayStreamWriter();
  if (!rest.every((frame) => writeReplayAction(writer, frame.action))) return null;
  return { version: REPLAY_VERSION, config: first.action.config, stream: replayStreamText(writer) };
}

/** A packed recording as frames: its INIT, then each action, ticks counted. */
export function unpackReplay(packed: PackedReplay): ReplayRecording {
  let ticks = 0;
  const frames: ReplayFrame[] = [{ tick: 0, action: { type: 'INIT', config: packed.config } }];
  decodeReplayStream(packed.stream).forEach((action) => {
    frames.push({ tick: ticks, action });
    if (action.type === 'TICK') ticks += 1;
  });
  return recordReplay(null, frames);
}

/** Checks a packed recording read from storage or a file. */
export function isPackedReplay(value: unknown): value is PackedReplay {
  if (!isRecord(value) || value.version !== REPLAY_VERSION || typeof value.stream !== 'string') {
    return false;
  }
  if (!isGameAction({ type: 'INIT', config: value.config })) return false;
  try {
    // Read every token; a run of ticks is one token, so skip its rest.
    const reader = createReplayStreamReader(value.stream);
    while (readReplayAction(reader)) reader.runLeft = 0;
    return true;
  } catch {
    return false;
  }
}
