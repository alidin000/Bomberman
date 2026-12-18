import { vi, type Mock } from 'vitest';
import React from 'react';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';
import { MemoryRouter, NavigateFunction, useNavigate } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme/InstructionsTheme';
import {
  createDailyChallenge,
  createDailyConfig,
  dailyObjectiveTitle,
} from '../../content/dailyChallenge';
import { createInitialState } from '../../engine/initialState';
import { getChallengeScore } from '../../engine/challenge';
import { GameEngineState } from '../../engine/types';
import { loadDailyBest, recordDailyAttempt } from '../../story/dailyProgress';
import { createEngineStore } from '../../hooks/engineStore';
import { DailyChallengeCard } from './DailyChallengeCard';
import { DailyScreen } from './DailyScreen';
import { DailyDebrief, createDailyRunRecorder } from './DailyDebrief';
import { DailyBand, selectDailyBand } from './DailyBand';
import { DAILY_LOCAL_NOTE } from './dailyCopy';

vi.mock('react-router-dom', async () => {
  const originalModule = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...originalModule, useNavigate: vi.fn() };
});

let mockNavigate: Mock<NavigateFunction>;

function show(element: React.ReactElement) {
  return render(
    <MemoryRouter>
      <ThemeProvider theme={theme}>{element}</ThemeProvider>
    </MemoryRouter>
  );
}

// 18 December 2026, late in the UTC day: still the 18th whatever the
// machine's time zone.
const TODAY = '2026-12-18';
const clock = () => new Date('2026-12-18T23:30:00Z');
const today = createDailyChallenge(TODAY);
const heading = `${dailyObjectiveTitle(today.setup.objective.kind)} in ${today.arena.name}`;

function startState(): GameEngineState {
  return createInitialState(createDailyConfig(today));
}

function endedState(result: 'cleared' | 'failed', defeated = 2): GameEngineState {
  const state = startState();
  const challenge = state.challenge!;
  return {
    ...state,
    tick: challenge.startTick + 1200,
    phase: 'game_over',
    resultMessage: result === 'cleared' ? 'Challenge cleared.' : 'Time is up. Challenge failed.',
    challenge: {
      ...challenge, defeated, result, endTick: challenge.startTick + 1200,
    },
  };
}

