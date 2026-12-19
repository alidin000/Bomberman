import { useEffect, useRef } from 'react';

// When the app goes to the background: another app comes to the front, the
// phone locks, the home screen opens, or the tab is hidden. Browsers say so
// with `visibilitychange` (and `pagehide` when the page is put away whole);
// an app shell such as Capacitor or Cordova also fires `pause` and `resume`
// on the document. One listener hears them all, and only real changes.

export type AppBackgroundListener = (hidden: boolean) => void;

function isHidden(doc: Document): boolean {
  return doc.visibilityState === 'hidden';
}

/**
 * Calls `listener(true)` when the app goes to the background and
 * `listener(false)` when it comes back. Returns the unsubscribe.
 */
export function subscribeAppBackground(
  listener: AppBackgroundListener,
  doc: Document = document
): () => void {
  const win = doc.defaultView;
  let hidden = isHidden(doc);
  const tell = (next: boolean) => {
    if (next === hidden) return;
    hidden = next;
    listener(next);
  };
  const onVisibility = () => tell(isHidden(doc));
  const onHide = () => tell(true);
  const onShow = () => tell(isHidden(doc));
  // A native shell's resume comes before the WebView is visible again on
  // some platforms, so it counts as back whatever the page says.
  const onResume = () => tell(false);
  doc.addEventListener('visibilitychange', onVisibility);
  doc.addEventListener('pause', onHide);
  doc.addEventListener('resume', onResume);
  win?.addEventListener('pagehide', onHide);
  win?.addEventListener('pageshow', onShow);
  return () => {
    doc.removeEventListener('visibilitychange', onVisibility);
    doc.removeEventListener('pause', onHide);
    doc.removeEventListener('resume', onResume);
    win?.removeEventListener('pagehide', onHide);
    win?.removeEventListener('pageshow', onShow);
  };
}

/** `subscribeAppBackground` for a component; the latest `listener` is called. */
export function useAppBackground(listener: AppBackgroundListener): void {
  const listenerRef = useRef(listener);
  listenerRef.current = listener;
  useEffect(() => subscribeAppBackground((hidden) => listenerRef.current(hidden)), []);
}
