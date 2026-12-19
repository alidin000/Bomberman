/* eslint-disable no-console -- a command-line report */
/* eslint-disable no-param-reassign -- rooms and seats are mutable harness actors. */
// The room server's work per simulation step, by room kind: how much a boss
// raid costs next to a versus room, since the free server holds about three
// smooth four-player rooms. Run from the repository root:
//
//   npx esbuild tools/tickCost.ts --bundle --platform=node --target=node22 \
//     --format=esm --loader:.txt=text --external:ws --outfile=tools/.build/tickCost.mjs \
//     && node tools/.build/tickCost.mjs
//
// Each room seats four seeded bots that turn, stop and drop bombs about as
// often as players do. A step is what server/onlineServer.ts tickRoom does:
// apply the queued input, reduce one TICK and the held keys' repeat steps,
// then build and serialise every seat's snapshot patch, and deflate it when
// it passes the socket's 4 KB compression threshold. Only live play is
// timed: a countdown, a boss entrance or a result costs next to nothing, so
// each match starts past them. Kinds are run in turns of a few hundred steps
// so a busy machine slows them all alike.
import { deflateRawSync } from 'node:zlib';
import { snapshotForDelivery } from '../server/onlineServer';
import { serializeMessage } from '../src/network/protocol';
import { gameReducer } from '../src/engine/reducer';
import { TICK_MS } from '../src/engine/constants';
import { loadCampaignMapRows, parseMapRows } from '../src/engine/mapLoader';
import { nextRandom, normalizeSeed } from '../src/engine/random';
import {
  Direction, GameConfig, GameEngineState, PlayerState,
} from '../src/engine/types';
import { GameAction } from '../src/engine/actions';
import { arenaMapRows } from '../src/content/arenaMaps';
import { getStageDefinition } from '../src/content/stages';
import { CharacterId, StageId } from '../src/content/types';

const SEATS = 4;
const CHARACTERS: CharacterId[] = ['naruto', 'sasuke', 'deidara', 'gaara'];
const DIRECTIONS: Direction[] = ['up', 'down', 'left', 'right'];
const MOVE_REPEAT_MS = 28;
const FAST_MOVE_REPEAT_MS = 18;
const DEFLATE_THRESHOLD = 4 * 1024;
const TURN_STEPS = 250;
const TURNS = 24;
const WARMUP_TURNS = 2;

type Kind = { label: string; config: (seed: number) => GameConfig };

const seats = (seed: number) => ({
  numPlayers: SEATS,
  selectedCharacters: CHARACTERS,
  playerNames: CHARACTERS.map((id, index) => `${id}${index}`),
  seed,
});

// As server/onlineServer.ts createConfig builds each room's match.
function missionConfig(stageId: StageId, raid: boolean) {
  return (seed: number): GameConfig => {
    const stage = getStageDefinition(stageId);
    return {
      ...seats(seed),
      mode: 'solo',
      totalRounds: 1,
      selectedMap: stage.mapId,
      stageId,
      map: parseMapRows(loadCampaignMapRows(stage.mapId)),
      ...(raid ? { bossRaid: true } : {}),
    };
  };
}

function versusConfig(mapId: 'hiddenLeaf' | 'greatShinobiWar' | 'rome') {
  return (seed: number): GameConfig => ({
    ...seats(seed),
    mode: 'onlinePreview',
    totalRounds: 3,
    selectedMap: mapId,
    ...(mapId === 'rome' ? {} : { stageId: mapId }),
    map: parseMapRows(arenaMapRows(mapId)),
  });
}

const KINDS: Kind[] = [
  { label: 'versus, Hidden Leaf arena', config: versusConfig('hiddenLeaf') },
  { label: 'versus, Great War arena', config: versusConfig('greatShinobiWar') },
  { label: 'versus, Rome', config: versusConfig('rome') },
  { label: 'co-op, Hidden Leaf mission', config: missionConfig('hiddenLeaf', false) },
  { label: 'raid, Kurama (Leaf)', config: missionConfig('hiddenLeaf', true) },
  { label: 'raid, Kurama (Great War)', config: missionConfig('greatShinobiWar', true) },
];

/** The engine's own seeded draws: the bots' choices repeat from run to run. */
function random(seed: number): () => number {
  let next = normalizeSeed(seed);
  return () => {
    const draw = nextRandom(next);
    next = draw.seed;
    return draw.value;
  };
}

type Seat = {
  playerId: string;
  direction: Direction | null;
  accumulatorMs: number;
  seq: number;
  delivery: { needsFullSnapshot: boolean };
};

type Room = {
  kind: Kind;
  rng: () => number;
  matches: number;
  state: GameEngineState;
  seats: Seat[];
};

function live(state: GameEngineState): GameEngineState {
  return { ...state, roundStartTicksRemaining: 0, bossIntroMsRemaining: 0 };
}

function startMatch(room: Room): void {
  room.matches += 1;
  room.state = live(gameReducer(null, {
    type: 'INIT', config: room.kind.config(1000 + room.matches),
  })!);
  room.seats.forEach((seat) => {
    seat.direction = null;
    seat.accumulatorMs = 0;
    seat.delivery.needsFullSnapshot = true;
  });
}

