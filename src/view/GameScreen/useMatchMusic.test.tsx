import { vi } from 'vitest';
import { act, fireEvent, renderHook } from '@testing-library/react';
import { createEngineStore } from '../../hooks/engineStore';
import { createInitialState } from '../../engine/initialState';
import { parseMapRows } from '../../engine/mapLoader';
import { defaultMap } from '../../constants/contants';
import { DEFAULT_GAME_PREFERENCES } from './gamePreferences';
import { useMatchMusic } from './useMatchMusic';

const player = vi.hoisted(() => ({
  unlock: vi.fn(),
  play: vi.fn(),
  playTrack: vi.fn(),
  stop: vi.fn(),
  setVolume: vi.fn(),
  setIntense: vi.fn(),
  dip: vi.fn(),
  suspend: vi.fn(),
  resume: vi.fn(),
}));
vi.mock('../../audio/music/musicPlayer', () => ({ musicPlayer: player }));
vi.mock('../../audio/music/tracks', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../audio/music/tracks')>(),
  loadTracks: () => Promise.resolve({}),
}));

const live = createInitialState({
  numPlayers: 2,
  totalRounds: 1,
  selectedMap: 'map1',
  map: parseMapRows(defaultMap),
});

function setVisibility(state: 'visible' | 'hidden') {
  act(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

async function playMusic() {
  const store = createEngineStore();
  store.publish(live);
  renderHook(() => useMatchMusic(store, DEFAULT_GAME_PREFERENCES));
  // The track list loads, then the theme starts.
  await act(async () => undefined);
  expect(player.play).toHaveBeenCalled();
  return store;
}

describe('match music in the background', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => setVisibility('visible'));

  it('stops in the background and plays on when a running match comes back', async () => {
    await playMusic();
    setVisibility('hidden');
    expect(player.suspend).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    expect(player.resume).toHaveBeenCalledTimes(1);
  });

  it('stays quiet under the pause menu a local match comes back to, until Resume', async () => {
    const store = await playMusic();
    setVisibility('hidden');
    // GameScreen pauses the match while it is hidden.
    act(() => store.publish({ ...live, paused: true }));
    setVisibility('visible');
    expect(player.resume).not.toHaveBeenCalled();

    // A tap on the pause menu unlocks audio but must not start the music.
    player.suspend.mockClear();
    fireEvent.pointerDown(window);
    expect(player.unlock).toHaveBeenCalled();
    expect(player.suspend).toHaveBeenCalled();

    act(() => store.publish({ ...live, paused: false }));
    expect(player.resume).toHaveBeenCalledTimes(1);
  });
});
