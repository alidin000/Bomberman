import { vi } from 'vitest';
import { gameServerHealthUrl, wakeGameServer } from './serverWake';

describe('waking the game server', () => {
  it('asks the configured server\'s health check, whatever form the URL has', () => {
    expect(gameServerHealthUrl('https://bomberman-online.onrender.com'))
      .toBe('https://bomberman-online.onrender.com/healthz');
    expect(gameServerHealthUrl(' wss://rooms.example.net/socket?x=1 '))
      .toBe('https://rooms.example.net/healthz');
    expect(gameServerHealthUrl('ws://127.0.0.1:8787')).toBe('http://127.0.0.1:8787/healthz');
    expect(gameServerHealthUrl('')).toBeNull();
    expect(gameServerHealthUrl('not a url')).toBeNull();
    expect(gameServerHealthUrl('ftp://rooms.example.net')).toBeNull();
  });

  it('sends one GET that needs no CORS answer', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response(null)));
    await wakeGameServer({ serverUrl: 'https://rooms.example.net', fetch });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('https://rooms.example.net/healthz', expect.objectContaining({
      mode: 'no-cors', cache: 'no-store', credentials: 'omit',
    }));
  });

  it('sends nothing when this build has no server', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response(null)));
    await wakeGameServer({ serverUrl: '', fetch });
    // The build's own setting is empty in tests too.
    await wakeGameServer({ fetch });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('stays quiet when the server is down or the request cannot start', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      await expect(wakeGameServer({
        serverUrl: 'https://rooms.example.net',
        fetch: () => Promise.reject(new TypeError('Failed to fetch')),
      })).resolves.toBeUndefined();
      await expect(wakeGameServer({
        serverUrl: 'https://rooms.example.net',
        fetch: () => { throw new TypeError('blocked'); },
      })).resolves.toBeUndefined();
      expect(error).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
      warn.mockRestore();
    }
  });

  it('waits for nothing when the browser is offline', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response(null)));
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      await wakeGameServer({ serverUrl: 'https://rooms.example.net', fetch });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      onLine.mockRestore();
    }
  });
});