describe('Daily challenge screens', () => {
  beforeEach(() => {
    localStorage.clear();
    mockNavigate = vi.fn();
    (useNavigate as Mock).mockReturnValue(mockNavigate);
  });

  it('shows the injected day\'s challenge on the Mission Deck card and opens it', () => {
    show(<DailyChallengeCard now={clock} />);
    const card = screen.getByRole('region', { name: heading });
    expect(card).toHaveTextContent('Daily Challenge · Friday 18 December 2026');
    expect(card).toHaveTextContent('Today\'s best: Not played yet');

    fireEvent.click(within(card).getByRole('button', { name: /today's challenge/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/daily');
  });

  it('shows this device\'s best for the day on the card and the brief', () => {
    recordDailyAttempt(TODAY, { score: 1230, cleared: true, timeMs: 102000 });
    recordDailyAttempt(TODAY, { score: 400, cleared: false, timeMs: 30000 });
    const card = show(<DailyChallengeCard now={clock} />);
    expect(screen.getByRole('region', { name: heading }))
      .toHaveTextContent('Today\'s best: 1,230 points · cleared in 1:42 · 2 tries');
    card.unmount();

    // Yesterday's result is history, not today's best.
    recordDailyAttempt('2026-12-17', { score: 640, cleared: false, timeMs: 90000 });
    show(<DailyScreen now={clock} />);
    expect(screen.getByRole('region', { name: heading }))
      .toHaveTextContent('Today\'s best: 1,230 points · cleared in 1:42 · 2 tries');
    const history = screen.getByRole('region', { name: 'Earlier days' });
    expect(history).toHaveTextContent('Thursday 17 December 2026');
    expect(history).toHaveTextContent('640 · not cleared');
  });

  it('briefs the whole challenge before it starts and says scores stay local', () => {
    show(<DailyScreen now={clock} />);
    const brief = screen.getByRole('region', { name: heading });
    expect(brief).toHaveTextContent('Friday 18 December 2026');
    expect(brief).toHaveTextContent('Objective');
    expect(brief).toHaveTextContent('Shinobi');
    expect(brief).toHaveTextContent('Arena rule');
    expect(brief).toHaveTextContent('Time limit');
    expect(screen.getByText(DAILY_LOCAL_NOTE)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Earlier days' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Start challenge' }));
    expect(mockNavigate).toHaveBeenCalledWith('/daily/play');
    fireEvent.click(screen.getByRole('button', { name: 'Mission Deck' }));
    expect(mockNavigate).toHaveBeenCalledWith('/config');
  });

  it('shows the next day\'s challenge once the UTC date turns', () => {
    show(<DailyScreen now={() => new Date('2026-12-19T00:00:01Z')} />);
    expect(screen.getByText('Saturday 19 December 2026')).toBeInTheDocument();
  });

  it('saves a finished run once, however often the debrief renders', () => {
    const finish = createDailyRunRecorder(TODAY);
    const restart = vi.fn();
    const cleared = endedState('cleared');
    const view = show(
      <DailyDebrief
        open
        state={cleared}
        restart={restart}
        onFinished={finish}
        onChallenge={vi.fn()}
        onLeave={vi.fn()}
      />
    );
    const dialog = screen.getByRole('dialog', { name: 'Challenge cleared' });
    const { score } = getChallengeScore(cleared);
    expect(dialog).toHaveTextContent(`${score.toLocaleString('en-US')} points`);
    expect(dialog).toHaveTextContent('New best for today!');
    view.rerender(
      <MemoryRouter>
        <ThemeProvider theme={theme}>
          <DailyDebrief
            open
            state={{ ...cleared }}
            restart={restart}
            onFinished={finish}
            onChallenge={vi.fn()}
            onLeave={vi.fn()}
          />
        </ThemeProvider>
      </MemoryRouter>
    );
    expect(loadDailyBest(TODAY)).toMatchObject({ score, cleared: true, attempts: 1 });

    // A worse run after a restart counts as an attempt, and the best stays.
    view.unmount();
    const failed = endedState('failed', 0);
    show(
      <DailyDebrief
        open
        state={failed}
        restart={restart}
        onFinished={finish}
        onChallenge={vi.fn()}
        onLeave={vi.fn()}
      />
    );
    const again = screen.getByRole('dialog', { name: 'Challenge failed' });
    expect(again).toHaveTextContent('Time is up. Challenge failed.');
    expect(again).toHaveTextContent(`Today's best: ${score.toLocaleString('en-US')} points`);
    expect(loadDailyBest(TODAY)).toMatchObject({ score, attempts: 2 });
  });

  it('keeps the band on the clock, the progress, the bombs and the score', () => {
    const store = createEngineStore();
    const state = startState();
    act(() => store.publish(state));
    show(<DailyBand challenge={today} store={store} hudScale={100} />);
    const band = screen.getByRole('region', { name: 'daily challenge' });
    const limit = today.setup.timeLimitMs / 1000;
    const clockText = `${Math.floor(limit / 60)}:${String(limit % 60).padStart(2, '0')}`;
    expect(band).toHaveTextContent(`Time ${clockText}`);
    expect(band).toHaveTextContent('Score 0');
    if (today.setup.bombLimit !== undefined) {
      expect(band).toHaveTextContent(`Bombs ${today.setup.bombLimit}`);
    }

    // A tick that changes none of its numbers hands back the same view.
    const first = selectDailyBand(state, undefined);
    expect(selectDailyBand({ ...state, tick: state.tick + 1 }, first)).toBe(first);
    const later = { ...state, tick: state.tick + 40 };
    expect(selectDailyBand(later, first)?.secondsLeft).toBe(limit - 2);
  });
});
