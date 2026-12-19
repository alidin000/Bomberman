import { vi } from 'vitest';
import React from 'react';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../../App';
import { GameEngineState } from '../../engine/types';
import { setTouchMode } from '../../input/touchMode';
import {
  TOUCH_PREFERENCES_KEY, loadTouchPreferences, reloadTouchPreferences,
} from '../../input/touchPreferences';

// The first touch match's coach marks, on a real match on the real engine.
// The only stand-in is the 3D scene, which hands over the live engine state.

vi.mock('../routeChunks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../routeChunks')>();
  const { GameScreen } = await import('./GameScreen');
  return { ...actual, lazyScreen: () => GameScreen };
});

const sceneProps = vi.hoisted(() => ({
  liveState: null as null | (() => GameEngineState | null),
}));
vi.mock('./GameScene3D', () => ({
  GameScene3D: ({ liveState }: { liveState: () => GameEngineState | null }) => {
    sceneProps.liveState = liveState;
    return <div data-testid="scene" />;
  },
}));

function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function live() {
  const state = sceneProps.liveState?.();
  if (!state) throw new Error('the match has not started');
  return state;
}

const tips = () => screen.queryByRole('dialog', { name: 'Touch controls' });

function touchScreen() {
  fireEvent.pointerDown(document.body, { pointerType: 'touch', pointerId: 99 });
  fireEvent.pointerUp(document.body, { pointerType: 'touch', pointerId: 99 });
}

function openMatch() {
  return render(
    <MemoryRouter initialEntries={['/game/2/1/map1']}>
      <App />
    </MemoryRouter>
  );
}

describe('touch tips on the first touch match', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('shinobiControlsGuideSeen', 'true');
    localStorage.setItem('gameSetup', JSON.stringify({
      mode: 'local', selectedCharacters: ['sasuke', 'naruto'],
    }));
    setTouchMode(false);
    reloadTouchPreferences();
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  });
  afterEach(() => {
    setTouchMode(false);
    vi.useRealTimers();
  });

  it('rings the stick, bomb, ultimate and pause with the match paused, once', () => {
    const view = openMatch();
    expect(tips()).toBeNull();
    touchScreen();

    const dialog = tips();
    expect(dialog).not.toBeNull();
    const rings = Array.from(document.querySelectorAll('[data-tip]'))
      .map((ring) => ring.getAttribute('data-tip'));
    expect(rings).toEqual(['stick', 'bomb', 'ultimate', 'pause']);
    expect(within(dialog as HTMLElement).getByText(/low on the left/)).toBeInTheDocument();
    // The match waits under them, the countdown included.
    wait(4000);
    expect(live().paused).toBe(true);
    expect(screen.queryByRole('dialog', { name: /Paused/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(tips()).toBeNull();
    expect(live().paused).toBe(false);
    expect(JSON.parse(localStorage.getItem(TOUCH_PREFERENCES_KEY) as string)).toMatchObject({
      tipsSeen: true,
    });

    // The next match, the next visit: no tips.
    view.unmount();
    reloadTouchPreferences();
    openMatch();
    touchScreen();
    expect(tips()).toBeNull();
  });

  it('stands in for the first match\'s controls guide on a touch screen', () => {
    localStorage.removeItem('shinobiControlsGuideSeen');
    openMatch();
    touchScreen();
    expect(tips()).not.toBeNull();
    expect(screen.queryByLabelText('controls guide')).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(tips()).toBeNull();
    expect(screen.queryByLabelText('controls guide')).toBeNull();
    expect(localStorage.getItem('shinobiControlsGuideSeen')).toBe('true');
    expect(live().paused).toBe(false);
  });

  it('come back after Show Touch Tips Again in Settings', async () => {
    localStorage.setItem(TOUCH_PREFERENCES_KEY, JSON.stringify({ tipsSeen: true }));
    reloadTouchPreferences();
    openMatch();
    touchScreen();
    expect(tips()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'pause game' }));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show Touch Tips Again' }));
    expect(screen.getByRole('button', { name: 'Touch Tips Will Show' })).toBeDisabled();
    expect(loadTouchPreferences().tipsSeen).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Resume Game' }));
    // Settings hides the page from assistive tech until its exit transition ends.
    expect(await screen.findByRole('dialog', { name: 'Touch controls' })).toBeInTheDocument();
    expect(live().paused).toBe(true);
  });

  it('never shows them to a keyboard player', () => {
    openMatch();
    wait(4000);
    expect(tips()).toBeNull();
    expect(live().paused).toBe(false);
  });
});
