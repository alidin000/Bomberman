import { CharacterId, StageId } from '../content/types';
import type { RaidReward } from '../content/raidRewards';
import { DifficultyId, isDifficultyId } from '../engine/difficulty';
import { Direction, GameConfig, GameEngineState } from '../engine/types';
import { REPLAY_VERSION } from './replay';
import { MapCellChange, StateChange } from './stateDiff';

// 4: arena rooms name their map (`arenaMapId`), so a room can play a city.
// 5: one bump for the December 2026 changes, which ship together:
// - boss raid rooms (`roomMode: 'raid'`), which an older client cannot show;
// - `ping`/`pong`, so a seated browser can measure its round trip.
// 6: one bump for the second December 2026 batch, which ships together:
// - a raid room has a difficulty (`difficulty` on create and lobby), and its
//   result (`raid-result`) carries each winner's reward;
// - snapshots send changed map cells and deeper edits (`cells`, `changes`,
//   network/stateDiff.ts) on top of `patch`, and the browser can ask for a
//   whole state again (`resync`) when one does not fit.
export const PROTOCOL_VERSION = 6;
export const SIMULATION_VERSION = REPLAY_VERSION;
export const MAX_CLIENT_MESSAGE_BYTES = 1024;
export const ONLINE_ROOM_CAPACITY = 4;
export const ONLINE_ROUND_OPTIONS = [1, 3, 5] as const;
/**
 * Co-op plays a village's mission, arena is versus, and a raid starts a
 * village's mission in its boss arena (engine/bossRaid.ts).
 */
export type OnlineRoomMode = 'coop' | 'arena' | 'raid';
export type OnlineRounds = typeof ONLINE_ROUND_OPTIONS[number];

export type OnlineAction = 'bomb' | 'detonate' | 'ultimate' | 'cover';

/** The cities an online arena room can play (the playtest's control is not one). */
export const ONLINE_CITY_MAPS = ['rome', 'barcelona', 'budapest'] as const;
/** An arena room's map: a village stage or a city (content/arenaMaps.ts). */
export type OnlineArenaMapId = StageId | typeof ONLINE_CITY_MAPS[number];

/** Why a room closed, beyond the coarse reason every client understands. */
export type RoomClosedDetail =
  | 'host-left' | 'player-left' | 'lobby-expired' | 'empty' | 'seat-timeout'
  | 'idle' | 'finished' | 'max-age' | 'restart';

/**
 * Why a resume failed. It rides on code 'seat-expired', which every client
 * already treats as final, so older clients still release the seat.
 */
export type ResumeFailureReason =
  | 'seat-not-found' | 'room-closed' | 'server-restarted' | 'replaced';

export type OnlinePlayer = {
  seat: number;
  name: string;
  characterId: CharacterId;
  ready: boolean;
  connected: boolean;
};

export type ClientMessage =
  | {
    type: 'create'; protocol: typeof PROTOCOL_VERSION; simulation: typeof SIMULATION_VERSION;
    name: string; characterId: CharacterId; roomMode: OnlineRoomMode;
    /** The village whose mission (co-op), map (arena) or boss (raid) the room plays. */
    stageId: StageId;
    /** Rounds in an arena match; co-op and raid rooms play one. */
    totalRounds: OnlineRounds;
    /** An arena room's map; absent, the stage's own village map. Co-op and raid rooms send none. */
    arenaMapId?: OnlineArenaMapId;
    /** A raid room's difficulty; absent, Normal. Co-op and arena rooms send none. */
    difficulty?: DifficultyId;
  }
  | {
    type: 'join'; protocol: typeof PROTOCOL_VERSION; simulation: typeof SIMULATION_VERSION;
    roomId: string; name: string; characterId: CharacterId;
  }
  | {
    type: 'resume-session'; protocol: typeof PROTOCOL_VERSION;
    simulation: typeof SIMULATION_VERSION; roomId: string; token: string;
  }
  | { type: 'selection'; characterId: CharacterId }
  | { type: 'ready'; ready: boolean }
  | { type: 'start-match' }
  | {
    type: 'input'; seq: number; direction?: Direction | null;
    fallbackDirection?: Direction | null; action?: OnlineAction;
  }
  | { type: 'rematch'; ready: boolean }
  | { type: 'leave' }
  /** Answered at once with a `pong` carrying the same id; never counts as play. */
  | { type: 'ping'; id: number }
  /** The last snapshot did not fit this tab's state: send a whole one. */
  | { type: 'resync' };

/**
 * How a raid ended, sent to every seat when its match ends (and again to a
 * seat that comes back to the result). Only a won raid carries a reward:
 * the client pays it from this message, never from its own copy of the
 * state. `key` names the match, so a save never pays it twice.
 */
export type RaidResultMessage = {
  type: 'raid-result'; key: string; stageId: StageId; difficulty: DifficultyId;
  won: boolean; reward?: RaidReward;
};

