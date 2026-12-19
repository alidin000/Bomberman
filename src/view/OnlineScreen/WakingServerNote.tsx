import React, { useEffect, useState } from 'react';
import { WAKING_SERVER_MESSAGE } from './onlineCopy';

/** How long a first connection may take before the note explains why. */
export const WAKING_NOTE_DELAY_MS = 3000;

/**
 * A free-plan server that slept boots on the first request, which can take
 * up to a minute; a connection still opening after a few seconds says so.
 */
export function WakingServerNote({ connecting }: { connecting: boolean }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!connecting) return undefined;
    const timer = window.setTimeout(() => setSlow(true), WAKING_NOTE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [connecting]);
  return slow && connecting ? <span>{WAKING_SERVER_MESSAGE}</span> : null;
}
