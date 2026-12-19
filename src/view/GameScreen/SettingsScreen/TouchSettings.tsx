import React, { useMemo } from 'react';
import styled from '@emotion/styled';
import {
  FormControlLabel, Switch, ToggleButton, ToggleButtonGroup,
} from '@mui/material';
import TouchAppIcon from '@mui/icons-material/TouchApp';
import { isTouchMode, useTouchMode } from '../../../input/touchMode';
import {
  DEFAULT_TOUCH_PREFERENCES,
  TOUCH_OPACITY_LEVELS,
  TOUCH_SIZES,
  TouchPreferences,
  setTouchPreferences,
  useTouchPreferences,
} from '../../../input/touchPreferences';
import { TOUCH_BOMB_PX, TouchSize } from '../../../input/touchLayout';
import { hapticsAvailable } from '../../../input/haptics';
import { PreferenceGrid, PreferenceSection, SettingsButton } from './SettingsScreen.styles';
import {
  PRESSED, radius, space, textStyles, transition,
} from '../../../theme/tokens';

const SIZE_LABELS: Record<TouchSize, string> = { small: 'Small', medium: 'Medium', large: 'Large' };

// The label column matches the sliders' (PreferenceSlider).
const OptionRow = styled.div({
  ...textStyles.body5,
  display: 'grid',
  gridTemplateColumns: '144px minmax(0, 1fr)',
  alignItems: 'center',
  gap: space[100],
  marginBottom: space[75],
  color: 'var(--ink-3)',
  '& .MuiToggleButtonGroup-root': { display: 'flex' },
  '& .MuiToggleButton-root': {
    ...textStyles.buttonSm,
    flex: '1 1 0',
    minHeight: 40,
    padding: `${space[50]}px ${space[75]}px`,
    color: 'var(--anime-ink)',
    borderColor: 'var(--anime-ink)',
    borderRadius: radius.none,
    transition: transition(['transform'], ['background-color', 'color']),
    '&:hover': { background: 'rgba(245,130,31,0.16)' },
    '&:active': PRESSED,
    '&.Mui-focusVisible': { outline: 'var(--focus-ring)', outlineOffset: 2, zIndex: 1 },
  },
  '& .MuiToggleButton-root.Mui-selected, & .MuiToggleButton-root.Mui-selected:hover': {
    color: 'var(--anime-paper-light)',
    background: 'var(--anime-teal)',
  },
  '@media (max-width: 420px)': { gridTemplateColumns: '1fr', gap: space[50] },
});

/** A touch screen, even while a keyboard is in use: the section stays findable. */
function touchCapable(): boolean {
  if (isTouchMode()) return true;
  if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) return true;
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(any-pointer: coarse)').matches === true;
  } catch {
    return false;
  }
}

/**
 * Settings → Touch Controls: size and opacity presets, a left-handed swap,
 * vibration where the device has it (match events and presses), a reset
 * (XAG 107: presets plus adjustable size and position), and the first
 * match's touch tips again. Saved for the next visit; the overlay and the
 * camera follow at once.
 */
export const TouchSettings = () => {
  const touchMode = useTouchMode();
  const capable = useMemo(touchCapable, [touchMode]);
  const preferences = useTouchPreferences();
  if (!touchMode && !capable) return null;
  const update = (patch: Partial<TouchPreferences>) => setTouchPreferences({
    ...preferences,
    ...patch,
  });
  return (
    <PreferenceSection aria-labelledby="touch-settings-title">
      <h3 id="touch-settings-title">
        <TouchAppIcon fontSize="small" />
        Touch Controls
      </h3>
      <OptionRow>
        <span id="touch-size-label">Button size</span>
        <ToggleButtonGroup
          exclusive
          value={preferences.size}
          aria-labelledby="touch-size-label"
          onChange={(_, value: TouchSize | null) => value && update({ size: value })}
        >
          {TOUCH_SIZES.map((size) => (
            <ToggleButton
              key={size}
              value={size}
              aria-label={`${SIZE_LABELS[size]} buttons, ${TOUCH_BOMB_PX[size]} pixel bomb`}
            >
              {SIZE_LABELS[size]}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </OptionRow>
      <OptionRow>
        <span id="touch-opacity-label">Opacity</span>
        <ToggleButtonGroup
          exclusive
          value={preferences.opacity}
          aria-labelledby="touch-opacity-label"
          onChange={(_, value: TouchPreferences['opacity'] | null) => value && update({ opacity: value })}
        >
          {TOUCH_OPACITY_LEVELS.map((level) => (
            <ToggleButton key={level} value={level} aria-label={`${level}% opacity`}>
              {`${level}%`}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </OptionRow>
      <PreferenceGrid>
        <FormControlLabel
          control={(
            <Switch
              checked={preferences.leftHanded}
              onChange={(event) => update({ leftHanded: event.target.checked })}
            />
          )}
          label="Left handed: pad on the right"
        />
        {hapticsAvailable() && (
          <FormControlLabel
            control={(
              <Switch
                checked={preferences.haptics}
                onChange={(event) => update({ haptics: event.target.checked })}
              />
            )}
            label="Vibrate on bombs, hits and pickups"
          />
        )}
        {hapticsAvailable() && (
          <FormControlLabel
            control={(
              <Switch
                checked={preferences.vibration}
                onChange={(event) => update({ vibration: event.target.checked })}
              />
            )}
            label="Vibrate on press"
          />
        )}
      </PreferenceGrid>
      <SettingsButton
        variant="outlined"
        sx={{ mt: 1, mr: 1 }}
        // The layout only: the match vibrations and the tips stay as they are.
        onClick={() => setTouchPreferences({
          ...DEFAULT_TOUCH_PREFERENCES,
          haptics: preferences.haptics,
          tipsSeen: preferences.tipsSeen,
        })}
      >
        Reset Touch Layout
      </SettingsButton>
      {/* The coach marks of the first touch match, once more. */}
      <SettingsButton
        variant="outlined"
        sx={{ mt: 1 }}
        disabled={!preferences.tipsSeen}
        onClick={() => update({ tipsSeen: false })}
      >
        {preferences.tipsSeen ? 'Show Touch Tips Again' : 'Touch Tips Will Show'}
      </SettingsButton>
    </PreferenceSection>
  );
};
