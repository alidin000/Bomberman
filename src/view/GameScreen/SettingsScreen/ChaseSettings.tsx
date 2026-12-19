import React from 'react';
import styled from '@emotion/styled';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import { CHASE_CONTROLS, ChaseControls } from '../../../input/chaseSteering';
import { space, textStyles } from '../../../theme/tokens';
import { GamePreferences } from '../gamePreferences';
import { OptionRow } from './SettingsScreen.styles';

const LABELS: Record<ChaseControls, string> = {
  lazy: 'Lazy follow',
  manual: 'Manual camera',
};

/** What each choice does, under the buttons (input/chaseSteering.ts). */
export const CHASE_CONTROLS_HINTS: Record<ChaseControls, string> = {
  lazy: 'The camera turns to the way you walk once you keep going. '
    + 'Taps and short dodges leave it be. Keys follow the camera.',
  manual: 'The camera turns only when you turn it: Q and E, a pad\'s shoulder buttons, '
    + 'or a sideways swipe. Keys follow the camera.',
};

const Hint = styled.p({
  ...textStyles.body6,
  margin: `0 0 ${space[75]}px`,
  color: 'var(--ink-2)',
});

/**
 * Settings → Chase controls, under the Chase camera switch and only while
 * it is on: when the camera turns.
 */
export function ChaseSettings({
  preferences,
  onPreferencesChange,
}: {
  preferences: GamePreferences;
  onPreferencesChange: (next: GamePreferences) => void;
}) {
  if (preferences.cameraView !== 'chase') return null;
  return (
    <>
      <OptionRow>
        <span id="chase-controls-label">Chase controls</span>
        <ToggleButtonGroup
          exclusive
          value={preferences.chaseControls}
          aria-labelledby="chase-controls-label"
          aria-describedby="chase-controls-hint"
          onChange={(_, value: ChaseControls | null) => value && onPreferencesChange({
            ...preferences,
            chaseControls: value,
          })}
        >
          {CHASE_CONTROLS.map((controls) => (
            <ToggleButton key={controls} value={controls}>
              {LABELS[controls]}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </OptionRow>
      <Hint id="chase-controls-hint">{CHASE_CONTROLS_HINTS[preferences.chaseControls]}</Hint>
    </>
  );
}
