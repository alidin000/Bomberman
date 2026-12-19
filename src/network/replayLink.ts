import { PLAYER_SPAWNS, TICK_MS } from '../engine/constants';
import { ARENA_MODIFIER_IDS } from '../engine/arenaModifiers';
import { isDifficultyId } from '../engine/difficulty';
import type { ArenaModifierId, GameConfig, PlayerSlotController } from '../engine/types';
import { SLOT_CONTROLLERS } from '../ai/controllers';
import { CHARACTER_DEFINITIONS } from '../content/characters';
import { STAGE_DEFINITIONS } from '../content/stages';
import type { CharacterId, StageId } from '../content/types';
import { GameMap, genericPowerUpOptions } from '../model/gameItem';
import { STORY_UPGRADES, StoryUpgradeId } from '../story/progress';
import { MAX_RECORDED_STREAM_CHARS } from '../hooks/matchRecorder';
import {
  PackedReplay,
  REPLAY_VERSION,
  createReplayStreamReader,
  readReplayAction,
} from './replay';

// A Local Arena replay shared as a link. The packed replay (its INIT config
// and action stream, see replay.ts) is deflated and written in base64url
// into the URL's fragment, after the "#": browsers never send the fragment
// to a server, so the match never shows up in a request or a server log.
// Opening the link reads it back as untrusted input: its version, its size
// and every field are checked, the config is rebuilt from known values
// only, and nothing in it is ever run as code or used to reach the network.
//
//   https://<host>/watch#v12.z.<base64url of the deflated JSON>
//
// "z" is deflate-raw (the browser's own CompressionStream, no library);
// "j" is the same JSON uncompressed, written only by a browser without
// CompressionStream.

export const REPLAY_LINK_PATH = '/watch';

/**
 * The longest fragment a link may carry, in characters: about eight minutes
 * of a busy three-player match. Every browser's address bar and most chat
 * apps take a link this long; a longer match is not offered as a link.
 */
export const MAX_REPLAY_LINK_CHARS = 32_000;

// The most a fragment may inflate to. Real play deflates about fourfold; a
// crafted fragment of MAX_REPLAY_LINK_CHARS could inflate a thousandfold,
// so reading stops here instead of filling memory.
const MAX_INFLATED_BYTES = MAX_RECORDED_STREAM_CHARS + 200_000;
// Two hours of play: well past any match a link can hold, small enough
// that a crafted run of ticks cannot keep the viewer busy for days.
const MAX_LINK_TICKS = (2 * 60 * 60 * 1000) / TICK_MS;
// The live loop only ever ticks TICK_MS; a recording may also hold other
// lengths, but never a negative or a huge one.
const MAX_TICK_MS = 1000;
// The largest arena (a city or a village) is 35 cells a side.
const MAX_MAP_SIDE = 64;
const MAX_ROUNDS = 9;

export const BROKEN_REPLAY_LINK_MESSAGE = 'This replay link is broken or from another version';
export const REPLAY_TOO_LONG_MESSAGE = 'This match is too long to share as a link.';

export type ReplayLinkProblem = 'broken' | 'version';

export class ReplayLinkError extends Error {
  readonly problem: ReplayLinkProblem;

  constructor(problem: ReplayLinkProblem) {
    super(problem === 'version'
      ? 'Replay link: recorded by another version.'
      : 'Replay link: unreadable.');
    this.problem = problem;
  }
}

const broken = () => new ReplayLinkError('broken');

const FRAGMENT = /^v(\d{1,6})\.([zj])\.([A-Za-z0-9_-]+)$/;

// --- base64url ---------------------------------------------------------

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  // In slices: one String.fromCharCode call per byte array would overflow
  // the call stack on a long match.
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  if (text.length % 4 === 1) throw broken();
  const padding = '='.repeat((4 - (text.length % 4)) % 4);
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + padding;
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw broken();
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

// --- deflate -----------------------------------------------------------

type ByteTransform = { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> };
type ByteTransformClass = new (format: 'deflate-raw') => ByteTransform;

// Every current browser has these; TypeScript 4.9's DOM types predate them.
function deflateStreams(): { Deflate: ByteTransformClass; Inflate: ByteTransformClass } | null {
  const scope = globalThis as unknown as {
    CompressionStream?: ByteTransformClass;
    DecompressionStream?: ByteTransformClass;
  };
  const { CompressionStream: Deflate, DecompressionStream: Inflate } = scope;
  return typeof Deflate === 'function' && typeof Inflate === 'function' ? { Deflate, Inflate } : null;
}

/**
 * Runs bytes through a (de)compression stream, keeping at most `limit`
 * bytes of output: null past that. Rejects when the stream does (a fragment
 * that is not deflate data).
 */
