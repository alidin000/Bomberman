// @vitest-environment node
import { startOnlineServer } from './onlineServer';
import {
  Client, closeAll, connect, send, startTwoPlayerMatch, wait,
} from './testUtils';

describe('round-trip ping', () => {
  it('answers a seated player at once, even between ticks', async () => {
    // A tick far longer than the answer: the pong must not wait for it.
    const server = await startOnlineServer({ port: 0, tickIntervalMs: 1000 });
    const clients: Client[] = [];
    try {
      const [host, guest] = await Promise.all([0, 1].map(() => connect(server.port)));
      clients.push(host, guest);
      await startTwoPlayerMatch(host, guest);
      const sentAt = Date.now();
      send(host, { type: 'ping', id: 41 });
      expect(await host.next('pong', 500)).toEqual({ type: 'pong', id: 41 });
      expect(Date.now() - sentAt).toBeLessThan(500);
      // Only the asker hears it.
      await wait(50);
      expect(guest.received.some(({ message }) => message.type === 'pong')).toBe(false);
    } finally {
      closeAll(clients);
      await server.close();
    }
  });

  it('does not keep an idle match open', async () => {
    const server = await startOnlineServer({
      port: 0, idleRoomMs: 400, sweepIntervalMs: 10, tickIntervalMs: 5,
    });
    const clients: Client[] = [];
    try {
      const [host, guest] = await Promise.all([0, 1].map(() => connect(server.port)));
      clients.push(host, guest);
      await startTwoPlayerMatch(host, guest);
      // A tab left open pings on its own; that is not someone playing.
      const pinger = setInterval(() => send(host, { type: 'ping', id: 1 }), 50);
      try {
        expect(await host.next('room-closed', 2000)).toEqual({
          type: 'room-closed', reason: 'timeout', detail: 'idle',
        });
      } finally {
        clearInterval(pinger);
      }
    } finally {
      closeAll(clients);
      await server.close();
    }
  });
});
