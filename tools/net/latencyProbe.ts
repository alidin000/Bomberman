/* eslint-disable no-console, no-await-in-loop */
// Measures how long an online player waits to see their own fighter move.
//
// It starts the real room server in this process, puts a TCP proxy in front
// of it that holds every chunk for a set delay in each direction, and plays
// one arena match with two browser sessions (the browser's OnlineSession, on
// the `ws` package): the host goes through the proxy, the guest connects
// directly and stands still. The host then walks short trips in open
// directions and the probe records, per key press:
//
// - input to drawn: until the position the screen draws for the host moves;
// - input to server: until a snapshot shows the server moved the host;
// - input to ack: until a snapshot acknowledges the press.
//
// It also records the gap between snapshot arrivals. Run it with
// `npm run net:latency` (delays in ms each way, default 0 and 100):
//   npm run net:latency -- 0 100 150
import { once } from 'node:events';
import net, { AddressInfo, Socket } from 'node:net';
import { performance } from 'node:perf_hooks';
import WebSocket from 'ws';
import { startOnlineServer } from '../../server/onlineServer';
import { gameReducer } from '../../src/engine/reducer';
import { Direction, GameEngineState } from '../../src/engine/types';
import { OnlineSession, OnlineSessionOptions } from '../../src/network/onlineSession';

const TRIALS = Number(process.env.TRIALS ?? 16);
const HOLD_MS = 400;
const SETTLE_MS = 250;
const DIRECTIONS: Direction[] = ['right', 'down', 'left', 'up'];

type Point = { x: number; y: number };
type Proxy = { port: number; close: () => Promise<void> };
type Summary = { n: number; mean: number; p50: number; p95: number; max: number };

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

async function until(condition: () => boolean, timeoutMs: number, what: string): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!condition()) {
    if (performance.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await wait(1);
  }
}

/** Forwards TCP to `targetPort`, holding each chunk `delayMs` in each direction. */
async function startDelayProxy(targetPort: number, delayMs: number): Promise<Proxy> {
  const sockets = new Set<Socket>();
  const server = net.createServer((client) => {
    const upstream = net.connect(targetPort, '127.0.0.1');
    sockets.add(client);
    sockets.add(upstream);
    // One delay for every chunk keeps their order: Node fires equal timers
    // in the order they were set.
    const relay = (from: Socket, to: Socket) => {
      from.on('data', (chunk) => {
        setTimeout(() => { if (!to.destroyed) to.write(chunk); }, delayMs);
      });
      from.on('end', () => { setTimeout(() => to.end(), delayMs); });
      from.on('error', () => to.destroy());
      from.on('close', () => {
        sockets.delete(from);
        setTimeout(() => to.destroy(), delayMs);
      });
    };
    relay(client, upstream);
    relay(upstream, client);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    port: (server.address() as AddressInfo).port,
    close: async () => {
      sockets.forEach((socket) => socket.destroy());
      server.close();
      await once(server, 'close');
    },
  };
}

function memoryStorage(): NonNullable<OnlineSessionOptions['storage']> {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, value); },
    removeItem: (key) => { items.delete(key); },
  };
}

