/* eslint-disable no-console, no-await-in-loop */
/* eslint-disable no-param-reassign -- bots are mutable harness actors. */
// Load test for the room server: what four-player rooms cost it in CPU and
// in traffic, and whether their snapshots still arrive on time.
//
// The server runs in a docker container (node:22-slim, this checkout mounted
// read-only), so `--cpus 0.1` emulates Render's free instance. Bots join
// through the browser's OnlineSession on the `ws` package, four per room,
// turn and drop bombs about as often as players do, and ask for a rematch
// when a match ends. Each spec starts a fresh container, opens its rooms,
// lets them warm up, then measures for a while:
//
// - CPU: the container's cgroup usage, as a share of one core, and how
//   often the quota stopped it (throttled periods);
// - KB/s per seat: bytes read from each bot's TCP socket, so WebSocket
//   framing and compression count, and TCP/IP and TLS headers do not;
// - gaps between snapshots while a round is in play (20 a second when the
//   server keeps up), and how many ran over 100 ms;
// - the server's snapshot drops and full-state resyncs (from /metrics).
//
// Run it from the repository root (docker needed):
//   npm run net:load -- --cpus 0.1 --seconds 20 versus:3 coop:3 raid:3
// Kinds: versus (Hidden Leaf arena, 35x35), coop (Hidden Leaf mission,
// 50x50) and raid (Hidden Leaf boss raid, 50x50). Without --cpus the
// container may use the whole machine.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import WebSocket from 'ws';
import { startOnlineServer } from '../../server/onlineServer';
import { Direction, GameEngineState } from '../../src/engine/types';
import { OnlineRoomMode } from '../../src/network/protocol';
import { OnlineSession, OnlineSessionOptions } from '../../src/network/onlineSession';
import { CharacterId } from '../../src/content/types';

const METRICS_TOKEN = 'room-load-test-metrics-token';
const IMAGE = 'node:22-slim';
const SERVER_PORT = 8787;
const WARMUP_MS = 6000;
const INPUT_MS = 50;
const LATE_GAP_MS = 100;
const DIRECTIONS: Direction[] = ['up', 'down', 'left', 'right'];
const CHARACTERS: CharacterId[] = ['naruto', 'sasuke', 'gaara', 'deidara'];
const KINDS: Record<string, { mode: OnlineRoomMode; rounds: 1 | 3 }> = {
  versus: { mode: 'arena', rounds: 3 },
  coop: { mode: 'coop', rounds: 1 },
  raid: { mode: 'raid', rounds: 1 },
};

/** Inside the container: the room server with room for every bot. */
async function serve(): Promise<void> {
  await startOnlineServer({
    port: SERVER_PORT,
    host: '0.0.0.0',
    metricsToken: METRICS_TOKEN,
    maxRooms: 1000,
    maxRoomsPerIp: 1000,
    createBurst: 1000,
    createCooldownMs: 0,
    maxSockets: 4000,
    maxSocketsPerIp: 4000,
    connectBurst: 4000,
  });
  console.log('listening');
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

async function until(condition: () => boolean, timeoutMs: number, what: string): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!condition()) {
    if (performance.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await wait(10);
  }
}

function docker(...args: string[]): string {
  return execFileSync('docker', args, { encoding: 'utf8' }).trim();
}

type Container = { name: string; port: number };

async function startContainer(cpus: string | null, index: number): Promise<Container> {
  const name = `room-load-${process.pid}-${index}`;
  const root = process.cwd();
  // The same bundle this process runs, so a saved build measures old code.
  const bundle = path.relative(root, process.argv[1]).split(path.sep).join('/');
  docker(...[
    'run', '-d', '--rm', '--name', name,
    ...(cpus ? ['--cpus', cpus] : []),
    '-p', `127.0.0.1::${SERVER_PORT}`,
    '-v', `${root}:/app:ro`, '-w', '/app',
    IMAGE, 'node', bundle, 'serve',
  ]);
  const port = Number(docker('port', name, String(SERVER_PORT)).split('\n')[0].split(':').pop());
  const deadline = Date.now() + 20_000;
  for (;;) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/healthz`);
      if (response.ok) break;
    } catch {
      // Still booting.
    }
    if (Date.now() > deadline) throw new Error('The server container did not start');
    await wait(100);
  }
  return { name, port };
}

type CpuStat = { usageUs: number; throttled: number; throttledUs: number };

function cpuStat(container: Container): CpuStat {
  const lines = docker('exec', container.name, 'cat', '/sys/fs/cgroup/cpu.stat').split('\n');
  const value = (key: string) => Number(lines.find((line) => line.startsWith(`${key} `))?.split(' ')[1] ?? 0);
  return {
    usageUs: value('usage_usec'),
    throttled: value('nr_throttled'),
    throttledUs: value('throttled_usec'),
  };
}

type Counters = { snapshotDrops: number; resyncs: number };

async function counters(container: Container): Promise<Counters> {
  const response = await fetch(`http://127.0.0.1:${container.port}/metrics`, {
    headers: { authorization: `Bearer ${METRICS_TOKEN}` },
  });
  return response.json() as Promise<Counters>;
}

