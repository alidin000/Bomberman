import { act } from '@testing-library/react';
// eslint-disable-next-line import/no-extraneous-dependencies
import { renderHook } from '@testing-library/react-hooks';
import { vi } from 'vitest';
import { useGameEngine } from './useGameEngine';
import { DEFAULT_KEY_BINDINGS, KeyBindings } from '../constants/props';
import { parseMapRows } from '../engine/mapLoader';
import { GameConfig } from '../engine/types';
import { getChaseSteering, setChaseSteering } from '../input/chaseSteering';

// The chase camera turns what a direction key means; only the board
// direction reaches the engine.

const openArena = parseMapRows([
  'WWWWWWWWWWWWWWW',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'WWWWWWWWWWWWWWW',
].map((row) => row.split('')));

const config: GameConfig = {
  numPlayers: 2,
  totalRounds: 1,
  selectedMap: 'map1',
  map: openArena,
  selectedCharacters: ['sasuke', 'naruto'],
  seed: 1,
};

function press(type: 'keydown' | 'keyup', key: string, repeat = false) {
  act(() => {
    window.dispatchEvent(new KeyboardEvent(type, { key, repeat }));
  });
}

function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('useGameEngine with the chase camera', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  });
  afterEach(() => {
    setChaseSteering(null);
    vi.useRealTimers();
  });

  function startMatch(bindings: KeyBindings = DEFAULT_KEY_BINDINGS) {
    const hook = renderHook(() => useGameEngine(config, bindings));
    wait(3100);
    return hook;
  }

  it('walks the way the camera looks when up is pressed', () => {
    const { result } = startMatch();
    const p1 = result.current.state!.players[0];
    setChaseSteering({ playerId: p1.id, forward: 'down' });

    press('keydown', 'w');
    wait(300);

    const moved = result.current.state!.players[0];
    expect(moved.y).toBeGreaterThan(p1.y + 0.5);
    expect(moved.x).toBe(p1.x);
  });

  it('keeps a held key on its board direction while the camera swings round', () => {
    const { result } = startMatch();
    const p1 = result.current.state!.players[0];
    setChaseSteering({ playerId: p1.id, forward: 'right' });

    press('keydown', 'w');
    wait(200);
    // The camera turns to look down the board; the key is still held and
    // repeats. Re-reading it now would turn the fighter south mid-run.
    setChaseSteering({ playerId: p1.id, forward: 'down' });
    press('keydown', 'w', true);
    wait(300);
    const held = result.current.state!.players[0];
    expect(held.x).toBeGreaterThan(p1.x + 1);
    expect(held.y).toBe(p1.y);

    // A fresh press reads the camera again.
    press('keyup', 'w');
    press('keydown', 'w');
    wait(300);
    expect(result.current.state!.players[0].y).toBeGreaterThan(held.y + 0.5);
  });

  it("leaves the second player's keys alone", () => {
    const { result } = startMatch();
    const [p1, p2] = result.current.state!.players;
    setChaseSteering({ playerId: p1.id, forward: 'down' });

    press('keydown', 'ArrowLeft');
    wait(300);

    expect(result.current.state!.players[1].x).toBeLessThan(p2.x - 0.5);
    expect(result.current.state!.players[1].y).toBe(p2.y);
  });

  it('turns the manual camera with Q and E; a held key keeps walking through the turn', () => {
    const { result } = startMatch();
    const p1 = result.current.state!.players[0];
    setChaseSteering({ playerId: p1.id, forward: 'right', controls: 'manual' });

    press('keydown', 'w');
    wait(200);
    // E: the camera turns to look down the board while up is still held.
    press('keydown', 'e');
    press('keyup', 'e');
    expect(getChaseSteering()?.forward).toBe('down');
    press('keydown', 'w', true);
    wait(300);
    const held = result.current.state!.players[0];
    expect(held.x).toBeGreaterThan(p1.x + 1);
    expect(held.y).toBe(p1.y);

    // The next press means the new forward: south.
    press('keyup', 'w');
    press('keydown', 'w');
    wait(300);
    expect(result.current.state!.players[0].y).toBeGreaterThan(held.y + 0.5);
  });

  it('leaves Q alone under lazy follow, and walks a player who bound it', () => {
    const lazy = startMatch();
    const p1 = lazy.result.current.state!.players[0];
    setChaseSteering({ playerId: p1.id, forward: 'right', controls: 'lazy' });
    press('keydown', 'q');
    press('keyup', 'q');
    expect(getChaseSteering()?.forward).toBe('right');
    lazy.unmount();

    // Player 1 walks left with Q: Q walks (camera-relative), never turns.
    const bound = startMatch({ ...DEFAULT_KEY_BINDINGS, 1: ['w', 'q', 's', 'd', '2', '1', '3', '4'] });
    const start = bound.result.current.state!.players[0];
    setChaseSteering({ playerId: start.id, forward: 'down', controls: 'manual' });
    press('keydown', 'q');
    wait(300);
    expect(getChaseSteering()?.forward).toBe('down');
    // Left, looking down the board, is east.
    expect(bound.result.current.state!.players[0].x).toBeGreaterThan(start.x + 0.5);
  });
});
