import { act } from '@testing-library/react';
// eslint-disable-next-line import/no-extraneous-dependencies
import { renderHook } from '@testing-library/react-hooks';
import { vi } from 'vitest';
import { createInitialState } from '../engine/initialState';
import { parseMapRows } from '../engine/mapLoader';
import { GameEngineState } from '../engine/types';
import { InputEvent, OnlineSession, OnlineSessionSnapshot } from '../network/onlineSession';
import { useOnlineEngine, useOnlineInput, useOnlineStatusSnapshot } from './useOnlineGame';
import { getChaseSteering, setChaseSteering } from '../input/chaseSteering';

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

function gameState(): GameEngineState {
  return createInitialState({
    mode: 'onlinePreview',
    numPlayers: 2,
    totalRounds: 3,
    selectedMap: 'online-arena',
    stageId: 'hiddenLeaf',
    map: openArena,
    selectedCharacters: ['naruto', 'sasuke'],
    seed: 7,
  });
}

function fakeSession(initialState: GameEngineState) {
  let snapshot: OnlineSessionSnapshot = {
    status: 'playing',
    connected: true,
    roomId: 'ABC234',
    seat: 0,
    playerId: 'player1',
    token: 'token',
    players: [],
    roomMode: 'arena',
    stageId: 'hiddenLeaf',
    arenaMapId: 'hiddenLeaf',
    capacity: 4,
    totalRounds: 3,
    gameState: initialState,
    ack: 0,
    error: '',
  };
  const listeners = new Set<() => void>();
  const inputListeners = new Set<(event: InputEvent) => void>();
  return {
    session: {
      getSnapshot: () => snapshot,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onInput: (listener: (event: InputEvent) => void) => {
        inputListeners.add(listener);
        return () => inputListeners.delete(listener);
      },
    } as unknown as OnlineSession,
    publish: (patch: Partial<OnlineSessionSnapshot>) => {
      snapshot = { ...snapshot, ...patch };
      listeners.forEach((listener) => listener());
    },
    /** As the session reports an input that left the tab. */
    sent: (event: InputEvent) => inputListeners.forEach((listener) => listener(event)),
  };
}

function liveGameState(): GameEngineState {
  return { ...gameState(), roundStartTicksRemaining: 0 };
}

describe('online render subscriptions', () => {
  it('publishes game snapshots directly into the engine store', () => {
    const initial = gameState();
    const fake = fakeSession(initial);
    const { result } = renderHook(() => useOnlineEngine(fake.session));
    expect(result.current.store.getState()).toBe(initial);

    const next = {
      ...initial,
      tick: initial.tick + 2,
      players: initial.players.map((player, index) => (
        index === 0 ? { ...player, x: player.x + 0.2 } : player
      )),
    };
    act(() => fake.publish({ gameState: next, ack: 1 }));

    expect(result.current.store.getState()).toBe(next);
    expect(result.current.motion.tracks.get('player:player1')?.durationMs).toBe(100);
  });

  it('does not re-render socket chrome for game-only snapshots', () => {
    const initial = gameState();
    const fake = fakeSession(initial);
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useOnlineStatusSnapshot(fake.session);
    });
    const initialRenders = renders;

    act(() => fake.publish({ gameState: { ...initial, tick: initial.tick + 1 }, ack: 1 }));
    expect(renders).toBe(initialRenders);

    act(() => fake.publish({ connected: false, error: 'Reconnecting' }));
    expect(renders).toBeGreaterThan(initialRenders);
    expect(result.current).toMatchObject({ connected: false, error: 'Reconnecting' });
  });
});

describe('own fighter prediction', () => {
  it('moves the own fighter at the key press, and draws the server\'s state for everyone else', () => {
    const initial = liveGameState();
    const fake = fakeSession(initial);
    const { result } = renderHook(() => useOnlineEngine(fake.session));
    act(() => fake.sent({
      type: 'sent', input: { seq: 1, atMs: performance.now(), direction: 'right' },
    }));

    const drawn = result.current.store.getState()!;
    expect(drawn.players[0]).toMatchObject({ x: 1.1, y: 1, facing: 'right' });
    expect(drawn.players[1]).toBe(initial.players[1]);
    expect(result.current.motion.tracks.get('player:player1')).toMatchObject({ toX: 1.1, toY: 1 });
    // Gameplay state is the server's: the session still holds the unmoved copy.
    expect(initial.players[0].x).toBe(1);
  });

  it('draws only server snapshots for the own fighter when prediction is off', () => {
    const initial = liveGameState();
    const fake = fakeSession(initial);
    const { result } = renderHook(() => useOnlineEngine(fake.session, false));
    act(() => fake.sent({
      type: 'sent', input: { seq: 1, atMs: performance.now(), direction: 'right' },
    }));
    expect(result.current.store.getState()).toBe(initial);
  });

  it('settles the own fighter on the server\'s position once its inputs are applied', () => {
    const initial = liveGameState();
    const fake = fakeSession(initial);
    const { result } = renderHook(() => useOnlineEngine(fake.session));
    const now = performance.now();
    act(() => {
      fake.sent({ type: 'sent', input: { seq: 1, atMs: now, direction: 'right' } });
      fake.sent({ type: 'sent', input: { seq: 2, atMs: now, direction: null } });
    });
    expect(result.current.store.getState()!.players[0].x).toBe(1.1);

    // The server applied both, and its ticks moved the host one more step.
    const server = {
      ...initial,
      tick: initial.tick + 1,
      players: initial.players.map((player, index) => (
        index === 0 ? { ...player, x: 1.2, facing: 'right' as const } : player
      )),
    };
    act(() => fake.publish({ gameState: server, ack: 2 }));
    expect(result.current.store.getState()).toBe(server);
    expect(result.current.motion.tracks.get('player:player1')).toMatchObject({ toX: 1.2 });
  });
});

describe('online input in a village square', () => {
  it('never sends the bomb the square took, and sends it everywhere else', () => {
    const input = vi.fn();
    const session = { input } as unknown as OnlineSession;
    let inSquare = true;
    const squareBomb = vi.fn(() => inSquare);
    renderHook(() => useOnlineInput(session, true, squareBomb));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '2' }));
    });
    expect(squareBomb).toHaveBeenCalledTimes(1);
    expect(input).not.toHaveBeenCalledWith(undefined, 'bomb');
    inSquare = false;
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', { key: '2' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '2' }));
    });
    expect(input).toHaveBeenCalledWith(undefined, 'bomb');
  });
});

describe('online input with the manual chase camera', () => {
  afterEach(() => setChaseSteering(null));

  it('turns with E, keeps the held key walking, and walks the new forward on the next press', () => {
    const input = vi.fn();
    const session = { input } as unknown as OnlineSession;
    renderHook(() => useOnlineInput(session, true));
    setChaseSteering({ playerId: 'player1', forward: 'up', controls: 'manual' });
    const key = (type: 'keydown' | 'keyup', name: string) => act(() => {
      window.dispatchEvent(new KeyboardEvent(type, { key: name }));
    });

    key('keydown', 'w');
    expect(input).toHaveBeenLastCalledWith('up', undefined, null);
    key('keydown', 'e');
    key('keyup', 'e');
    expect(getChaseSteering()?.forward).toBe('right');
    // The turn sends nothing: the held key still walks north.
    expect(input).toHaveBeenCalledTimes(1);
    key('keyup', 'w');
    key('keydown', 'w');
    expect(input).toHaveBeenLastCalledWith('right', undefined, null);
  });
});
