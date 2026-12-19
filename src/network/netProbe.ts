import { GameEngineState } from '../engine/types';

// An opt-in record of when the player's own fighter moved, for browser tests
// and for measuring lag by hand. It records while `window.__bombermanNet`
// exists: open the game with `?net` in the address (it is created then), or
// create it in the console (`window.__bombermanNet = { events: [] }`), play,
// and read its events. Off, it costs one property check per call.

export type NetProbeEvent = {
  /** An input left this tab, the drawn state moved, or a server state arrived. */
  kind: 'input' | 'drawn' | 'server';
  /** performance.now() time. */
  atMs: number;
  /** The own fighter's position in that state, when there is one. */
  x: number | null;
  y: number | null;
};

declare global {
  interface Window {
    __bombermanNet?: { events: NetProbeEvent[] };
  }
}

const MAX_EVENTS = 2000;

function probe(): { events: NetProbeEvent[] } | undefined {
  if (typeof window === 'undefined') return undefined;
  // eslint-disable-next-line no-underscore-dangle
  return window.__bombermanNet;
}

try {
  // The address is read once, when the online screens load: later route
  // changes drop the query.
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('net')) {
    // eslint-disable-next-line no-underscore-dangle
    window.__bombermanNet = window.__bombermanNet ?? { events: [] };
  }
} catch {
  // No address to read: the probe stays off.
}

export function recordNetProbe(
  kind: NetProbeEvent['kind'],
  atMs: number,
  state: GameEngineState | null,
  seat: number | null
): void {
  const target = probe();
  if (!target) return;
  const own = seat === null ? undefined : state?.players[seat];
  target.events.push({
    kind, atMs, x: own?.x ?? null, y: own?.y ?? null,
  });
  if (target.events.length > MAX_EVENTS) target.events.splice(0, target.events.length - MAX_EVENTS);
}
