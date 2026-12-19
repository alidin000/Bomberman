import { vi } from 'vitest';
import React, { useEffect, useReducer } from 'react';
import {
  act, fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme/InstructionsTheme';
import { createDailyChallenge, createDailyConfig } from '../../content/dailyChallenge';
import { createInitialState } from '../../engine/initialState';
import { GameEngineState } from '../../engine/types';
import { createEngineStore } from '../../hooks/engineStore';
import { PackedReplay } from '../../network/replay';
import { loadDailyGhost, loadDailyGhostShown, saveDailyGhostShown } from '../../story/dailyGhost';
import type { GameScreenMatch } from '../GameScreen/GameScreen';
import { RESULT_INPUT_LOCK_MS } from '../GameScreen/RoundResultDialog';
import { DailyMatchScreen } from './DailyMatchScreen';
import { DailyGhostSource } from './DailyGhostFigure';
import { playDailyRuns } from './dailyRuns.testutil';

// The match screen itself (3D, engine loop) is not under test: a stand-in
// keeps the match the daily screen sets up and, once a run ends, shows its
// result in the same tree, as the real one does.
const harness: {
  match: GameScreenMatch | null;
  finished: { state: GameEngineState; replay: PackedReplay } | null;
  refresh: () => void;
} = { match: null, finished: null, refresh: () => {} };
vi.mock('../GameScreen/GameScreen', () => ({
  GameScreen: ({ match: shown }: { match: GameScreenMatch }) => {
    const [, refresh] = useReducer((n: number) => n + 1, 0);
    useEffect(() => { harness.refresh = refresh; }, []);
    harness.match = shown;
    const { finished } = harness;
    if (!finished) return null;
    return shown.renderResult?.({
      open: true, state: finished.state, restart: () => {}, getReplay: () => finished.replay,
    }) ?? null;
  },
}));

const TODAY = '2026-12-18';
const clock = () => new Date('2026-12-18T23:30:00Z');
const config = createDailyConfig(createDailyChallenge(TODAY));
const [best, worse] = playDailyRuns(config, 2);

function ended(result: 'cleared' | 'failed', defeated: number): GameEngineState {
  const state = createInitialState(config);
  const challenge = state.challenge!;
  return {
    ...state,
    tick: challenge.startTick + 600,
    phase: 'game_over',
    resultMessage: 'Over.',
    challenge: {
      ...challenge, defeated, result, endTick: challenge.startTick + 600,
    },
  };
}

const wrap = (element: React.ReactNode) => (
  <MemoryRouter>
    <ThemeProvider theme={theme}>{element}</ThemeProvider>
  </MemoryRouter>
);

function match(): GameScreenMatch {
  if (!harness.match) throw new Error('no match yet');
  return harness.match;
}

/** What the scene's ghost figure draws from. */
function ghostSource(): DailyGhostSource {
  const element = match().renderScene?.({ store: createEngineStore() }) as React.ReactElement;
  return element.props.source as DailyGhostSource;
}

/** Ends a run with `replay` recorded; the debrief opens. */
function finishRun(state: GameEngineState, replay: PackedReplay) {
  act(() => {
    harness.finished = { state, replay };
    harness.refresh();
  });
}

/** The debrief ignores clicks for its first moments; step past that. */
let now = 0;
const pastLock = () => { now += RESULT_INPUT_LOCK_MS; };
const ghostButton = () => screen.getByRole('button', { name: 'Ghost of today\'s best' });

describe('the daily ghost on the daily match screen', () => {
  beforeEach(() => {
    localStorage.clear();
    harness.match = null;
    harness.finished = null;
    now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps a new best as the ghost and walks the next try with it', async () => {
    render(wrap(<DailyMatchScreen now={clock} />));
    expect(ghostSource().track).toBeNull();
    expect(loadDailyGhost(TODAY)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ghost of today\'s best' })).toBeNull();

    finishRun(ended('cleared', 3), best.replay);
    expect(loadDailyGhost(TODAY)?.stream).toBe(best.stream);
    // Built in slices between frames, then drawn from the source.
    await waitFor(() => expect(ghostSource().track).not.toBeNull());
    expect(ghostSource().track?.steps).toEqual(best.steps);
    expect(ghostSource().shown).toBe(true);
    // The debrief offers to turn the ghost off for the next try.
    expect(ghostButton()).toHaveAttribute('aria-pressed', 'true');

    // A slower run counts, but the ghost stays the best one.
    finishRun(ended('failed', 0), worse.replay);
    expect(loadDailyGhost(TODAY)?.stream).toBe(best.stream);
    expect(ghostSource().track?.steps).toEqual(best.steps);

    // The band says what the see-through ninja is.
    const store = createEngineStore();
    act(() => store.publish(createInitialState(config)));
    render(wrap(match().renderOverlay?.({
      store, keyBindings: {} as never, hudScale: 100, showHud: true,
    })));
    expect(screen.getByRole('region', { name: 'daily challenge' }))
      .toHaveTextContent('Ghost: today\'s best');
  });

  it('turns the ghost off and on from the debrief, and remembers it', async () => {
    render(wrap(<DailyMatchScreen now={clock} />));
    finishRun(ended('cleared', 3), best.replay);
    await waitFor(() => expect(ghostSource().track).not.toBeNull());
    pastLock();

    fireEvent.click(ghostButton());
    expect(ghostSource().shown).toBe(false);
    expect(loadDailyGhostShown()).toBe(false);
    expect(ghostButton()).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(ghostButton());
    expect(ghostSource().shown).toBe(true);
    expect(loadDailyGhostShown()).toBe(true);
  });

  it('starts with the ghost off when the player turned it off', async () => {
    const first = render(wrap(<DailyMatchScreen now={clock} />));
    finishRun(ended('cleared', 3), best.replay);
    await waitFor(() => expect(ghostSource().track).not.toBeNull());
    saveDailyGhostShown(false);
    first.unmount();

    harness.match = null;
    harness.finished = null;
    render(wrap(<DailyMatchScreen now={clock} />));
    await waitFor(() => expect(ghostSource().track?.steps).toEqual(best.steps));
    expect(ghostSource().shown).toBe(false);
  });
});
