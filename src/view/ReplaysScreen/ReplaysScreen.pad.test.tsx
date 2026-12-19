import { vi } from 'vitest';
import React from 'react';
import {
  act, render, screen, within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../../App';
import { parseMapRows } from '../../engine/mapLoader';
import { defaultMap } from '../../constants/contants';
import { REPLAY_VERSION } from '../../network/replay';
import { REPLAYS_STORAGE_KEY, SavedReplay } from '../../network/replayStorage';
import { REPLAY_END_HOLD_MS } from '../GameScreen/ReplayViewer';

// A kept replay watched from one pad: A opens it from the list, Start
// pauses and plays (and never leaves), the d-pad and A pick 2x, Start on the
// end card watches again, and B goes back to the list. The only stand-in is
// the 3D scene.

vi.mock('../routeChunks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../routeChunks')>();
  const { ReplaysScreen } = await import('./ReplaysScreen');
  return { ...actual, lazyScreen: () => ReplaysScreen };
});

vi.mock('../GameScreen/GameScene3D', () => ({
  GameScene3D: () => <div data-testid="scene" />,
}));

type TestPad = {
  index: number;
  connected: boolean;
  axes: number[];
  buttons: { pressed: boolean; value: number }[];
};

const A = 0;
const B = 1;
const START = 9;
const DPAD_RIGHT = 15;

let pads: TestPad[] = [];

// jsdom has no layout: the replay keys in one row.
const LAYOUT: Record<string, [number, number, number, number]> = {
  'pause replay': [700, 20, 42, 42],
  'play replay': [700, 20, 42, 42],
  '1x speed': [750, 20, 42, 42],
  '2x speed': [800, 20, 42, 42],
  'watch again': [850, 20, 42, 42],
  'Back to replays': [900, 20, 140, 42],
};

function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function tap(button: number) {
  pads[0].buttons[button].pressed = true;
  wait(20);
  pads[0].buttons[button].pressed = false;
  wait(40);
}

// Four seconds of a two-player match: the countdown, then a second of play.
const kept: SavedReplay = {
  id: 'k1',
  savedAt: Date.UTC(2026, 11, 19, 14, 5),
  summary: {
    players: ['P1 Naruto', 'P2 Gaara'],
    result: 'Naruto wins the match!',
    selectedMap: 'hiddenLeaf',
    rounds: 1,
    durationMs: 4000,
  },
  replay: {
    version: REPLAY_VERSION,
    config: {
      mode: 'local',
      numPlayers: 2,
      totalRounds: 1,
      selectedMap: 'hiddenLeaf',
      map: parseMapRows(defaultMap),
      seed: 7,
    },
    stream: 't80',
  },
};

function controls() {
  return within(screen.getByRole('toolbar', { name: 'replay controls' }));
}

describe('a kept replay on one pad', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(REPLAYS_STORAGE_KEY, JSON.stringify([kept]));
    vi.useFakeTimers({
      toFake: [
        'requestAnimationFrame', 'cancelAnimationFrame', 'performance',
        'setTimeout', 'clearTimeout', 'Date',
      ],
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function box(
      this: HTMLElement
    ) {
      const name = this.getAttribute('aria-label') ?? this.textContent?.trim() ?? '';
      const [x, y, width, height] = LAYOUT[name] ?? [0, 0, 0, 0];
      return {
        x,
        y,
        width,
        height,
        left: x,
        top: y,
        right: x + width,
        bottom: y + height,
        toJSON: () => ({}),
      } as DOMRect;
    });
    pads = [{
      index: 0,
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    }];
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => pads,
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (navigator as { getGamepads?: unknown }).getGamepads;
  });

  it('pauses on Start without leaving, picks 2x, watches again from the end, and B goes back', () => {
    render(
      <MemoryRouter initialEntries={['/replays']}>
        <App />
      </MemoryRouter>
    );
    act(() => {
      window.dispatchEvent(new Event('gamepadconnected'));
    });
    expect(screen.getByRole('button', { name: /^Watch replay: Hidden Leaf/ })).toHaveFocus();
    tap(A);

    // Start pauses and plays; the replay stays open.
    expect(controls().getByRole('button', { name: 'pause replay' })).toBeInTheDocument();
    tap(START);
    expect(controls().getByRole('button', { name: 'play replay' })).toBeInTheDocument();
    tap(START);
    expect(controls().getByRole('button', { name: 'pause replay' })).toBeInTheDocument();

    // The first d-pad press shows where the pad is; the next ones move.
    tap(DPAD_RIGHT);
    expect(controls().getByRole('button', { name: 'pause replay' })).toHaveFocus();
    tap(DPAD_RIGHT);
    tap(DPAD_RIGHT);
    expect(controls().getByRole('button', { name: '2x speed' })).toHaveFocus();
    tap(A);
    expect(controls().getByRole('button', { name: '2x speed' })).toHaveAttribute('aria-pressed', 'true');

    // Four seconds at 2x, then (once React has seen the end) the end
    // card's hold.
    wait(2500);
    wait(REPLAY_END_HOLD_MS);
    const end = screen.getByRole('dialog', { name: /Replay over/ });
    expect(end).toBeInTheDocument();
    tap(START);
    expect(screen.queryByRole('dialog', { name: /Replay over/ })).toBeNull();
    expect(controls().getByRole('progressbar', { name: 'replay progress' }))
      .toHaveAttribute('aria-valuenow', '0');

    tap(B);
    expect(screen.queryByRole('toolbar', { name: 'replay controls' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Watch replay: Hidden Leaf/ })).toHaveFocus();
  });
});
