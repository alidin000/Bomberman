// @vitest-environment node
import { once } from 'node:events';
import { AddressInfo } from 'node:net';
import WebSocket, { WebSocketServer } from 'ws';
import { waitFor } from '../../server/testUtils';
import { arenaMapRows } from '../content/arenaMaps';
import { TICK_MS } from '../engine/constants';
import { parseMapRows } from '../engine/mapLoader';
import { gameReducer } from '../engine/reducer';
import { GameConfig, GameEngineState } from '../engine/types';
import { ServerMessage } from './protocol';
import { OnlineSession } from './onlineSession';
import { diffState } from './stateDiff';

// The browser applies a snapshot's edits only to the state they were made
// from. From a server that sends edits that do not fit (a bug, or a stream
// that lost a message) it keeps the state it has, asks once for a whole
// one, and ignores edits until that comes.

const config: GameConfig = {
  mode: 'onlinePreview',
  numPlayers: 2,
  totalRounds: 3,
  selectedMap: 'hiddenLeaf',
  stageId: 'hiddenLeaf',
  map: parseMapRows(arenaMapRows('hiddenLeaf')),
  selectedCharacters: ['naruto', 'sasuke'],
  seed: 7,
};

/** Five steps of a match, the host walking right and dropping a bomb. */
function steps(): GameEngineState[] {
  const states = [gameReducer(null, { type: 'INIT', config })!];
  const live = { ...states[0], roundStartTicksRemaining: 0 };
  states[0] = live;
  let state = live;
  for (let step = 1; step < 5; step += 1) {
    if (step === 2) state = gameReducer(state, { type: 'DROP_BOMB', playerId: 'player1' })!;
    state = gameReducer(state, { type: 'MOVE', playerId: 'player1', direction: 'down' })!;
    state = gameReducer(state, { type: 'TICK', deltaMs: TICK_MS })!;
    states.push(state);
  }
  return states;
}

function edits(before: GameEngineState, after: GameEngineState, ack: number): ServerMessage {
  return {
    type: 'snapshot', tick: after.tick, ack, base: before.tick, ...diffState(before, after),
  };
}

function wire<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** A server that seats the tab and then sends only what the test says. */
async function scriptedServer() {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await once(server, 'listening');
  const received: { type: string }[] = [];
  let socket: WebSocket | null = null;
  server.on('connection', (connection) => {
    socket = connection;
    connection.on('message', (raw) => { received.push(JSON.parse(raw.toString())); });
  });
  return {
    port: (server.address() as AddressInfo).port,
    received,
    send: (message: ServerMessage) => socket!.send(JSON.stringify(message)),
    connected: () => socket !== null,
    close: () => {
      server.clients.forEach((client) => client.terminate());
      server.close();
    },
  };
}

describe('snapshot edits in the browser', () => {
  it('keeps its state from edits that do not fit, asks once for a whole one, and goes on from it', async () => {
    const server = await scriptedServer();
    const session = new OnlineSession({
      url: `ws://127.0.0.1:${server.port}`,
      WebSocket: WebSocket as unknown as typeof globalThis.WebSocket,
      storage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    });
    const [s0, s1, s2, s3, s4] = steps();
    const resyncs = () => server.received.filter((message) => message.type === 'resync').length;
    const holds = (state: GameEngineState) => (
      JSON.stringify(session.getSnapshot().gameState) === JSON.stringify(wire(state))
    );
    try {
      session.create('Host', 'naruto', 'arena', 'hiddenLeaf', 3);
      await waitFor(server.connected, 2000, 'the socket');
      await waitFor(() => server.received.length > 0, 2000, 'the create');
      server.send({
        type: 'welcome', roomId: 'ABC234', seat: 0, playerId: 'player1', token: 'a'.repeat(32),
      });
      server.send({
        type: 'start', roomId: 'ABC234', playerId: 'player1', config,
      });
      server.send({
        type: 'snapshot', tick: s0.tick, ack: -1, state: s0,
      });
      server.send(edits(s0, s1, 0));
      await waitFor(() => holds(s1), 2000, 'the first edits');
      const fitted = session.getSnapshot().gameState;

      // A bomb cell off the map's right edge.
      const offMap = edits(s1, s2, 1);
      if (offMap.type !== 'snapshot') throw new Error('Not a snapshot');
      offMap.cells = [[s1.map[0].length, 0, 'Empty']];
      server.send(offMap);
      await waitFor(() => resyncs() === 1, 2000, 'the ask for a whole state');
      expect(session.getSnapshot().gameState).toBe(fitted);
      expect(session.getSnapshot().ack).toBe(0);

      // Edits that would fit the server's next state are not this tab's.
      server.send(edits(s2, s3, 2));
      server.send(edits(s1, s2, 3));
      await new Promise((resolve) => { setTimeout(resolve, 100); });
      expect(session.getSnapshot().gameState).toBe(fitted);
      expect(resyncs()).toBe(1);

      server.send({
        type: 'snapshot', tick: s3.tick, ack: 3, state: s3,
      });
      server.send(edits(s3, s4, 4));
      await waitFor(() => holds(s4), 2000, 'edits after the whole state');
      expect(session.getSnapshot().ack).toBe(4);

      // Edits made from another step than the one held.
      server.send(edits(s2, s3, 5));
      await waitFor(() => resyncs() === 2, 2000, 'the second ask');
      expect(holds(s4)).toBe(true);
    } finally {
      session.leave();
      server.close();
    }
  });
});