function createRoom(kind: Kind, index: number): Room {
  const room: Room = {
    kind,
    rng: random(17 + index),
    matches: 0,
    state: null as unknown as GameEngineState,
    seats: Array.from({ length: SEATS }, (_, seat) => ({
      playerId: `player${seat + 1}`,
      direction: null,
      accumulatorMs: 0,
      seq: 0,
      delivery: { needsFullSnapshot: true },
    })),
  };
  startMatch(room);
  return room;
}

function repeatMs(player: PlayerState | undefined): number {
  return player?.characterId === 'minato' || player?.powerUps.includes('RollerSkate')
    ? FAST_MOVE_REPEAT_MS
    : MOVE_REPEAT_MS;
}

/** One server step; returns the bytes it put on the wire. */
function step(room: Room): number {
  const reduce = (action: GameAction) => {
    room.state = gameReducer(room.state, action)!;
  };
  const before = room.state;
  room.seats.forEach((seat) => {
    const roll = room.rng();
    if (roll < 0.08) {
      const next = room.rng() < 0.2 ? null : DIRECTIONS[Math.floor(room.rng() * 4)];
      seat.seq += 1;
      if (next && next !== seat.direction) {
        reduce({ type: 'MOVE', playerId: seat.playerId, direction: next });
        seat.accumulatorMs = 0;
      }
      seat.direction = next;
    } else if (roll < 0.1) {
      seat.seq += 1;
      reduce({ type: 'DROP_BOMB', playerId: seat.playerId });
    } else if (roll < 0.104) {
      seat.seq += 1;
      reduce({ type: 'USE_ULTIMATE', playerId: seat.playerId });
    }
  });
  if (room.state.phase === 'playing' && !room.state.paused) {
    reduce({ type: 'TICK', deltaMs: TICK_MS });
    room.seats.forEach((seat, index) => {
      const player = room.state.players[index];
      if (!seat.direction || !player?.alive) return;
      const repeat = repeatMs(player);
      seat.accumulatorMs += TICK_MS;
      const steps = Math.min(3, Math.floor(seat.accumulatorMs / repeat));
      for (let move = 0; move < steps; move += 1) {
        reduce({ type: 'MOVE', playerId: seat.playerId, direction: seat.direction });
      }
      seat.accumulatorMs -= steps * repeat;
    });
  }
  let bytes = 0;
  room.seats.forEach((seat) => {
    const message = snapshotForDelivery(
      seat.delivery,
      before,
      room.state,
      seat.seq,
      0,
      Number.POSITIVE_INFINITY
    );
    if (!message) return;
    const wire = serializeMessage(message);
    bytes += wire.length > DEFLATE_THRESHOLD
      ? deflateRawSync(wire, { level: 3 }).length
      : wire.length;
  });
  return bytes;
}

/** Ends a round or a match as the room would, but at once. */
function settle(room: Room): void {
  if (room.state.phase === 'round_end') {
    room.state = live(gameReducer(room.state, { type: 'DISMISS_DIALOG' })!);
  } else if (room.state.phase === 'game_over') {
    startMatch(room);
  }
}

type Sample = { micros: number[]; bytes: number };

function percentile(sorted: number[], share: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
}

function main(): void {
  // TICK_COST_ONLY=raid times only the kinds whose label holds it (to profile).
  const only = process.env.TICK_COST_ONLY;
  if (only) KINDS.splice(0, KINDS.length, ...KINDS.filter((kind) => kind.label.includes(only)));
  const rooms = KINDS.map(createRoom);
  const samples: Sample[] = KINDS.map(() => ({ micros: [], bytes: 0 }));
  for (let turn = 0; turn < TURNS; turn += 1) {
    rooms.forEach((room, index) => {
      for (let count = 0; count < TURN_STEPS; count += 1) {
        const startedAt = process.hrtime.bigint();
        const bytes = step(room);
        const micros = Number(process.hrtime.bigint() - startedAt) / 1000;
        if (turn >= WARMUP_TURNS) {
          samples[index].micros.push(micros);
          samples[index].bytes += bytes;
        }
        settle(room);
      }
    });
  }
  const versusMean = samples[0].micros.reduce((sum, value) => sum + value, 0)
    / samples[0].micros.length;
  console.log(`Live steps per kind: ${samples[0].micros.length}, four seats each.\n`);
  console.log(`| Room | Mean µs | p50 | p95 | p99 | vs ${KINDS[0].label} | Bytes/step `
    + '| KB/s per seat | Matches |');
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  samples.forEach((sample, index) => {
    const sorted = [...sample.micros].sort((a, b) => a - b);
    const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
    console.log(`| ${KINDS[index].label} | ${mean.toFixed(0)} | ${percentile(sorted, 0.5).toFixed(0)} `
      + `| ${percentile(sorted, 0.95).toFixed(0)} | ${percentile(sorted, 0.99).toFixed(0)} `
      + `| ${(mean / versusMean).toFixed(2)}x | ${(sample.bytes / sorted.length).toFixed(0)} `
      // One step every TICK_MS, shared by the seats.
      + `| ${(((sample.bytes / sorted.length / SEATS) * (1000 / TICK_MS)) / 1024).toFixed(1)} `
      + `| ${rooms[index].matches} |`);
  });
}

main();
