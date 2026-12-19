// @vitest-environment node
import WebSocket from 'ws';
import { startDelayProxy } from '../../server/delayProxy';
import { startOnlineServer } from '../../server/onlineServer';
import { wait, waitFor } from '../../server/testUtils';
import { gameReducer } from '../engine/reducer';
import { Direction, GameEngineState } from '../engine/types';
import { OwnMovementPredictor } from './onlinePrediction';
import { OnlineSession, OnlineSessionOptions } from './onlineSession';

// The real room server behind a link that holds every chunk 100 ms each
// way; the host's tab predicts its own fighter as useOnlineEngine does.

const DELAY_MS = 100;

function memoryStorage(): NonNullable<OnlineSessionOptions['storage']> {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, value); },
    removeItem: (key) => { items.delete(key); },
  };
}

function tab(port: number): OnlineSession {
  return new OnlineSession({
    url: `ws://127.0.0.1:${port}`,
    WebSocket: WebSocket as unknown as typeof globalThis.WebSocket,
    storage: memoryStorage(),
  });
}

function isLive(state: GameEngineState | null): state is GameEngineState {
  return !!state && state.phase === 'playing' && !state.paused
    && state.roundStartTicksRemaining <= 0;
}

/** A direction the host can walk well over a cell in. */
function openDirection(state: GameEngineState, playerId: string): Direction {
  const found = (['right', 'down', 'left', 'up'] as Direction[]).find((direction) => {
    let probe: GameEngineState | null = state;
    for (let step = 0; step < 14; step += 1) {
      const next = gameReducer(probe, { type: 'MOVE', playerId, direction });
      if (!next || next === probe) return false;
      probe = next;
    }
    return true;
  });
  if (!found) throw new Error('The host has no open direction');
  return found;
}

/** The predictor fed like useOnlineEngine feeds it, with a 60 Hz frame clock. */
function predictFor(session: OnlineSession) {
  const predictor = new OwnMovementPredictor();
  predictor.setSeat(session.getSnapshot().seat);
  const first = session.getSnapshot();
  let last = first.gameState;
  if (last) predictor.receive(last, first.ack, performance.now(), first.rttMs);
  const unsubscribe = session.subscribe(() => {
    const snapshot = session.getSnapshot();
    if (!snapshot.gameState || snapshot.gameState === last) return;
    last = snapshot.gameState;
    predictor.receive(snapshot.gameState, snapshot.ack, performance.now(), snapshot.rttMs);
  });
  const stopInputs = session.onInput((event) => {
    if (event.type === 'reset') predictor.reset();
    else predictor.input(event.input);
  });
  const frames = setInterval(() => predictor.advance(performance.now()), 16);
  return {
    predictor,
    stop: () => {
      clearInterval(frames);
      unsubscribe();
      stopInputs();
    },
  };
}

