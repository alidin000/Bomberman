import { useSyncExternalStore } from 'react';
import { ACTIVATED_MESSAGE, BUILD_META_NAME, SERVICE_WORKER_PATH } from './serviceWorker';

// Puts the service worker (serviceWorker.ts) in charge of offline play, and
// says when a newer build has taken over while this page runs an older one.
// Only a production build has the build id in its index.html, so the dev
// server and the tests never run a worker.

/** A page left open asks for a newer build at most this often. */
export const UPDATE_CHECK_MS = 30 * 60 * 1000;

let updateReady = false;
const listeners = new Set<() => void>();

function setUpdateReady(next: boolean): void {
  if (updateReady === next) return;
  updateReady = next;
  listeners.forEach((listener) => listener());
}

export function isUpdateReady(): boolean {
  return updateReady;
}

/** Closes the note until the next build takes over. */
export function dismissUpdateReady(): void {
  setUpdateReady(false);
}

function subscribeUpdateReady(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** True once a newer build is installed and a reload would run it. */
export function useUpdateReady(): boolean {
  return useSyncExternalStore(subscribeUpdateReady, isUpdateReady, isUpdateReady);
}

/** The id the build wrote into this page, or null off a production build. */
export function pageBuildId(doc: Document = document): string | null {
  return doc.querySelector<HTMLMetaElement>(`meta[name="${BUILD_META_NAME}"]`)?.content || null;
}

type Registration = Pick<ServiceWorkerRegistration, 'update'>;
export type WorkerContainer = {
  register(url: string): Promise<Registration | undefined>;
  getRegistrations(): Promise<ReadonlyArray<Pick<ServiceWorkerRegistration, 'unregister'>>>;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
};

export type RegisterOptions = {
  container?: WorkerContainer;
  doc?: Document;
  win?: Window;
  now?: () => number;
};

export function registerServiceWorker(options: RegisterOptions = {}): void {
  const win = options.win ?? window;
  const doc = options.doc ?? document;
  const now = options.now ?? Date.now;
  const container = options.container
    ?? (win.navigator.serviceWorker as unknown as WorkerContainer | undefined);
  if (!container) return;

  const build = pageBuildId(doc);
  if (!build) {
    // The dev server: drop a worker that a build served on this address left,
    // or it would answer with that build's files.
    container.getRegistrations()
      .then((registrations) => registrations.forEach((registration) => registration.unregister()))
      .catch(() => undefined);
    return;
  }

  container.addEventListener('message', (event) => {
    const data = event.data as { type?: unknown; buildId?: unknown } | null;
    if (data?.type !== ACTIVATED_MESSAGE || typeof data.buildId !== 'string') return;
    setUpdateReady(data.buildId !== build);
  });

  const register = async () => {
    let registration: Registration | undefined;
    try {
      registration = await container.register(SERVICE_WORKER_PATH);
    } catch {
      return; // No offline play this visit (private mode, an old browser).
    }
    // Undefined where a browser test blocks workers.
    if (!registration) return;
    const active = registration;
    // Players leave a tab open for days: coming back to it looks for a new build.
    let checkedAt = now();
    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState !== 'visible' || now() - checkedAt < UPDATE_CHECK_MS) return;
      checkedAt = now();
      active.update().catch(() => undefined);
    });
  };
  // After the page has loaded, so caching the build never slows the first paint.
  if (doc.readyState === 'complete') register();
  else win.addEventListener('load', () => { register(); }, { once: true });
}
