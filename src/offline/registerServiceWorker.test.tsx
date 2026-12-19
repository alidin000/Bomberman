import { vi } from 'vitest';
import React from 'react';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  UPDATE_CHECK_MS, WorkerContainer, dismissUpdateReady, registerServiceWorker,
} from './registerServiceWorker';
import { ACTIVATED_MESSAGE } from './serviceWorker';
import { UpdateReadyNote } from '../view/UpdateNote/UpdateReadyNote';
import { OfflineNote } from '../view/OnlineScreen/OfflineNote';

function fakeContainer() {
  let onMessage: ((event: MessageEvent) => void) | null = null;
  const update = vi.fn(async () => undefined);
  const unregister = vi.fn(async () => true);
  const register = vi.fn(async () => ({ update }));
  const container: WorkerContainer = {
    register,
    getRegistrations: async () => [{ unregister }],
    addEventListener: (_type, listener) => {
      onMessage = listener;
    },
  };
  const activated = (buildId: string) => act(() => {
    onMessage?.(new MessageEvent('message', { data: { type: ACTIVATED_MESSAGE, buildId } }));
  });
  return {
    container, register, update, unregister, activated,
  };
}

function setBuildMeta(buildId: string | null) {
  document.head.querySelectorAll('meta[name="app-build"]').forEach((meta) => meta.remove());
  if (!buildId) return;
  const meta = document.createElement('meta');
  meta.name = 'app-build';
  meta.content = buildId;
  document.head.append(meta);
}

const flush = () => act(async () => { await Promise.resolve(); });

function showNote(path = '/', reload = vi.fn()) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <UpdateReadyNote reload={reload} />
    </MemoryRouter>
  );
  return reload;
}

describe('offline play: the service worker on the page', () => {
  afterEach(() => {
    setBuildMeta(null);
    act(() => dismissUpdateReady());
  });

  it('runs no worker off a production build, and drops one a build left behind', async () => {
    const worker = fakeContainer();
    registerServiceWorker({ container: worker.container });
    await flush();
    expect(worker.register).not.toHaveBeenCalled();
    expect(worker.unregister).toHaveBeenCalled();
  });

  it('offers a reload once a newer build takes over, and not for its own build', async () => {
    setBuildMeta('b1');
    const worker = fakeContainer();
    registerServiceWorker({ container: worker.container });
    await flush();
    expect(worker.register).toHaveBeenCalledWith('/sw.js');
    const reload = showNote();

    // The first visit's install announces the page's own build: nothing to do.
    worker.activated('b1');
    expect(screen.queryByRole('status', { name: 'update ready' })).toBeNull();

    worker.activated('b2');
    expect(screen.getByRole('status', { name: 'update ready' })).toHaveTextContent('Update ready');
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByRole('status', { name: 'update ready' })).toBeNull();
  });

  it('keeps the note out of a match until the player is back in the menus', async () => {
    setBuildMeta('b1');
    const worker = fakeContainer();
    registerServiceWorker({ container: worker.container });
    await flush();
    worker.activated('b2');
    showNote('/game/2/3/map1');
    expect(screen.queryByRole('status', { name: 'update ready' })).toBeNull();
  });

  it('looks for a new build when the player comes back to a tab left open', async () => {
    setBuildMeta('b1');
    let now = 0;
    const worker = fakeContainer();
    registerServiceWorker({ container: worker.container, now: () => now });
    await flush();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    const returnToTab = () => document.dispatchEvent(new Event('visibilitychange'));

    now = UPDATE_CHECK_MS / 2;
    returnToTab();
    expect(worker.update).not.toHaveBeenCalled();
    now = UPDATE_CHECK_MS + 1;
    returnToTab();
    expect(worker.update).toHaveBeenCalledTimes(1);
    delete (document as { visibilityState?: string }).visibilityState;
  });
});

describe('the online lobby with no network', () => {
  afterEach(() => {
    delete (navigator as { onLine?: boolean }).onLine;
  });

  it('says online rooms need a connection and what still plays', () => {
    render(<OfflineNote />);
    expect(screen.queryByText('You are offline')).toBeNull();

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    act(() => { window.dispatchEvent(new Event('offline')); });
    expect(screen.getByRole('status', { name: 'You are offline' }))
      .toHaveTextContent(/need an internet connection.*campaign, Local Arena/);

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    act(() => { window.dispatchEvent(new Event('online')); });
    expect(screen.queryByText('You are offline')).toBeNull();
  });
});