function memoryStorage(): NonNullable<OnlineSessionOptions['storage']> {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, value); },
    removeItem: (key) => { items.delete(key); },
  };
}

/** The engine's seeded draws are not needed: a plain LCG keeps runs alike. */
function random(seed: number): () => number {
  let next = seed;
  return () => {
    next = (next * 1103515245 + 12345) % 2147483648;
    return next / 2147483648;
  };
}

type Bot = {
  session: OnlineSession;
  socket: WebSocket | null;
  direction: Direction | null;
  rematched: boolean;
  /** Arrival times of snapshots that showed a round in play, after the last. */
  gaps: number[];
  lastLiveAt: number | null;
  measuring: boolean;
  bytesAtStart: number;
};

function bytesRead(bot: Bot): number {
  // The `ws` socket's TCP socket: what really crossed the wire.
  // eslint-disable-next-line no-underscore-dangle
  const tcp = (bot.socket as unknown as { _socket?: { bytesRead: number } } | null)?._socket;
  return tcp?.bytesRead ?? 0;
}

function inPlay(state: GameEngineState | null): boolean {
  return !!state && state.phase === 'playing' && !state.paused;
}

function createBot(port: number): Bot {
  const bot: Bot = {
    session: null as unknown as OnlineSession,
    socket: null,
    direction: null,
    rematched: false,
    gaps: [],
    lastLiveAt: null,
    measuring: false,
    bytesAtStart: 0,
  };
  class TrackedSocket extends WebSocket {
    constructor(url: string) {
      super(url);
      bot.socket = this;
    }
  }
  bot.session = new OnlineSession({
    url: `ws://127.0.0.1:${port}`,
    WebSocket: TrackedSocket as unknown as typeof globalThis.WebSocket,
    storage: memoryStorage(),
  });
  let last: GameEngineState | null = null;
  bot.session.subscribe(() => {
    const state = bot.session.getSnapshot().gameState;
    if (state === last) return;
    const previous = last;
    last = state;
    const now = performance.now();
    if (inPlay(state) && inPlay(previous) && bot.lastLiveAt !== null && bot.measuring) {
      bot.gaps.push(now - bot.lastLiveAt);
    }
    bot.lastLiveAt = inPlay(state) ? now : null;
  });
  return bot;
}

async function openRoom(port: number, kind: string, index: number): Promise<Bot[]> {
  const { mode, rounds } = KINDS[kind];
  const bots = CHARACTERS.map(() => createBot(port));
  const [host, ...guests] = bots;
  host.session.create(`Host${index}`, CHARACTERS[0], mode, 'hiddenLeaf', rounds);
  await until(() => host.session.getSnapshot().status === 'lobby', 10_000, 'a room');
  const { roomId } = host.session.getSnapshot();
  guests.forEach((guest, seat) => {
    guest.session.join(roomId, `Guest${index}x${seat}`, CHARACTERS[seat + 1]);
  });
  await until(() => host.session.getSnapshot().players.length === bots.length, 10_000, 'the guests');
  bots.forEach((bot) => bot.session.setReady(true));
  await until(
    () => host.session.getSnapshot().players.every((player) => player.ready),
    10_000,
    'every seat ready'
  );
  host.session.startMatch();
  await until(() => bots.every((bot) => bot.session.getSnapshot().gameState), 20_000, 'the match');
  return bots;
}

