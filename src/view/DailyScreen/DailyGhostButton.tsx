import React from 'react';
import { Button } from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';

export const DAILY_GHOST_LABEL = 'Ghost of today\'s best';

type DailyGhostButtonProps = {
  shown: boolean;
  onToggle: () => void;
};

/**
 * Turns the ghost of the day's best run on or off for the next try. A
 * toggle: its name stays, and aria-pressed says whether it is on.
 */
export function DailyGhostButton({ shown, onToggle }: DailyGhostButtonProps) {
  return (
    <Button
      variant="outlined"
      aria-pressed={shown}
      startIcon={shown ? <VisibilityIcon /> : <VisibilityOffIcon />}
      onClick={onToggle}
    >
      {DAILY_GHOST_LABEL}
      {/* Seen, not read: aria-pressed already says it. */}
      <span aria-hidden="true">{shown ? ' · On' : ' · Off'}</span>
    </Button>
  );
}
