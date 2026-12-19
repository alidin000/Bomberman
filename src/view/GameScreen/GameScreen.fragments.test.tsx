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
import { loadStoryProgress, recordCampaignDiscoveries } from '../../story/progress';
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

// The mission in play: these secrets found, and these objectives complete.
function found(secrets: string[], complete: string[] = []): GameEngineState {
  return {
    ...mission,
    roundStartTicksRemaining: 0,
    tick: mission.tick + secrets.length + complete.length + 1,
    campaign: {
      ...mission.campaign!,
      discoveredSecrets: secrets,
      objectives: mission.campaign!.objectives.map((objective) => (
        complete.includes(objective.kind) ? { ...objective, status: 'complete' as const } : objective
      )),
    },
  };
}

// Four of Itachi's five, found on earlier attempts.
function savedFour(): void {
  recordCampaignDiscoveries(
    'hiddenMist',
    ['hiddenMist-archive-fragment', 'hiddenMist-zetsu-burrow'],
    ['hiddenMist-fragment-event', 'hiddenMist-fragment-request']
  );
}

describe('GameScreen: a village\'s last fragment found mid-mission', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('shinobiControlsGuideSeen', 'true');
    currentState = found([]);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('unlocks the shinobi at the fifth, the mini-boss, and shows their plate for a few seconds', () => {
    savedFour();
    const { rerender } = render(screenTree());
    expect(screen.queryByText('Itachi unlocked')).not.toBeInTheDocument();

    currentState = found([], ['miniBoss']);
    rerender(screenTree());

    expect(loadStoryProgress().unlockedCharacters).toContain('itachi');
    expect(loadStoryProgress().foundFragments).toContain('hiddenMist-fragment-mini-boss');
    expect(screen.getByText('Itachi unlocked')).toBeInTheDocument();
    expect(screen.getByText('All 5 character fragments found in Hidden Mist')).toBeInTheDocument();
    expect(screen.getAllByRole('status').map((node) => node.textContent))
      .toContain('Itachi unlocked. All 5 character fragments found in Hidden Mist.');

    act(() => {
      vi.advanceTimersByTime(FRAGMENT_UNLOCK_BEAT_MS);
    });
    expect(screen.queryByText('Itachi unlocked')).not.toBeInTheDocument();
  });

  it('saves a fragment short of five with no plate, and shows nothing for other secrets', () => {
    const { rerender } = render(screenTree());
    currentState = found(['hiddenMist-scroll-cache', 'hiddenMist-archive-fragment'], ['defense']);
    rerender(screenTree());

    const progress = loadStoryProgress();
    expect(progress.discoveredSecrets).toEqual(['hiddenMist-scroll-cache', 'hiddenMist-archive-fragment']);
    expect(progress.foundFragments).toEqual(['hiddenMist-archive-fragment', 'hiddenMist-fragment-event']);
    expect(progress.unlockedCharacters).toEqual(['deidara']);
    expect(screen.queryByText(/unlocked$/)).not.toBeInTheDocument();
  });
});
