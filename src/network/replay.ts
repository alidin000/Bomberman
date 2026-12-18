import { gameReducer } from '../engine/reducer';
import { GameAction } from '../engine/actions';
import { GameEngineState } from '../engine/types';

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
// SIMULATION_VERSION follows.
export const REPLAY_VERSION = 12;

export interface ReplayFrame {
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