async function transformBytes(
  bytes: Uint8Array,
  transform: ByteTransform,
  limit: number
): Promise<Uint8Array | null> {
  const writer = transform.writable.getWriter();
  // Not awaited: the output must be read while the input is written. Their
  // errors also come out of the reader below.
  writer.write(bytes).catch(() => undefined);
  writer.close().catch(() => undefined);
  const reader = transform.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- chunks arrive in order
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  chunks.forEach((chunk) => {
    out.set(chunk, offset);
    offset += chunk.length;
  });
  return out;
}

// --- the shared config -------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isWhole = (value: unknown, min: number, max: number): value is number => (
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
);

const MAP_CELLS = new Set<string>(['Empty', 'Box', 'Wall', ...genericPowerUpOptions]);
const CHARACTER_IDS = new Set<string>(CHARACTER_DEFINITIONS.map((character) => character.id));
const STAGE_IDS = new Set<string>(STAGE_DEFINITIONS.map((stage) => stage.id));
const UPGRADE_IDS = new Set<string>(STORY_UPGRADES.map((upgrade) => upgrade.id));
const MODIFIER_IDS = new Set<string>(ARENA_MODIFIER_IDS);
const CONTROLLERS = new Set<string>(SLOT_CONTROLLERS);

// Every field a Local Arena match's INIT can carry. Anything else (a
// campaign's loadout, a raid, a daily) means the link is not one of ours.
const SHARED_CONFIG_FIELDS = new Set([
  'mode', 'numPlayers', 'totalRounds', 'selectedMap', 'map', 'stageId',
  'selectedCharacters', 'selectedUpgrade', 'seed', 'difficulty', 'controllers', 'modifiers',
]);

function readMap(value: unknown): GameMap | null {
  if (!Array.isArray(value) || value.length < 3 || value.length > MAX_MAP_SIDE) return null;
  const width = Array.isArray(value[0]) ? value[0].length : 0;
  if (width < 3 || width > MAX_MAP_SIDE) return null;
  const rows: GameMap = [];
  for (let y = 0; y < value.length; y += 1) {
    const row: unknown = value[y];
    if (!Array.isArray(row) || row.length !== width) return null;
    if (!row.every((cell) => typeof cell === 'string' && MAP_CELLS.has(cell))) return null;
    rows.push([...row] as GameMap[number]);
  }
  return rows;
}

function readIdList<T extends string>(
  value: unknown,
  known: Set<string>,
  maxLength: number
): T[] | null {
  if (!Array.isArray(value) || value.length > maxLength) return null;
  return value.every((id) => typeof id === 'string' && known.has(id)) ? [...value] as T[] : null;
}

/**
 * A Local Arena config from a link, rebuilt from checked values only; null
 * when any field is missing, unknown or out of range.
 */
export function readSharedConfig(value: unknown): GameConfig | null {
  if (!isRecord(value)) return null;
  if (!Object.keys(value).every((key) => SHARED_CONFIG_FIELDS.has(key))) return null;
  const { numPlayers, totalRounds, selectedMap } = value;
  if (value.mode !== 'local') return null;
  if (!isWhole(numPlayers, 1, PLAYER_SPAWNS.length) || !isWhole(totalRounds, 1, MAX_ROUNDS)) {
    return null;
  }
  if (typeof selectedMap !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(selectedMap)) return null;
  const map = readMap(value.map);
  if (!map) return null;
  const config: GameConfig = {
    mode: 'local', numPlayers, totalRounds, selectedMap, map,
  };

  if (value.stageId !== undefined) {
    if (typeof value.stageId !== 'string' || !STAGE_IDS.has(value.stageId)) return null;
    config.stageId = value.stageId as StageId;
  }
  if (value.selectedCharacters !== undefined) {
    const characters = readIdList<CharacterId>(value.selectedCharacters, CHARACTER_IDS, numPlayers);
    if (!characters) return null;
    config.selectedCharacters = characters;
  }
  if (value.selectedUpgrade !== undefined) {
    if (typeof value.selectedUpgrade !== 'string' || !UPGRADE_IDS.has(value.selectedUpgrade)) {
      return null;
    }
    config.selectedUpgrade = value.selectedUpgrade as StoryUpgradeId;
  }
  if (value.seed !== undefined) {
    if (!isWhole(value.seed, 0, 0xffffffff)) return null;
    config.seed = value.seed;
  }
  if (value.difficulty !== undefined) {
    if (!isDifficultyId(value.difficulty)) return null;
    config.difficulty = value.difficulty;
  }
  if (value.controllers !== undefined) {
    const controllers = readIdList<PlayerSlotController>(
      value.controllers,
      CONTROLLERS,
      numPlayers
    );
    if (!controllers || controllers.length !== numPlayers) return null;
    config.controllers = controllers;
  }
  if (value.modifiers !== undefined) {
    const modifiers = readIdList<ArenaModifierId>(value.modifiers, MODIFIER_IDS, MODIFIER_IDS.size);
    if (!modifiers || new Set(modifiers).size !== modifiers.length) return null;
    config.modifiers = modifiers;
  }
  return config;
}

