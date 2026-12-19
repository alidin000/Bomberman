// Render's free plan stops the room server after 15 minutes without
// traffic, and the first request after that waits while it boots, up to
// about a minute. Asking for /healthz as the app loads starts that boot
// before the player has opened Online. It is a hint, never a requirement:
// with no server configured, or one that is down, nothing shows and nothing
// else waits on it.

/** The game server's health check, from the WebSocket or HTTP URL this build was given. */
export function gameServerHealthUrl(configured: string): string | null {
  const text = configured.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    if (url.protocol === 'ws:') url.protocol = 'http:';
    else if (url.protocol === 'wss:') url.protocol = 'https:';
    else if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.pathname = '/healthz';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

export type WakeOptions = {
  /** The server URL; by default the one this build was given. */
  serverUrl?: string;
  fetch?: typeof globalThis.fetch;
};

/** Sends one GET to the game server's /healthz; resolves whatever happens. */
export function wakeGameServer(options: WakeOptions = {}): Promise<void> {
  const url = gameServerHealthUrl(options.serverUrl ?? __GAME_SERVER_URL__);
  const send: typeof globalThis.fetch | undefined = options.fetch
    ?? (typeof fetch === 'function' ? (input, init) => fetch(input, init) : undefined);
  if (!url || !send) return Promise.resolve();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve();
  try {
    // no-cors: the health check sends no CORS headers, and the answer is
    // not read, so the browser reports no CORS error either.
    return send(url, {
      mode: 'no-cors', cache: 'no-store', credentials: 'omit',
    }).then(() => undefined, () => undefined);
  } catch {
    return Promise.resolve();
  }
}