function summarize(values: number[]): Summary {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  return {
    n: sorted.length,
    mean: sorted.reduce((sum, value) => sum + value, 0) / Math.max(1, sorted.length),
    p50: at(0.5),
    p95: at(0.95),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

function format(summary: Summary): string {
  const ms = (value: number) => `${value.toFixed(0).padStart(4)}`;
  return `mean ${ms(summary.mean)}  p50 ${ms(summary.p50)}  p95 ${ms(summary.p95)}  max ${ms(summary.max)}  (n=${summary.n})`;
}

function isLive(state: GameEngineState | null | undefined): state is GameEngineState {
  return !!state && state.phase === 'playing' && !state.paused
    && state.roundStartTicksRemaining <= 0;
}

/** A direction the engine lets the player walk at least half a cell in. */
function openDirection(state: GameEngineState, playerId: string, last: Direction | null): Direction | null {
  const order = last ? [...DIRECTIONS.filter((item) => item !== last), last] : DIRECTIONS;
  return order.find((direction) => {
    let probe: GameEngineState | null = state;
    for (let step = 0; step < 5; step += 1) {
      const next = gameReducer(probe, { type: 'MOVE', playerId, direction });
      if (!next || next === probe) return false;
      probe = next;
    }
    return true;
  }) ?? null;
}

function samePoint(a: Point | null, b: Point | null): boolean {
  return !!a && !!b && Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
}

/**
 * What the screen draws for the host. Today it is the newest server
 * snapshot: the renderer starts gliding toward it on the next frame.
 */
type Display = {
  own: () => Point | null;
};

async function playMatch(delayMs: number): Promise<{
  toDrawn: number[]; toServer: number[]; toAck: number[]; snapshotGaps: number[]; snapshotBytes: number[];
}> {
  const server = await startOnlineServer({
    port: 0, createBurst: 100, maxRoomsPerIp: 100, createCooldownMs: 0,
  });
  const proxy = await startDelayProxy(server.port, delayMs);
  const snapshotBytes: number[] = [];
  class CountingSocket extends WebSocket {
    constructor(url: string) {
      super(url);
      this.on('message', (data: Buffer) => { snapshotBytes.push(data.length); });
    }
  }
  const host = new OnlineSession({
    url: `ws://127.0.0.1:${proxy.port}`,
    WebSocket: CountingSocket as unknown as typeof globalThis.WebSocket,
    storage: memoryStorage(),
  });
  const guest = new OnlineSession({
    url: `ws://127.0.0.1:${server.port}`,
    WebSocket: WebSocket as unknown as typeof globalThis.WebSocket,
    storage: memoryStorage(),
  });
  const toDrawn: number[] = [];
  const toServer: number[] = [];
  const toAck: number[] = [];
  const snapshotGaps: number[] = [];
  try {
    // A city room has no versus monsters to end the round under the probe.
    host.create('Host', 'naruto', 'arena', 'hiddenLeaf', 5, 'rome');
    await until(() => host.getSnapshot().status === 'lobby', 5000, 'the room');
    guest.join(host.getSnapshot().roomId, 'Guest', 'sasuke');
    await until(() => host.getSnapshot().players.length === 2, 5000, 'the guest');
    host.setReady(true);
    guest.setReady(true);
    await until(
      () => host.getSnapshot().players.every((player) => player.ready),
      5000,
      'both ready'
    );
    host.startMatch();
    await until(() => isLive(host.getSnapshot().gameState), 10_000, 'a live round');

    const seat = host.getSnapshot().seat ?? 0;
    const ownServer = (): Point | null => {
      const player = host.getSnapshot().gameState?.players[seat];
      return player ? { x: player.x, y: player.y } : null;
    };
    const display: Display = { own: ownServer };

    // Every snapshot the host receives, stamped on arrival.
    let lastArrival: number | null = null;
    let lastState = host.getSnapshot().gameState;
    const arrivals: { at: number; own: Point | null; ack: number }[] = [];
    host.subscribe(() => {
      const snapshot = host.getSnapshot();
      if (snapshot.gameState === lastState) return;
      lastState = snapshot.gameState;
      const at = performance.now();
      if (lastArrival !== null) snapshotGaps.push(at - lastArrival);
      lastArrival = at;
      arrivals.push({ at, own: ownServer(), ack: snapshot.ack });
    });

    let seq = 0;
    let last: Direction | null = null;
    for (let trial = 0; trial < TRIALS; trial += 1) {
      const state = host.getSnapshot().gameState;
      if (!isLive(state)) {
        console.log(`  round over after ${trial} trials`);
        break;
      }
      const playerId = state.players[seat].id;
      const direction = openDirection(state, playerId, last);
      if (!direction) break;
      last = direction;
      const from = display.own();
      const serverFrom = ownServer();
      const since = arrivals.length;
      const pressSeq = seq;
      const pressedAt = performance.now();
      host.input(direction);
      seq += 1;
      let drawnAt: number | null = samePoint(display.own(), from) ? null : performance.now();
      // A 1 ms poll stands in for the display's frames.
      await until(() => {
        if (drawnAt === null && !samePoint(display.own(), from)) drawnAt = performance.now();
        return drawnAt !== null
          && arrivals.slice(since).some((arrival) => !samePoint(arrival.own, serverFrom))
          && arrivals.slice(since).some((arrival) => arrival.ack >= pressSeq);
      }, 3000, 'the move');
      const moved = arrivals.slice(since).find((arrival) => !samePoint(arrival.own, serverFrom));
      const acked = arrivals.slice(since).find((arrival) => arrival.ack >= pressSeq);
      toDrawn.push((drawnAt ?? pressedAt) - pressedAt);
      toServer.push((moved?.at ?? pressedAt) - pressedAt);
      toAck.push((acked?.at ?? pressedAt) - pressedAt);
      await wait(Math.max(0, HOLD_MS - (performance.now() - pressedAt)));
      const releaseSeq = seq;
      host.input(null);
      seq += 1;
      await until(
        () => host.getSnapshot().ack >= releaseSeq || !isLive(host.getSnapshot().gameState),
        3000,
        'the release'
      );
      // A random wait, so presses do not fall at one point of the server tick.
      await wait(SETTLE_MS + Math.random() * 50);
    }
  } finally {
    host.leave();
    guest.leave();
    await proxy.close();
    await server.close();
  }
  return {
    toDrawn, toServer, toAck, snapshotGaps, snapshotBytes,
  };
}

async function main() {
  const delays = process.argv.slice(2).map(Number).filter((value) => Number.isFinite(value));
  const runs = delays.length > 0 ? delays : [0, 100];
  console.log(`Trials per run: ${TRIALS}; hold ${HOLD_MS} ms; times in ms.`);
  for (let index = 0; index < runs.length; index += 1) {
    const delayMs = runs[index];
    const result = await playMatch(delayMs);
    console.log(`\nDelay ${delayMs} ms each way (round trip ${2 * delayMs} ms)`);
    console.log(`  input to drawn move   ${format(summarize(result.toDrawn))}`);
    console.log(`  input to server move  ${format(summarize(result.toServer))}`);
    console.log(`  input to ack          ${format(summarize(result.toAck))}`);
    console.log(`  snapshot interval     ${format(summarize(result.snapshotGaps))}`);
    console.log(`  message size (bytes)  ${format(summarize(result.snapshotBytes))}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