describe('own movement prediction over a slow link', () => {
  it('measures the round trip from the lobby on, and reports each input as it leaves', async () => {
    const server = await startOnlineServer({ port: 0 });
    const proxy = await startDelayProxy(server.port, DELAY_MS);
    const host = tab(proxy.port);
    const guest = tab(server.port);
    const events: string[] = [];
    const stop = host.onInput((event) => {
      events.push(event.type === 'reset' ? 'reset' : `sent ${event.input.seq} ${event.input.direction}`);
    });
    try {
      // No socket yet: the input never leaves, so nothing may predict it.
      host.input('down');
      host.create('Host', 'naruto', 'arena', 'hiddenLeaf', 3, 'rome');
      await waitFor(() => host.getSnapshot().rttMs !== undefined, 3000, 'a round trip');
      expect(host.getSnapshot().status).toBe('lobby');
      expect(host.getSnapshot().rttMs).toBeGreaterThanOrEqual(2 * DELAY_MS);
      expect(host.getSnapshot().rttMs).toBeLessThan(2 * DELAY_MS + 100);

      guest.join(host.getSnapshot().roomId, 'Guest', 'sasuke');
      await waitFor(() => host.getSnapshot().players.length === 2, 3000, 'the guest');
      host.setReady(true);
      guest.setReady(true);
      await waitFor(() => host.getSnapshot().players.every((player) => player.ready), 3000, 'ready');
      host.startMatch();
      await waitFor(() => !!host.getSnapshot().gameState, 3000, 'the match');
      host.input('right');
      // The seat, then the match, restart the server's input stream.
      expect(events).toEqual(['reset', 'reset', 'sent 1 right']);
    } finally {
      stop();
      host.leave();
      guest.leave();
      await proxy.close();
      await server.close();
    }
  }, 20_000);

  it('moves the own fighter at the press, a round trip before the server shows it, and settles on the server', async () => {
    const server = await startOnlineServer({ port: 0 });
    const proxy = await startDelayProxy(server.port, DELAY_MS);
    const host = tab(proxy.port);
    const guest = tab(server.port);
    let prediction: ReturnType<typeof predictFor> | null = null;
    try {
      // A city room: no versus monsters to end the round under the test.
      host.create('Host', 'naruto', 'arena', 'hiddenLeaf', 3, 'rome');
      await waitFor(() => host.getSnapshot().status === 'lobby', 3000, 'the room');
      guest.join(host.getSnapshot().roomId, 'Guest', 'sasuke');
      await waitFor(() => host.getSnapshot().players.length === 2, 3000, 'the guest');
      host.setReady(true);
      guest.setReady(true);
      await waitFor(() => host.getSnapshot().players.every((player) => player.ready), 3000, 'ready');
      host.startMatch();
      await waitFor(() => isLive(host.getSnapshot().gameState), 10_000, 'a live round');
      await waitFor(() => (host.getSnapshot().rttMs ?? 0) >= 2 * DELAY_MS, 5000, 'a round trip');

      const seat = host.getSnapshot().seat!;
      const state = host.getSnapshot().gameState!;
      const direction = openDirection(state, state.players[seat].id);
      const axis = {
        right: { x: 1, y: 0 }, left: { x: -1, y: 0 }, down: { x: 0, y: 1 }, up: { x: 0, y: -1 },
      }[direction];
      prediction = predictFor(host);
      const drawn = () => prediction!.predictor.view()!.players[seat];
      const onServer = () => host.getSnapshot().gameState!.players[seat];
      const start = { x: onServer().x, y: onServer().y };

      const pressedAt = performance.now();
      host.input(direction);
      const drawnAfterPress = drawn();
      const drawnMovedMs = performance.now() - pressedAt;
      expect(drawnAfterPress.x !== start.x || drawnAfterPress.y !== start.y).toBe(true);
      expect(drawnMovedMs).toBeLessThan(20);

      // Hold the key: the drawn fighter only ever moves forward.
      const along = (point: { x: number; y: number }) => point.x * axis.x + point.y * axis.y;
      let serverMovedMs: number | null = null;
      let furthest = along(drawnAfterPress);
      let backward = 0;
      while (performance.now() - pressedAt < 600) {
        const now = along(drawn());
        backward = Math.max(backward, furthest - now);
        furthest = Math.max(furthest, now);
        const ownServer = onServer();
        if (serverMovedMs === null && (ownServer.x !== start.x || ownServer.y !== start.y)) {
          serverMovedMs = performance.now() - pressedAt;
        }
        // eslint-disable-next-line no-await-in-loop
        await wait(4);
      }
      expect(serverMovedMs).not.toBeNull();
      // The server's snapshot needs the round trip; the drawn fighter did not.
      expect(serverMovedMs!).toBeGreaterThanOrEqual(2 * DELAY_MS - 5);
      expect(backward).toBeLessThan(1e-9);

      // Let go: once the server has applied the release, the drawn fighter
      // stands exactly where the server put it.
      host.input(null);
      await wait(2 * DELAY_MS + 150);
      expect(drawn()).toMatchObject({ x: onServer().x, y: onServer().y });
    } finally {
      prediction?.stop();
      host.leave();
      guest.leave();
      await proxy.close();
      await server.close();
    }
  }, 30_000);
});
