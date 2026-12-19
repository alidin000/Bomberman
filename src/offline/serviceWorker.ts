// The service worker: the built app kept on the device, so the campaign,
// Local Arena, the dojo, the daily challenge and replays play with no
// network after the first visit. The build bundles this file into /sw.js
// with the build's id and its file list (tools/offline/serviceWorkerPlugin).
//
// - Install keeps every file of the build in one cache, named for the build,
//   then takes over at once, so a deploy reaches players on their next visit.
// - A page load (a navigation) asks the network first, so an online visit
//   always gets the newest build; offline, or after a few seconds with no
//   answer, it gets the kept app shell, which matches the kept files.
// - The build's own files come from the cache; anything else (the game
//   server and its /healthz, other hosts, music the owner links) goes to
//   the network untouched. WebSockets never pass through a service worker.
// - Activation drops older builds and tells open pages, which offer a
//   reload when they run an older build (registerServiceWorker.ts).

/** Where the build writes the worker; it controls the whole site from there. */
export const SERVICE_WORKER_PATH = '/sw.js';

/** The build writes its id into index.html under this meta name. */
export const BUILD_META_NAME = 'app-build';

/** Every cache this worker owns starts so; the build id follows. */
export const CACHE_PREFIX = 'shinobi-app-';

/** The message open pages get when a build takes over. */
export const ACTIVATED_MESSAGE = 'shinobi-sw-activated';

/** A page load waits this long for the network before the kept shell. */
export const NAVIGATION_TIMEOUT_MS = 4000;

/** The app shell's path: index.html, which every route loads. */
export const SHELL_PATH = '/';

// Same-origin paths that never come from the cache: a game server on the
// same host, and the worker script itself (the browser checks it for updates).
const NETWORK_ONLY = /^\/(healthz|metrics|sw\.js)(\/|$)/;

// A file kept by one request answers another with other headers (a module
// script sends Origin, the install did not), whatever the server's Vary says.
const MATCH_OPTIONS = { ignoreVary: true };

export type WorkerConfig = {
  buildId: string;
  /** Root-relative paths, '/' for the shell. */
  precache: readonly string[];
  navigationTimeoutMs?: number;
};

export type RequestRoute = 'navigation' | 'precached' | 'network';

/** How the worker answers a request. */
export function routeRequest(
  request: Pick<Request, 'method' | 'mode' | 'url'>,
  origin: string,
  precached: ReadonlySet<string>
): RequestRoute {
  if (request.method !== 'GET') return 'network';
  const url = new URL(request.url);
  if (url.origin !== origin || NETWORK_ONLY.test(url.pathname)) return 'network';
  if (request.mode === 'navigate') return 'navigation';
  return precached.has(url.pathname) ? 'precached' : 'network';
}

// The little of the worker's global scope this uses. TypeScript's DOM types
// do not describe it (it lives in the WebWorker library).
type ExtendableEventLike = { waitUntil(promise: Promise<unknown>): void };
type FetchEventLike = ExtendableEventLike & {
  request: Request;
  respondWith(response: Promise<Response>): void;
};
type WindowClientLike = { postMessage(message: unknown): void };
type ExtendableListener = (event: ExtendableEventLike) => void;
export type WorkerScope = {
  location: { origin: string };
  caches: Pick<CacheStorage, 'open' | 'keys' | 'delete'>;
  fetch(request: Request): Promise<Response>;
  skipWaiting(): Promise<void>;
  clients: {
    claim(): Promise<void>;
    matchAll(options: {
      type: 'window';
      includeUncontrolled: boolean;
    }): Promise<readonly WindowClientLike[]>;
  };
  addEventListener(type: 'install' | 'activate', listener: ExtendableListener): void;
  addEventListener(type: 'fetch', listener: (event: FetchEventLike) => void): void;
};

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out')), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); }
    );
  });
}

export function installServiceWorker(scope: WorkerScope, config: WorkerConfig): void {
  const cacheName = `${CACHE_PREFIX}${config.buildId}`;
  const precached = new Set(config.precache);
  const waitMs = config.navigationTimeoutMs ?? NAVIGATION_TIMEOUT_MS;
  const absolute = (path: string) => new URL(path, scope.location.origin).href;
  const fromCache = async (path: string) => (
    (await scope.caches.open(cacheName)).match(absolute(path), MATCH_OPTIONS)
  );

  scope.addEventListener('install', (event) => {
    event.waitUntil((async () => {
      const cache = await scope.caches.open(cacheName);
      // Past the HTTP cache: a stale shell or map must not be kept as this build's.
      const requests = config.precache.map((path) => (
        new Request(absolute(path), { cache: 'reload' })
      ));
      await cache.addAll(requests);
      await scope.skipWaiting();
    })());
  });

  scope.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
      const names = await scope.caches.keys();
      await Promise.all(names
        .filter((name) => name.startsWith(CACHE_PREFIX) && name !== cacheName)
        .map((name) => scope.caches.delete(name)));
      await scope.clients.claim();
      const pages = await scope.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const message = { type: ACTIVATED_MESSAGE, buildId: config.buildId };
      pages.forEach((page) => page.postMessage(message));
    })());
  });

  const navigate = async (request: Request): Promise<Response> => {
    try {
      const response = await withTimeout(scope.fetch(request), waitMs);
      // A server error is no better than the kept shell.
      if (response.status < 500) return response;
    } catch {
      // Offline, or too slow: the kept shell below.
    }
    const shell = await fromCache(SHELL_PATH);
    // Nothing kept (storage cleared): the browser's own error, as with no worker.
    return shell ?? scope.fetch(request);
  };

  const precachedFile = async (request: Request): Promise<Response> => (
    (await fromCache(new URL(request.url).pathname)) ?? scope.fetch(request)
  );

  scope.addEventListener('fetch', (event) => {
    const route = routeRequest(event.request, scope.location.origin, precached);
    if (route === 'navigation') event.respondWith(navigate(event.request));
    else if (route === 'precached') event.respondWith(precachedFile(event.request));
  });
}
