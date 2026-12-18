import { vi } from 'vitest';
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme/InstructionsTheme';
import { GameScreen } from './GameScreen';
import { createInitialState } from '../../engine/initialState';
import { parseMapRows } from '../../engine/mapLoader';
import { defaultMap } from '../../constants/contants';
import { GameEngineState } from '../../engine/types';
import { loadStoryProgress } from '../../story/progress';
import { FRAGMENT_UNLOCK_BEAT_MS } from './FragmentUnlockBeat';

vi.mock('./GameScene3D', () => ({
  GameScene3D: () => <div data-testid="game-scene-3d" />,
}));

const mission = createInitialState({
  mode: 'solo',
  numPlayers: 1,
  totalRounds: 1,
  selectedMap: 'hiddenMist',
  stageId: 'hiddenMist',
  selectedCharacters: ['deidara'],
  map: parseMapRows(defaultMap),
});
let currentState: GameEngineState = mission;

vi.mock('../../hooks/useGameEngine', async () => {
  const { testEngineStore } = await import('../../hooks/engineStore.testutil');
  const engine = testEngineStore(() => currentState);
  return {
    useGameEngineStore: () => {
      engine.usePublish();
      return {
        store: engine.store,
        dispatch: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        restart: vi.fn(),
        dismissDialog: vi.fn(),
      };
    },
  };
});

const screenTree = () => (
  <MemoryRouter initialEntries={['/game/1/1/hiddenMist']}>
    <ThemeProvider theme={theme}>
      <GameScreen />
    </ThemeProvider>
  </MemoryRouter>
);

// The mission in play, with these secrets found so far.
function found(secrets: string[]): GameEngineState {
  return {
    ...mission,
    roundStartTicksRemaining: 0,
    tick: mission.tick + secrets.length + 1,
    campaign: { ...mission.campaign!, discoveredSecrets: secrets },
  };
}

describe('GameScreen: a shinobi\'s last fragment found mid-mission', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('shinobiControlsGuideSeen', 'true');
    currentState = found([]);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('unlocks them at once and shows their plate for a few seconds', () => {
    const { rerender } = render(screenTree());
    expect(screen.queryByText('Itachi unlocked')).not.toBeInTheDocument();

    currentState = found(['hiddenMist-archive-fragment']);
    rerender(screenTree());

    expect(loadStoryProgress().unlockedCharacters).toContain('itachi');
    expect(screen.getByText('Itachi unlocked')).toBeInTheDocument();
    expect(screen.getByText('Character fragment found in Hidden Mist')).toBeInTheDocument();
    expect(screen.getAllByRole('status').map((node) => node.textContent))
      .toContain('Itachi unlocked. Character fragment found in Hidden Mist.');

    act(() => {
      vi.advanceTimersByTime(FRAGMENT_UNLOCK_BEAT_MS);
    });
    expect(screen.queryByText('Itachi unlocked')).not.toBeInTheDocument();
  });

  it('shows nothing for a secret that unlocks no one', () => {
    const { rerender } = render(screenTree());
    currentState = found(['hiddenMist-scroll-cache']);
    rerender(screenTree());

    expect(loadStoryProgress().discoveredSecrets).toEqual(['hiddenMist-scroll-cache']);
    expect(loadStoryProgress().unlockedCharacters).toEqual(['deidara']);
    expect(screen.queryByText(/unlocked$/)).not.toBeInTheDocument();
  });
});
