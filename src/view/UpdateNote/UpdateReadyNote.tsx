import React from 'react';
import { useLocation } from 'react-router-dom';
import { Button } from '@mui/material';
import { dismissUpdateReady, useUpdateReady } from '../../offline/registerServiceWorker';
import { UpdateNote } from './UpdateReadyNote.styles';

// A reload ends a match, so during one the note waits for the menus.
const MATCH_ROUTE = /^\/(game\/|online\/[^/]+\/play|dojo\/[^/]+|daily\/play)/;

type UpdateReadyNoteProps = {
  // eslint-disable-next-line react/require-default-props -- the page reload outside tests
  reload?: () => void;
};

/** "Update ready": a newer build took over while this page runs an older one. */
export function UpdateReadyNote({ reload = () => window.location.reload() }: UpdateReadyNoteProps) {
  const ready = useUpdateReady();
  const { pathname } = useLocation();
  if (!ready || MATCH_ROUTE.test(pathname)) return null;
  return (
    <UpdateNote role="status" aria-label="update ready">
      <span>Update ready</span>
      <Button size="small" variant="contained" onClick={reload}>Reload</Button>
      <Button size="small" color="inherit" onClick={dismissUpdateReady}>Later</Button>
    </UpdateNote>
  );
}
