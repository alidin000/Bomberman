import React from 'react';
import {
  DialogContent, FormControlLabel, Slider, Switch
} from '@mui/material';
import AccessibilityNewIcon from '@mui/icons-material/AccessibilityNew';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import {
  ButtonContainer,
  PreferenceGrid,
  PreferenceSection,
  PreferenceSlider,
  SettingsButton,
  SettingsTitle,
  StyledSettingsDialog,
} from './SettingsScreen.styles';
import { SettingsScreenProps } from '../../../constants/props';
import { TouchSettings } from './TouchSettings';
import { ChaseSettings } from './ChaseSettings';

// `onClose` goes back to the pause menu they were opened from; `onResume`
// gives play back.
// eslint-disable-next-line react/require-default-props
type Props = SettingsScreenProps & { onResume?: () => void };

const SettingsScreen: React.FC<Props> = (
  {
    open,
    onClose,
    onResume,
    preferences,
    onPreferencesChange,
  }
) => (
  // Opened from the pause menu, which holds Restart, Modify Controls and
  // Quit: Resume alone leaves the settings themselves the room.
  <StyledSettingsDialog open={open} onClose={onClose} aria-labelledby="settings-dialog-title">
    <SettingsTitle id="settings-dialog-title">Match Command</SettingsTitle>
    <DialogContent>
      <ButtonContainer>
        <SettingsButton variant="contained" startIcon={<PlayArrowIcon />} onClick={onResume ?? onClose}>
          Resume Game
        </SettingsButton>
      </ButtonContainer>
      <PreferenceSection aria-labelledby="accessibility-settings-title">
        <h3 id="accessibility-settings-title">
          <AccessibilityNewIcon fontSize="small" />
          Accessibility & Feedback
        </h3>
        <PreferenceGrid>
          <FormControlLabel
            control={(
              <Switch
                checked={preferences.soundEnabled}
                onChange={(event) => onPreferencesChange({
                  ...preferences,
                  soundEnabled: event.target.checked,
                })}
              />
            )}
            label="Sound effects"
          />
          <FormControlLabel
            control={(
              <Switch
                checked={preferences.musicEnabled}
                disabled={!preferences.soundEnabled}
                onChange={(event) => onPreferencesChange({
                  ...preferences,
                  musicEnabled: event.target.checked,
                })}
              />
            )}
            label="Music"
          />
          <FormControlLabel
            control={(
              <Switch
                checked={preferences.captions}
                onChange={(event) => onPreferencesChange({
                  ...preferences,
                  captions: event.target.checked,
                })}
              />
            )}
            label="Sound captions"
          />
          <FormControlLabel
            control={(
              <Switch
                checked={preferences.reducedMotion}
                onChange={(event) => onPreferencesChange({
                  ...preferences,
                  reducedMotion: event.target.checked,
                })}
              />
            )}
            label="Reduce motion"
          />
          <FormControlLabel
            control={(
              <Switch
                checked={preferences.highContrast}
                onChange={(event) => onPreferencesChange({
                  ...preferences,
                  highContrast: event.target.checked,
                })}
              />
            )}
            label="High contrast"
          />
          <FormControlLabel
            control={(
              <Switch
                checked={preferences.scenery}
                onChange={(event) => onPreferencesChange({
                  ...preferences,
                  scenery: event.target.checked,
                })}
              />
            )}
            label="Stage scenery"
          />
          <FormControlLabel
            control={(
              <Switch
                checked={preferences.cameraView === 'chase'}
                onChange={(event) => onPreferencesChange({
                  ...preferences,
                  cameraView: event.target.checked ? 'chase' : 'overhead',
                })}
              />
            )}
            label="Chase camera"
          />
        </PreferenceGrid>
        <ChaseSettings preferences={preferences} onPreferencesChange={onPreferencesChange} />
        <PreferenceSlider>
          <span>
            Effects volume
            <strong>{`${preferences.effectsVolume}%`}</strong>
          </span>
          <Slider
            aria-label="effects volume"
            value={preferences.effectsVolume}
            valueLabelDisplay="auto"
            onChange={(_, value) => onPreferencesChange({
              ...preferences,
              effectsVolume: value as number,
            })}
          />
        </PreferenceSlider>
        <PreferenceSlider>
          <span>
            Music volume
            <strong>{preferences.musicEnabled ? `${preferences.musicVolume}%` : 'Off'}</strong>
          </span>
          <Slider
            aria-label="music volume"
            value={preferences.musicVolume}
            disabled={!preferences.musicEnabled || !preferences.soundEnabled}
            valueLabelDisplay="auto"
            onChange={(_, value) => onPreferencesChange({
              ...preferences,
              musicVolume: value as number,
            })}
          />
        </PreferenceSlider>
        <PreferenceSlider>
          <span>
            Screen shake
            <strong>{preferences.reducedMotion ? 'Off' : `${preferences.screenShake}%`}</strong>
          </span>
          <Slider
            aria-label="screen shake"
            value={preferences.screenShake}
            valueLabelDisplay="auto"
            disabled={preferences.reducedMotion}
            onChange={(_, value) => onPreferencesChange({
              ...preferences,
              screenShake: value as number,
            })}
          />
        </PreferenceSlider>
        <PreferenceSlider>
          <span>
            HUD size
            <strong>{`${preferences.hudScale}%`}</strong>
          </span>
          <Slider
            aria-label="HUD size"
            min={80}
            max={125}
            value={preferences.hudScale}
            valueLabelDisplay="auto"
            valueLabelFormat={(value) => `${value}%`}
            onChange={(_, value) => onPreferencesChange({
              ...preferences,
              hudScale: value as number,
            })}
          />
        </PreferenceSlider>
      </PreferenceSection>
      {/* Touch screens only. */}
      <TouchSettings />
    </DialogContent>
  </StyledSettingsDialog>
);

export default SettingsScreen;
