import React from 'react';
import styled from '@emotion/styled';
import { Slider } from '@mui/material';
import { useTouchMode } from '../../../input/touchMode';
import { space, textStyles } from '../../../theme/tokens';
import { GamePreferences } from '../gamePreferences';
import { PreferenceSlider } from './SettingsScreen.styles';

/** How the chase camera is turned and brought back, for this device (input/chaseLook.ts). */
export const CHASE_LOOK_HINTS = {
  mouse: 'Follows you. Click the arena and move the mouse to look; R puts it back behind you.',
  touch: 'Follows you. Drag across the arena to look; Behind puts it back behind you.',
} as const;

const Hint = styled.p({
  ...textStyles.body6,
  margin: `0 0 ${space[75]}px`,
  color: 'var(--ink-2)',
});

/**
 * Settings under the Chase camera switch, only while it is on: how it is
 * turned, and how fast free look turns.
 */
export function ChaseSettings({
  preferences,
  onPreferencesChange,
}: {
  preferences: GamePreferences;
  onPreferencesChange: (next: GamePreferences) => void;
}) {
  const touch = useTouchMode();
  if (preferences.cameraView !== 'chase') return null;
  return (
    <>
      <Hint id="chase-look-hint">{touch ? CHASE_LOOK_HINTS.touch : CHASE_LOOK_HINTS.mouse}</Hint>
      <PreferenceSlider>
        <span>
          Look speed
          <strong>{`${preferences.chaseLookSpeed}%`}</strong>
        </span>
        <Slider
          aria-label="look speed"
          slotProps={{ input: { 'aria-describedby': 'chase-look-hint' } }}
          min={50}
          max={200}
          step={10}
          value={preferences.chaseLookSpeed}
          valueLabelDisplay="auto"
          valueLabelFormat={(value) => `${value}%`}
          onChange={(_, value) => onPreferencesChange({
            ...preferences,
            chaseLookSpeed: value as number,
          })}
        />
      </PreferenceSlider>
    </>
  );
}
