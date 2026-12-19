import { vi } from 'vitest';
import { subscribeAppBackground } from './appLifecycle';

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('the app going to the background', () => {
  afterEach(() => setVisibility('visible'));

  it('tells a hidden page and its return once each, however many events say so', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAppBackground(listener);

    setVisibility('hidden');
    // The page is put away too: still one background.
    window.dispatchEvent(new Event('pagehide'));
    expect(listener.mock.calls).toEqual([[true]]);

    setVisibility('visible');
    window.dispatchEvent(new Event('pageshow'));
    expect(listener.mock.calls).toEqual([[true], [false]]);

    unsubscribe();
    setVisibility('hidden');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("hears an app shell's pause and resume (Capacitor and Cordova fire them on the document)", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAppBackground(listener);
    document.dispatchEvent(new Event('pause'));
    document.dispatchEvent(new Event('resume'));
    expect(listener.mock.calls).toEqual([[true], [false]]);
    unsubscribe();
  });
});
