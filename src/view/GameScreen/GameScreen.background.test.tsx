import { vi } from 'vitest';
import React from 'react';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../../App';
import { GameEngineState } from '../../engine/types';

// A real match on the real engine, sent to the background the way a phone
// does it: the page turns hidden. The only stand-in is the 3D scene, which
// hands over the live engine state.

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

function setVisibility(state: 'visible' | 'hidden') {
  act(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

function startMatch() {
  render(
    <MemoryRouter initialEntries={['/game/2/1/map1']}>
      <App />
    </MemoryRouter>
  );
  wait(3100); // the round-start countdown
}

const pauseMenu = () => screen.queryByRole('dialog', { name: /Paused/ });

describe('a local match when the app goes to the background', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('shinobiControlsGuideSeen', 'true');
    localStorage.setItem('gameSetup', JSON.stringify({
      mode: 'local', selectedCharacters: ['sasuke', 'naruto'],
    }));
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  });
  afterEach(() => {
    setVisibility('visible');
    vi.useRealTimers();
  });

  it('pauses, comes back to the pause menu, and plays on only from Resume', () => {
    startMatch();
    expect(live().paused).toBe(false);
    expect(pauseMenu()).toBeNull();

    setVisibility('hidden');
    expect(live().paused).toBe(true);
    wait(2000);
    setVisibility('visible');

    expect(pauseMenu()).not.toBeNull();
    const { tick } = live();
    wait(1000);
    expect(live().tick).toBe(tick);

    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    wait(500);
    expect(live().tick).toBeGreaterThan(tick);
  });

  it('leaves Settings where they were, with no pause menu over them', () => {
    startMatch();
    fireEvent.click(screen.getByRole('button', { name: 'pause game' }));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(live().paused).toBe(true);
    setVisibility('hidden');
    setVisibility('visible');
    expect(screen.getByRole('dialog', { name: 'Match Command' })).toBeInTheDocument();
    expect(pauseMenu()).toBeNull();
  });
});
