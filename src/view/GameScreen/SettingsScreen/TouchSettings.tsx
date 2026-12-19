import React, { useMemo } from 'react';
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
import {
  OptionRow, PreferenceGrid, PreferenceSection, SettingsButton,
} from './SettingsScreen.styles';

const SIZE_LABELS: Record<TouchSize, string> = { small: 'Small', medium: 'Medium', large: 'Large' };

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
