// @vitest-environment node
import { vi } from 'vitest';
import {
  ACTIVATED_MESSAGE, CACHE_PREFIX, WorkerScope, installServiceWorker,
} from './serviceWorker';

const ORIGIN = 'https://shinobi.example';

// Cache Storage as a browser keeps it: requests by URL, responses copied out.
class FakeCache {
  readonly entries = new Map<string, Response>();

  readonly added: Request[] = [];

  private readonly network: (request: Request) => Promise<Response>;

  constructor(network: (request: Request) => Promise<Response>) {
    this.network = network;
  }

  async addAll(requests: Request[]) {
    const responses = await Promise.all(requests.map((request) => this.network(request)));
    requests.forEach((request, index) => {
      this.added.push(request);
      this.entries.set(request.url, responses[index]);
    });
  }

  async match(url: string) {
    return this.entries.get(url)?.clone();
  }
}

type Listener = (event: unknown) => void;

function fakeWorker(buildId: string, precache: string[], timeoutMs?: number) {
  const listeners = new Map<string, Listener>();
  const stores: Map<string, FakeCache> = new Map();
  const messages: unknown[] = [];
  // Install keeps what the network gives now; the tests then change the network.
  const network = vi.fn(async (request: Request) => (
    new Response(`kept ${new URL(request.url).pathname}`)
  ));
  const skipWaiting = vi.fn(async () => undefined);
  const claim = vi.fn(async () => undefined);
  const scope = {
    location: { origin: ORIGIN },
    caches: {
      open: async (name: string) => {
        if (!stores.has(name)) stores.set(name, new FakeCache((request) => network(request)));
        return stores.get(name) as unknown as Cache;
      },
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
    },
    fetch: (request: Request) => network(request),
    skipWaiting,
    clients: {
      claim,
      matchAll: async () => [{ postMessage: (message: unknown) => messages.push(message) }],
    },
    addEventListener: (type: string, listener: Listener) => {
      listeners.set(type, listener);
    },
  } as unknown as WorkerScope;
  installServiceWorker(scope, { buildId, precache, navigationTimeoutMs: timeoutMs });

  const lifecycle = async (type: 'install' | 'activate') => {
    let work: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({ waitUntil: (promise: Promise<unknown>) => { work = promise; } });
    await work;
  };
  /** What the worker answers, or null when it leaves the request to the browser. */
  const request = (url: string, init: RequestInit & { navigate?: boolean } = {}) => {
    let answer: Promise<Response> | null = null;
    const { navigate, ...rest } = init;
    const sent = new Request(new URL(url, ORIGIN), rest);
    // Request() refuses mode 'navigate'; a browser sends it for a page load.
    if (navigate) Object.defineProperty(sent, 'mode', { value: 'navigate' });
    const event = {
      request: sent,
      respondWith: (response: Promise<Response>) => { answer = response; },
      waitUntil: () => undefined,
    };
    listeners.get('fetch')?.(event);
    return answer as Promise<Response> | null;
  };
  return {
    stores, messages, network, skipWaiting, claim, lifecycle, request,
  };
}

describe('the service worker', () => {
  it('keeps the whole build past the HTTP cache, then takes over and drops older builds', async () => {
    const worker = fakeWorker('b2', ['/', '/assets/index-abc.js', '/maps/map1.txt']);
    worker.stores.set(`${CACHE_PREFIX}b1`, new FakeCache(worker.network));
    worker.stores.set('someone-else', new FakeCache(worker.network));

    await worker.lifecycle('install');
    const kept = worker.stores.get(`${CACHE_PREFIX}b2`) as FakeCache;
    expect(kept.added.map((request) => [new URL(request.url).pathname, request.cache])).toEqual([
      ['/', 'reload'], ['/assets/index-abc.js', 'reload'], ['/maps/map1.txt', 'reload'],
    ]);
    expect(worker.skipWaiting).toHaveBeenCalled();

    await worker.lifecycle('activate');
    expect([...worker.stores.keys()].sort()).toEqual([`${CACHE_PREFIX}b2`, 'someone-else']);
    expect(worker.claim).toHaveBeenCalled();
    expect(worker.messages).toEqual([{ type: ACTIVATED_MESSAGE, buildId: 'b2' }]);
  });

  it('serves the build from the cache, so a reload works with no network', async () => {
    const worker = fakeWorker('b1', ['/', '/assets/index-abc.js']);
    await worker.lifecycle('install');
    worker.network.mockRejectedValue(new TypeError('Failed to fetch'));

    const page = await worker.request('/game/2/3/hiddenLeaf', { navigate: true });
    expect(await page?.text()).toBe('kept /');
    const script = await worker.request('/assets/index-abc.js');
    expect(await script?.text()).toBe('kept /assets/index-abc.js');
  });

  it('loads pages from the network while it answers, so a deploy reaches the next visit', async () => {
    const worker = fakeWorker('b1', ['/']);
    await worker.lifecycle('install');
    worker.network.mockResolvedValueOnce(new Response('new build'));
    expect(await (await worker.request('/', { navigate: true }))?.text()).toBe('new build');

    // A host that fails is no better than the kept shell.
    worker.network.mockResolvedValueOnce(new Response('down', { status: 503 }));
    expect(await (await worker.request('/config', { navigate: true }))?.text()).toBe('kept /');
  });

  it('falls back to the kept shell when the network hangs', async () => {
    vi.useFakeTimers();
    try {
      const worker = fakeWorker('b1', ['/'], 4000);
      await worker.lifecycle('install');
      worker.network.mockReturnValueOnce(new Promise<Response>(() => {}));
      const page = worker.request('/', { navigate: true });
      await vi.advanceTimersByTimeAsync(4000);
      expect(await (await page)?.text()).toBe('kept /');
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves the game server, other hosts, unbuilt files and writes to the network', async () => {
    const worker = fakeWorker('b1', ['/', '/assets/index-abc.js']);
    await worker.lifecycle('install');
    expect(worker.request('/healthz')).toBeNull();
    expect(worker.request('/sw.js')).toBeNull();
    expect(worker.request('https://shinobi-online.example/healthz')).toBeNull();
    expect(worker.request('/music/theme.mp3')).toBeNull();
    expect(worker.request('/assets/index-abc.js', { method: 'POST', body: 'x' })).toBeNull();
    expect(worker.request('/assets/index-abc.js')).not.toBeNull();
  });
});