/** Turns, stops and bombs about as often as tools/tickCost.ts's bots. */
function drive(bots: Bot[], rng: () => number): () => void {
  const timer = setInterval(() => {
    bots.forEach((bot) => {
      const { gameState } = bot.session.getSnapshot();
      if (gameState?.phase === 'game_over') {
        if (!bot.rematched) bot.session.setRematch(true);
        bot.rematched = true;
        return;
      }
      bot.rematched = false;
      if (!inPlay(gameState)) return;
      const roll = rng();
      if (roll < 0.08) {
        const next = rng() < 0.2 ? null : DIRECTIONS[Math.floor(rng() * 4)];
        if (next !== bot.direction) bot.session.input(next);
        bot.direction = next;
      } else if (roll < 0.1) {
        bot.session.input(undefined, 'bomb');
      } else if (roll < 0.104) {
        bot.session.input(undefined, 'ultimate');
      }
    });
  }, INPUT_MS);
  return () => clearInterval(timer);
}

function percentile(sorted: number[], share: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
}

async function run(spec: string, cpus: string | null, seconds: number, index: number) {
  const [kind, count] = spec.split(':');
  if (!KINDS[kind]) throw new Error(`Unknown room kind ${kind}`);
  const rooms = Number(count ?? 1);
  const container = await startContainer(cpus, index);
  const bots: Bot[] = [];
  const stops: (() => void)[] = [];
  try {
    for (let room = 0; room < rooms; room += 1) {
      const roomBots = await openRoom(container.port, kind, room);
      bots.push(...roomBots);
      stops.push(drive(roomBots, random(17 + room)));
    }
    await wait(WARMUP_MS);
    const cpuBefore = cpuStat(container);
    const countersBefore = await counters(container);
    const startedAt = performance.now();
    bots.forEach((bot) => {
      bot.bytesAtStart = bytesRead(bot);
      bot.measuring = true;
    });
    await wait(seconds * 1000);
    bots.forEach((bot) => { bot.measuring = false; });
    const elapsedS = (performance.now() - startedAt) / 1000;
    const cpuAfter = cpuStat(container);
    const countersAfter = await counters(container);
    const kbPerSeat = bots.reduce((sum, bot) => sum + bytesRead(bot) - bot.bytesAtStart, 0)
      / bots.length / elapsedS / 1024;
    const gaps = bots.flatMap((bot) => bot.gaps).sort((a, b) => a - b);
    const late = gaps.filter((gap) => gap > LATE_GAP_MS).length;
    const cpuShare = (cpuAfter.usageUs - cpuBefore.usageUs) / 1e6 / elapsedS;
    console.log(
      `| ${kind} | ${rooms} | ${cpus ?? 'all'} | ${(cpuShare * 100).toFixed(1)}% `
      + `| ${cpuAfter.throttled - cpuBefore.throttled} `
      + `| ${kbPerSeat.toFixed(1)} `
      + `| ${percentile(gaps, 0.5).toFixed(0)} | ${percentile(gaps, 0.95).toFixed(0)} `
      + `| ${percentile(gaps, 0.99).toFixed(0)} | ${(gaps[gaps.length - 1] ?? 0).toFixed(0)} `
      + `| ${gaps.length ? ((100 * late) / gaps.length).toFixed(1) : '-'}% `
      + `| ${countersAfter.snapshotDrops - countersBefore.snapshotDrops} `
      + `| ${countersAfter.resyncs - countersBefore.resyncs} |`
    );
  } finally {
    stops.forEach((stop) => stop());
    bots.forEach((bot) => bot.session.leave());
    docker('stop', '-t', '1', container.name);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let cpus: string | null = null;
  let seconds = 20;
  const specs: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--cpus') {
      cpus = args[index + 1];
      index += 1;
    } else if (args[index] === '--seconds') {
      seconds = Number(args[index + 1]);
      index += 1;
    } else {
      specs.push(args[index]);
    }
  }
  if (specs.length === 0) specs.push('versus:3', 'coop:3', 'raid:3');
  console.log(`${seconds} s per run after ${WARMUP_MS / 1000} s warm-up; four bots per room.\n`);
  console.log('| Kind | Rooms | CPUs | Server CPU | Throttled | KB/s per seat '
    + '| Gap p50 ms | p95 | p99 | max | Gaps > 100 ms | Drops | Resyncs |');
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (let index = 0; index < specs.length; index += 1) {
    await run(specs[index], cpus, seconds, index);
  }
  process.exit(0);
}

if (process.argv[2] === 'serve') {
  serve().catch((error) => {
    console.error(error);
    process.exit(1);
  });
} else {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