// --- the stream ----------------------------------------------------------

/**
 * Whether every token of a stream reads, names one of the match's players,
 * ticks a sane length, and the whole stream holds at most MAX_LINK_TICKS.
 */
function isSharedStream(stream: string, numPlayers: number): boolean {
  if (stream.length > MAX_RECORDED_STREAM_CHARS) return false;
  const reader = createReplayStreamReader(stream);
  let ticks = 0;
  try {
    for (let action = readReplayAction(reader); action; action = readReplayAction(reader)) {
      if (action.type === 'TICK') {
        if (!(action.deltaMs > 0 && action.deltaMs <= MAX_TICK_MS)) return false;
        // A run of ticks is one token: count its rest without reading it.
        ticks += 1 + reader.runLeft;
        reader.runLeft = 0;
        if (ticks > MAX_LINK_TICKS) return false;
      } else if ('playerId' in action) {
        const slot = Number(action.playerId.slice('player'.length));
        if (!(slot >= 1 && slot <= numPlayers)) return false;
      }
    }
  } catch {
    return false;
  }
  return true;
}

const REPLAY_FIELDS = new Set(['version', 'config', 'stream']);

/** A packed replay from a link's JSON. Throws a ReplayLinkError. */
export function readSharedReplay(value: unknown): PackedReplay {
  if (!isRecord(value)) throw broken();
  if (value.version !== REPLAY_VERSION) {
    throw typeof value.version === 'number' ? new ReplayLinkError('version') : broken();
  }
  if (!Object.keys(value).every((key) => REPLAY_FIELDS.has(key))) throw broken();
  const config = readSharedConfig(value.config);
  const { stream } = value;
  if (!config || typeof stream !== 'string' || !isSharedStream(stream, config.numPlayers)) {
    throw broken();
  }
  return { version: REPLAY_VERSION, config, stream };
}

// --- links ---------------------------------------------------------------

/** The fragment (without "#") a replay travels in. */
export async function encodeReplayFragment(replay: PackedReplay): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(replay));
  const streams = deflateStreams();
  if (!streams) return `v${REPLAY_VERSION}.j.${toBase64Url(bytes)}`;
  const deflated = await transformBytes(bytes, new streams.Deflate('deflate-raw'), Infinity);
  return `v${REPLAY_VERSION}.z.${toBase64Url(deflated as Uint8Array)}`;
}

export type ReplayLinkResult =
  | { ok: true; url: string }
  // Too long to share, or a match a link cannot carry (not a Local Arena one).
  | { ok: false; problem: 'too-long' | 'unshareable' };

/** The link that plays this replay, or why there is none. */
export async function createReplayLink(
  replay: PackedReplay,
  origin: string = window.location.origin
): Promise<ReplayLinkResult> {
  // What the opener will check, checked here first on the JSON it will get
  // (a recorded config keeps unset fields as undefined, which JSON drops):
  // a link that would only say "broken" is never handed out.
  const config = readSharedConfig(JSON.parse(JSON.stringify(replay.config)));
  if (!config || !isSharedStream(replay.stream, config.numPlayers)) {
    return { ok: false, problem: 'unshareable' };
  }
  const fragment = await encodeReplayFragment({ ...replay, config });
  if (fragment.length > MAX_REPLAY_LINK_CHARS) return { ok: false, problem: 'too-long' };
  return { ok: true, url: `${origin}${REPLAY_LINK_PATH}#${fragment}` };
}

/**
 * The replay a link's fragment (with or without its "#") carries. Throws a
 * ReplayLinkError: "version" for another version's link, "broken" for
 * anything else that does not read.
 */
export async function readReplayFragment(hash: string): Promise<PackedReplay> {
  const fragment = hash.startsWith('#') ? hash.slice(1) : hash;
  if (fragment.length > MAX_REPLAY_LINK_CHARS) throw broken();
  const parts = FRAGMENT.exec(fragment);
  if (!parts) throw broken();
  const [, version, codec, data] = parts;
  if (Number(version) !== REPLAY_VERSION) throw new ReplayLinkError('version');
  const bytes = fromBase64Url(data);
  let json: Uint8Array | null = bytes;
  if (codec === 'z') {
    const streams = deflateStreams();
    if (!streams) throw broken();
    try {
      json = await transformBytes(bytes, new streams.Inflate('deflate-raw'), MAX_INFLATED_BYTES);
    } catch {
      throw broken();
    }
  }
  if (!json || json.length > MAX_INFLATED_BYTES) throw broken();
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    throw broken();
  }
  return readSharedReplay(parsed);
}