export type ServerMessage =
  | { type: 'welcome'; roomId: string; seat: number; playerId: string; token: string }
  | {
    type: 'lobby'; roomId: string; stageId: StageId;
    /** The map the room plays: the stage's village, or an arena room's city. */
    arenaMapId: OnlineArenaMapId;
    roomMode: OnlineRoomMode; capacity: typeof ONLINE_ROOM_CAPACITY;
    totalRounds: OnlineRounds; players: OnlinePlayer[];
    /** A raid room's difficulty; co-op and arena rooms have none. */
    difficulty?: DifficultyId;
  }
  | { type: 'start'; roomId: string; playerId: string; config: GameConfig }
  | {
    type: 'snapshot'; tick: number; ack: number;
    state?: GameEngineState; patch?: Partial<GameEngineState>;
    /** The tick of the state `patch`, `changes` and `cells` apply to. */
    base?: number;
    changes?: StateChange[];
    cells?: MapCellChange[];
  }
  | { type: 'peer'; seat: number; connected: boolean; graceMsLeft?: number }
  | RaidResultMessage
  | { type: 'pong'; id: number }
  | { type: 'room-closed'; reason: 'left' | 'timeout' | 'server'; detail?: RoomClosedDetail }
  | {
    type: 'error';
    code: 'bad-message' | 'room-full' | 'room-not-found' | 'seat-expired'
      | 'upgrade-required' | 'match-started' | 'rate-limited' | 'not-host'
      | 'not-ready' | 'not-enough-players' | 'server-busy' | 'too-many-rooms'
      | 'too-many-connections';
    reason?: ResumeFailureReason;
    detail?: RoomClosedDetail;
  };

const CHARACTER_IDS: CharacterId[] = [
  'deidara', 'naruto', 'sasuke', 'gaara', 'minato', 'itachi',
];
const DIRECTIONS: Direction[] = ['up', 'down', 'left', 'right'];
const ONLINE_ACTIONS: OnlineAction[] = ['bomb', 'detonate', 'ultimate', 'cover'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCharacterId(value: unknown): value is CharacterId {
  return typeof value === 'string' && CHARACTER_IDS.includes(value as CharacterId);
}

function isDirection(value: unknown): value is Direction {
  return typeof value === 'string' && DIRECTIONS.includes(value as Direction);
}

function isName(value: unknown): value is string {
  const hasControlCharacter = typeof value === 'string'
    && Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return code <= 31 || code === 127;
    });
  return typeof value === 'string'
    && value.trim().length >= 1
    && value.trim().length <= 16
    && !hasControlCharacter;
}

function isRoomId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-HJ-NP-Z2-9]{6}$/.test(value);
}

function isStageId(value: unknown): value is StageId {
  return typeof value === 'string' && [
    'hiddenLeaf', 'hiddenSand', 'hiddenMist', 'hiddenCloud', 'hiddenStone',
    'akatsukiHideout', 'greatShinobiWar',
  ].includes(value);
}

export function isOnlineArenaMapId(value: unknown): value is OnlineArenaMapId {
  return isStageId(value) || (ONLINE_CITY_MAPS as readonly unknown[]).includes(value);
}

function isOnlineRoomMode(value: unknown): value is OnlineRoomMode {
  return value === 'coop' || value === 'arena' || value === 'raid';
}

function isOnlineRounds(value: unknown): value is OnlineRounds {
  return typeof value === 'number'
    && ONLINE_ROUND_OPTIONS.includes(value as OnlineRounds);
}

