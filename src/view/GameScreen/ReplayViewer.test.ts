import { describe, expect, it } from 'vitest';
import { replayScenePreferences } from './ReplayViewer';
import { DEFAULT_GAME_PREFERENCES } from './gamePreferences';

describe('the chase camera in a replay', () => {
  it('follows lazily even when the player turns it by hand, since nobody steers a replay', () => {
    const manual = {
      ...DEFAULT_GAME_PREFERENCES,
      cameraView: 'chase' as const,
      chaseControls: 'manual' as const,
    };
    expect(replayScenePreferences(manual)).toEqual({ ...manual, chaseControls: 'lazy' });
    const lazy = { ...manual, chaseControls: 'lazy' as const };
    expect(replayScenePreferences(lazy)).toBe(lazy);
  });
});
