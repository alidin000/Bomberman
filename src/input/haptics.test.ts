import { vi } from 'vitest';
import {
  HAPTIC_PATTERNS, HapticsDriver, hapticsAvailable, playHaptic, setHapticsDriver,
} from './haptics';

type TestNavigator = Navigator & { userActivation?: { hasBeenActive: boolean } };

function giveVibrate() {
  const vibrate = vi.fn(() => true);
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
  return vibrate;
}

describe('haptics', () => {
  afterEach(() => {
    delete (navigator as { vibrate?: unknown }).vibrate;
    delete (navigator as TestNavigator).userActivation;
    setHapticsDriver(null);
  });

  it('vibrates through navigator.vibrate where the browser has it', () => {
    const vibrate = giveVibrate();
    setHapticsDriver(null);
    expect(hapticsAvailable()).toBe(true);
    expect(playHaptic('knockout', 1000)).toBe(true);
    expect(vibrate).toHaveBeenCalledWith(HAPTIC_PATTERNS.knockout);
  });

  it('is unavailable, and silent, where there is no vibration (every iOS browser)', () => {
    expect(hapticsAvailable()).toBe(false);
    expect(playHaptic('bomb', 1000)).toBe(false);
  });

  it('waits for the first tap, as Chrome does, instead of having the call refused', () => {
    const vibrate = giveVibrate();
    Object.defineProperty(navigator, 'userActivation', {
      configurable: true, value: { hasBeenActive: false },
    });
    playHaptic('bomb', 1000);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('never cuts a stronger buzz short with a weaker one, and plays on once it is over', () => {
    const vibrate = giveVibrate();
    playHaptic('hit', 1000);
    expect(playHaptic('bomb', 1010)).toBe(false);
    // As strong or stronger always plays.
    expect(playHaptic('knockout', 1020)).toBe(true);
    expect(playHaptic('bomb', 5000)).toBe(true);
    expect(vibrate).toHaveBeenCalledTimes(3);
  });

  it('hands every cue to a native driver an app build installs', () => {
    giveVibrate();
    const play = vi.fn();
    const native: HapticsDriver = { available: () => true, play };
    setHapticsDriver(native);
    playHaptic('pickup', 1000);
    expect(play).toHaveBeenCalledWith('pickup', HAPTIC_PATTERNS.pickup);
    expect(navigator.vibrate).not.toHaveBeenCalled();
  });
});