function hasVersions(value: Record<string, unknown>): boolean {
  return value.protocol === PROTOCOL_VERSION && value.simulation === SIMULATION_VERSION;
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function isWholeAmount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isRaidReward(value: unknown): value is RaidReward {
  return isRecord(value) && hasOnlyKeys(value, ['embers', 'firstClearEmbers'])
    && isWholeAmount(value.embers) && isWholeAmount(value.firstClearEmbers);
}

export function parseClientMessage(raw: string): ClientMessage | null {
  if (new TextEncoder().encode(raw).byteLength > MAX_CLIENT_MESSAGE_BYTES) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.type !== 'string') return null;

  switch (value.type) {
    case 'create':
      return hasOnlyKeys(
        value,
        [
          'type', 'protocol', 'simulation', 'name', 'characterId',
          'roomMode', 'stageId', 'totalRounds', 'arenaMapId', 'difficulty',
        ]
      ) && hasVersions(value) && isName(value.name) && isCharacterId(value.characterId)
        && isOnlineRoomMode(value.roomMode) && isStageId(value.stageId)
        && isOnlineRounds(value.totalRounds)
        // Only an arena room names a map; co-op and raid play the village's mission.
        && (value.arenaMapId === undefined
          || (value.roomMode === 'arena' && isOnlineArenaMapId(value.arenaMapId)))
        // Only a raid room picks a difficulty.
        && (value.difficulty === undefined
          || (value.roomMode === 'raid' && isDifficultyId(value.difficulty)))
        ? value as ClientMessage : null;
    case 'join':
      return hasOnlyKeys(
        value,
        ['type', 'protocol', 'simulation', 'roomId', 'name', 'characterId']
      ) && hasVersions(value) && isRoomId(value.roomId)
        && isName(value.name) && isCharacterId(value.characterId)
        ? value as ClientMessage : null;
    case 'resume-session':
      return hasOnlyKeys(
        value,
        ['type', 'protocol', 'simulation', 'roomId', 'token']
      ) && hasVersions(value) && isRoomId(value.roomId)
        && typeof value.token === 'string' && /^[a-f0-9]{32}$/.test(value.token)
        ? value as ClientMessage : null;
    case 'selection':
      return hasOnlyKeys(value, ['type', 'characterId']) && isCharacterId(value.characterId)
        ? value as ClientMessage : null;
    case 'ready':
    case 'rematch':
      return hasOnlyKeys(value, ['type', 'ready']) && typeof value.ready === 'boolean'
        ? value as ClientMessage : null;
    case 'input': {
      const validDirection = value.direction === undefined
        || value.direction === null || isDirection(value.direction);
      const validFallback = value.fallbackDirection === undefined
        || value.fallbackDirection === null || isDirection(value.fallbackDirection);
      const validAction = value.action === undefined
        || (typeof value.action === 'string'
          && ONLINE_ACTIONS.includes(value.action as OnlineAction));
      return Number.isSafeInteger(value.seq) && (value.seq as number) >= 0
        && hasOnlyKeys(value, ['type', 'seq', 'direction', 'fallbackDirection', 'action'])
        && validDirection && validFallback && validAction
        && (value.direction !== undefined || value.action !== undefined)
        ? value as ClientMessage : null;
    }
    case 'leave':
    case 'start-match':
      return hasOnlyKeys(value, ['type']) ? value as ClientMessage : null;
    case 'ping':
      return hasOnlyKeys(value, ['type', 'id'])
        && Number.isSafeInteger(value.id) && (value.id as number) >= 0
        ? value as ClientMessage : null;
    case 'resync':
      return hasOnlyKeys(value, ['type']) ? value as ClientMessage : null;
    default:
      return null;
  }
}

export function parseServerMessage(raw: string): ServerMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.type !== 'string') return null;
  switch (value.type) {
    case 'welcome':
      return isRoomId(value.roomId) && Number.isInteger(value.seat)
        && typeof value.playerId === 'string' && typeof value.token === 'string'
        ? value as ServerMessage : null;
    case 'lobby':
      return isRoomId(value.roomId) && isOnlineRoomMode(value.roomMode)
        && value.capacity === ONLINE_ROOM_CAPACITY && isStageId(value.stageId)
        && isOnlineArenaMapId(value.arenaMapId)
        && isOnlineRounds(value.totalRounds) && Array.isArray(value.players)
        && (value.difficulty === undefined || isDifficultyId(value.difficulty))
        ? value as ServerMessage : null;
    case 'start':
      return isRoomId(value.roomId) && isRecord(value.config)
        && typeof value.playerId === 'string' ? value as ServerMessage : null;
    case 'snapshot':
      // The edits' contents are checked where they apply (applyStateDiff).
      return Number.isFinite(value.tick) && Number.isFinite(value.ack)
        && (isRecord(value.state) || isRecord(value.patch))
        && (value.base === undefined || Number.isFinite(value.base))
        && (value.changes === undefined || Array.isArray(value.changes))
        && (value.cells === undefined || Array.isArray(value.cells))
        ? value as ServerMessage : null;
    case 'peer':
      return Number.isInteger(value.seat) && typeof value.connected === 'boolean'
        ? value as ServerMessage : null;
    case 'pong':
      return Number.isSafeInteger(value.id) ? value as ServerMessage : null;
    case 'raid-result':
      return typeof value.key === 'string' && value.key.length > 0 && value.key.length <= 64
        && isStageId(value.stageId) && isDifficultyId(value.difficulty)
        && typeof value.won === 'boolean'
        // A lost raid pays nothing.
        && (value.reward === undefined || (value.won && isRaidReward(value.reward)))
        ? value as ServerMessage : null;
    case 'room-closed':
      return value.reason === 'left' || value.reason === 'timeout' || value.reason === 'server'
        ? value as ServerMessage : null;
    case 'error':
      return typeof value.code === 'string' ? value as ServerMessage : null;
    default:
      return null;
  }
}

export function serializeMessage(message: ClientMessage | ServerMessage): string {
  return JSON.stringify(message);
}
