// @vitest-environment node
import { startOnlineServer } from './onlineServer';
import {
  Client, closeAll, connect, send, snapshotsOf, startTwoPlayerMatch, wait, waitFor,
  waitForLiveRound,
} from './testUtils';
import { GameEngineState } from '../src/engine/types';
import { applyStateDiff } from '../src/network/stateDiff';

// Snapshots after the first edit the state the seat holds (protocol 6): a
// dropped bomb is one map cell, not the map again. A seat whose state no
// longer fits asks for a whole one, which costs the server a full
// serialisation, so it gets one a second at most.

/** The state a browser would hold after every snapshot so far. */
function held(client: Client): GameEngineState | null {
  return snapshotsOf(client).reduce<GameEngineState | null>(
    (state, snapshot) => snapshot.state ?? (state && applyStateDiff(state, snapshot)),
    null
  );
}

describe('snapshot edits', () => {
  it('sends a dropped bomb as one map cell, and the seat keeps the server\'s state', async () => {
    const server = await startOnlineServer({ port: 0 });
    const clients: Client[] = [];
    try {
      const [host, guest] = await Promise.all([0, 1].map(() => connect(server.port)));
      clients.push(host, guest);
      const { host: welcome } = await startTwoPlayerMatch(host, guest);
      await waitForLiveRound(server, welcome.roomId);
      const since = host.received.length;

      send(host, { type: 'input', seq: 0, action: 'bomb' });
      await waitFor(
        () => snapshotsOf(host, since).some((snapshot) => snapshot.cells?.length),
        2000,
        'the bomb\'s cell'
      );

      const [bombed] = snapshotsOf(host, since).filter((snapshot) => snapshot.cells?.length);
      expect(bombed.patch?.map).toBeUndefined();
      expect(bombed.cells).toHaveLength(1);
      const [[x, y, cell]] = bombed.cells!;
      expect(cell).toMatchObject({ coords: { x, y }, ownerId: 'player1' });
      // Each snapshot is far below the 4 KB the server starts compressing at.
      const sizes = snapshotsOf(host, since).map((snapshot) => JSON.stringify(snapshot).length);
      expect(Math.max(...sizes)).toBeLessThan(4096);
      // Read between ticks: the server's state cannot move during the check.
      await waitFor(
        () => held(host)?.tick === server.getRoomState(welcome.roomId)?.tick,
        2000,
        'the host to catch up'
      );
      expect(held(host)).toEqual(JSON.parse(JSON.stringify(server.getRoomState(welcome.roomId))));
    } finally {
      closeAll(clients);
      await server.close();
    }
  });

  it('answers a seat that asks with one whole state at once, and with no second within a second', async () => {
    // A slow tick, so every whole state here answers an ask.
    const server = await startOnlineServer({ port: 0, tickIntervalMs: 5000 });
    const clients: Client[] = [];
    const wholeStates = (client: Client, since: number) => (
      snapshotsOf(client, since).filter((snapshot) => snapshot.state).length
    );
    try {
      const [host, guest] = await Promise.all([0, 1].map(() => connect(server.port)));
      clients.push(host, guest);
      const { host: welcome } = await startTwoPlayerMatch(host, guest);
      await waitFor(() => snapshotsOf(host).length > 0, 2000, 'the first state');
      const since = host.received.length;
      const guestSince = guest.received.length;

      send(host, { type: 'resync' });
      await waitFor(() => wholeStates(host, since) === 1, 1000, 'the whole state');
      expect(snapshotsOf(host, since)[0].state)
        .toEqual(JSON.parse(JSON.stringify(server.getRoomState(welcome.roomId))));

      send(host, { type: 'resync' });
      await wait(300);
      expect(wholeStates(host, since)).toBe(1);

      await wait(800);
      send(host, { type: 'resync' });
      await waitFor(() => wholeStates(host, since) === 2, 1000, 'a second whole state');
      // Only the seat that asked.
      expect(wholeStates(guest, guestSince)).toBe(0);
    } finally {
      closeAll(clients);
      await server.close();
    }
  });
});
