// Short vibrations for what happens to the player's own fighter. Every buzz
// goes through `playHaptic`, and the device is reached through one driver:
// the web's navigator.vibrate by default (Android browsers; no iOS browser
// has it). An app build swaps in its native haptics once at start-up, for
// example Capacitor's Haptics plugin:
//
//   setHapticsDriver({
//     available: () => true,
//     play: (cue) => Haptics.impact({
//       style: cue === 'knockout' ? ImpactStyle.Heavy : ImpactStyle.Light,
//     }),
//   });
//
// Vibration is never the only cue: each one has a sound, a caption or a
// pose on screen as well.

/** What the player felt: a control press, or an event in the match. */
export type HapticCue = 'press' | 'bomb' | 'pickup' | 'blast' | 'hit' | 'knockout';

/** A vibration in ms, or on/off/on... ms, as navigator.vibrate takes it. */
export type HapticPattern = number | readonly number[];

export const HAPTIC_PATTERNS: Record<HapticCue, HapticPattern> = {
  press: 10,
  bomb: 15,
  pickup: [12, 40, 12],
  blast: 30,
  hit: [50, 40, 50],
  knockout: [120, 60, 200],
};

// A stronger cue is never cut short by a weaker one that lands while it
// plays (a blast's buzz under a knockout's).
const STRENGTH: Record<HapticCue, number> = {
  press: 0, bomb: 1, pickup: 1, blast: 2, hit: 3, knockout: 4,
};

export type HapticsDriver = {
  /** Whether this device can vibrate at all. */
  available: () => boolean;
  /** Plays one cue; `pattern` is its web vibration, which a native driver may ignore. */
  play: (cue: HapticCue, pattern: HapticPattern) => void;
};

type ActivationNavigator = Navigator & { userActivation?: { hasBeenActive: boolean } };

/** navigator.vibrate, where the browser has it. */
export const webVibration: HapticsDriver = {
  available: () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function',
  play: (_cue, pattern) => {
    // Chrome refuses (and logs it) before the first tap on the page.
    if ((navigator as ActivationNavigator).userActivation?.hasBeenActive === false) return;
    try {
      navigator.vibrate(pattern as number | number[]);
    } catch {
      // A refused vibration changes nothing: the other cues still play.
    }
  },
};

let driver: HapticsDriver = webVibration;
let playing = { until: 0, strength: -1 };

/** Swaps the device driver (an app build's native haptics); null goes back to the web's. */
export function setHapticsDriver(next: HapticsDriver | null): void {
  driver = next ?? webVibration;
  playing = { until: 0, strength: -1 };
}

/** Whether a vibration can be felt here at all (Settings hides its switches when not). */
export function hapticsAvailable(): boolean {
  return driver.available();
}

function lengthMs(pattern: HapticPattern): number {
  return typeof pattern === 'number' ? pattern : pattern.reduce((sum, part) => sum + part, 0);
}

/**
 * Plays `cue` unless a stronger one is still playing. Returns whether it
 * played. Callers check the player's switches first.
 */
export function playHaptic(cue: HapticCue, now: number = Date.now()): boolean {
  if (!driver.available()) return false;
  if (now < playing.until && STRENGTH[cue] < playing.strength) return false;
  const pattern = HAPTIC_PATTERNS[cue];
  playing = { until: now + lengthMs(pattern), strength: STRENGTH[cue] };
  driver.play(cue, pattern);
  return true;
}
