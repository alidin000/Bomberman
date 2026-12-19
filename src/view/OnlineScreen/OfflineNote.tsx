import React from 'react';
import { useOnline } from '../../offline/useOnline';
import { OnlineError } from './OnlineScreen.styles';

/**
 * With no network, says so before the player tries to open a room, and
 * points at what still plays: everything but online rooms runs from the
 * copy of the game the device keeps (offline/serviceWorker.ts).
 */
export function OfflineNote() {
  const online = useOnline();
  if (online) return null;
  return (
    <OnlineError role="status" aria-labelledby="online-offline-title">
      <h2 id="online-offline-title">You are offline</h2>
      <p>
        Online rooms need an internet connection. The campaign, Local Arena, Training Dojo,
        the daily challenge and your replays still play offline from the main menu.
      </p>
    </OnlineError>
  );
}
