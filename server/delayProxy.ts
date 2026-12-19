// A TCP proxy that holds every chunk for a set time in each direction, so a
// test or the latency probe (tools/net/latencyProbe.ts) can play against the
// real room server over a slow network. Not part of the server build.
import { once } from 'node:events';
import net, { AddressInfo, Socket } from 'node:net';

export type DelayProxy = { port: number; close: () => Promise<void> };

/**
 * Forwards TCP on a new port to `targetPort`, `delayMs` late each way, plus
 * up to `jitterMs` more at random per chunk. Chunks never overtake each
 * other, as on one TCP connection.
 */
export async function startDelayProxy(
  targetPort: number,
  delayMs: number,
  jitterMs = 0
): Promise<DelayProxy> {
  const sockets = new Set<Socket>();
  const server = net.createServer((client) => {
    const upstream = net.connect(targetPort, '127.0.0.1');
    sockets.add(client);
    sockets.add(upstream);
    const relay = (from: Socket, to: Socket) => {
      const queue: { dueAt: number; deliver: () => void }[] = [];
      let timer: ReturnType<typeof setTimeout> | null = null;
      const drain = () => {
        timer = null;
        const now = Date.now();
        while (queue.length > 0 && queue[0].dueAt <= now) queue.shift()!.deliver();
        if (queue.length > 0) timer = setTimeout(drain, queue[0].dueAt - now);
      };
      const later = (deliver: () => void) => {
        const last = queue[queue.length - 1]?.dueAt ?? 0;
        const dueAt = Math.max(last, Date.now() + delayMs + Math.random() * jitterMs);
        queue.push({ dueAt, deliver });
        if (timer === null) timer = setTimeout(drain, dueAt - Date.now());
      };
      from.on('data', (chunk) => later(() => { if (!to.destroyed) to.write(chunk); }));
      from.on('end', () => later(() => to.end()));
      from.on('error', () => to.destroy());
      from.on('close', () => {
        sockets.delete(from);
        later(() => to.destroy());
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
