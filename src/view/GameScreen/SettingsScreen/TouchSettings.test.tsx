import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SettingsScreen from './SettingsScreen';
import { DEFAULT_GAME_PREFERENCES } from '../gamePreferences';
import { setTouchMode } from '../../../input/touchMode';
import {
  TOUCH_PREFERENCES_KEY, loadTouchPreferences, reloadTouchPreferences,
} from '../../../input/touchPreferences';
import { createEngineStore } from '../../../hooks/engineStore';
import { TouchControls } from '../TouchControls';

const KEYS = ['w', 'a', 's', 'd', '2', '1', '3', '4'];

function openSettings() {
  return render(
    <MemoryRouter>
      <SettingsScreen
        open
        onClose={() => undefined}
        onRestart={() => undefined}
        onModifyControls={() => undefined}
        preferences={DEFAULT_GAME_PREFERENCES}
        onPreferencesChange={() => undefined}
      />
    </MemoryRouter>
  );
}

describe('Settings → Touch Controls', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadTouchPreferences();
    setTouchMode(true);
  });
  afterEach(() => setTouchMode(false));

  it('saves the size, opacity and side, and the next visit draws the controls that way', () => {
    const view = openSettings();
    fireEvent.click(screen.getByRole('button', { name: /large buttons/i }));
    fireEvent.click(screen.getByRole('button', { name: '100% opacity' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /left handed/i }));
    expect(JSON.parse(localStorage.getItem(TOUCH_PREFERENCES_KEY) as string)).toMatchObject({
      size: 'large', opacity: 100, leftHanded: true,
    });
    view.unmount();

    // A new visit reads them back from storage.
    reloadTouchPreferences();
    expect(loadTouchPreferences()).toMatchObject({ size: 'large', opacity: 100, leftHanded: true });
    openSettings();
    expect(screen.getByRole('button', { name: /large buttons/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('checkbox', { name: /left handed/i })).toBeChecked();

    const { container } = render(
      <TouchControls store={createEngineStore()} slot={0} keys={KEYS} enabled />
    );
    const layer = container.querySelector('[data-touch-controls]') as HTMLElement;
    const bomb = container.querySelector('[data-touch-button="bomb"]') as HTMLElement;
    const pad = container.querySelector('[data-touch-pad]') as HTMLElement;
    expect(bomb.style.width).toBe('112px');
    expect(layer.style.getPropertyValue('--touch-rest')).toBe('1');
    // Left-handed: the bomb on the left half, the pad zone on the right.
    expect(parseFloat(bomb.style.left)).toBeLessThan(window.innerWidth / 2);
    expect(parseFloat(pad.style.left)).toBeGreaterThan(0);
  });

  it('puts every layout option back with Reset Touch Layout, keeping vibrations and seen tips', () => {
    localStorage.setItem(TOUCH_PREFERENCES_KEY, JSON.stringify({ haptics: false, tipsSeen: true }));
    reloadTouchPreferences();
    openSettings();
    fireEvent.click(screen.getByRole('button', { name: /small buttons/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset Touch Layout' }));
    expect(loadTouchPreferences()).toEqual({
      size: 'medium',
      opacity: 60,
      leftHanded: false,
      vibration: false,
      haptics: false,
      tipsSeen: true,
    });
    expect(screen.getByRole('button', { name: /medium buttons/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('offers the vibration switches only where the device can vibrate', () => {
    openSettings();
    expect(screen.queryByRole('checkbox', { name: /vibrate/i })).toBeNull();
  });

  it('has match vibrations on by default on a touch screen, and keeps them off once turned off', () => {
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
    try {
      reloadTouchPreferences();
      openSettings();
      const haptics = screen.getByRole('checkbox', { name: /vibrate on bombs, hits and pickups/i });
      expect(haptics).toBeChecked();
      fireEvent.click(haptics);
      expect(haptics).not.toBeChecked();
      reloadTouchPreferences();
      expect(loadTouchPreferences().haptics).toBe(false);
    } finally {
      delete (navigator as { vibrate?: unknown }).vibrate;
      delete (navigator as { maxTouchPoints?: unknown }).maxTouchPoints;
    }
  });

  it('leaves the section out on a screen with no touch at all', () => {
    setTouchMode(false);
    openSettings();
    expect(screen.queryByRole('region', { name: /touch controls/i })).toBeNull();
    expect(screen.queryByText('Touch Controls')).toBeNull();
  });
});
