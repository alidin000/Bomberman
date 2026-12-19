import {
  useCallback, useEffect, useRef, useSyncExternalStore,
} from 'react';
import { DEFAULT_KEY_BINDINGS } from '../constants/props';
import { Direction, GameEngineState, TICK_MS } from '../engine';
import { createEngineStore, EngineStore, PublishingEngineStore } from './engineStore';
import {
  clearMotion, createMotionStore, MotionStore, playerMotionId, recordMotion, recordTickMotion,
} from './motionStore';
import { clearCues, recordStepCues } from './cueStore';
import { getInputStateForKey } from '../input/humanController';
import { CHASE_RECENTER_KEYS, recenterChase, steerFor } from '../input/chaseSteering';
import {
  getOnlineSession, OnlineSession, OnlineSessionSnapshot,
} from '../network/onlineSession';
import { onlineGlideDuration } from '../network/onlineInterpolation';
import { OwnMovementPredictor } from '../network/onlinePrediction';
import { recordNetProbe } from '../network/netProbe';

const MAX_FRAME_DELTA_MS = 100;

function inputDirection(key: string): Direction | null {
  const input = getInputStateForKey(key, DEFAULT_KEY_BINDINGS['1']);
  if (input.up) return 'up';
  if (input.down) return 'down';
  if (input.left) return 'left';
  if (input.right) return 'right';
  return null;
}

export function useOnlineSessionSnapshot(session: OnlineSession = getOnlineSession()) {
  return useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
}

type OnlineStatusSnapshot = Pick<
OnlineSessionSnapshot,
'status' | 'connected' | 'roomId' | 'seat' | 'error' | 'rttMs' | 'raidResult'
>;

/** The round trip in whole ms: the status bar shows no finer, so nothing re-renders for less. */
function wholeMs(rttMs: number | undefined): number | undefined {
  return rttMs === undefined ? undefined : Math.round(rttMs);
}

function sameOnlineStatus(
  previous: OnlineStatusSnapshot | null,
  next: OnlineSessionSnapshot
): boolean {
  return !!previous
    && previous.status === next.status
    && previous.connected === next.connected
    && previous.roomId === next.roomId
    && previous.seat === next.seat
    && previous.error === next.error
    && previous.rttMs === wholeMs(next.rttMs)
    && previous.raidResult === next.raidResult;
}

/** Socket metadata without subscribing the screen shell to 20 Hz game snapshots. */
export function useOnlineStatusSnapshot(
  session: OnlineSession = getOnlineSession()
): OnlineStatusSnapshot {
  const cachedRef = useRef<OnlineStatusSnapshot | null>(null);
  const getSnapshot = useCallback(() => {
    const next = session.getSnapshot();
    if (!sameOnlineStatus(cachedRef.current, next)) {
      cachedRef.current = {
        status: next.status,
        connected: next.connected,
        roomId: next.roomId,
        seat: next.seat,
        error: next.error,
        rttMs: wholeMs(next.rttMs),
        raidResult: next.raidResult,
      };
    }
    return cachedRef.current!;
  }, [session]);
  return useSyncExternalStore(session.subscribe, getSnapshot, getSnapshot);
}

/**
 * `squareBomb` sees the bomb key first: it returns true when the press was
 * taken by the village square (a prop opened, or no bombs in the square),
 * so the room never hears it.
 */
export function useOnlineInput(
  session: OnlineSession,
  enabled: boolean,
  squareBomb?: () => boolean
): void {
  const heldRef = useRef<{ key: string; direction: Direction }[]>([]);
  const squareBombRef = useRef(squareBomb);
  squareBombRef.current = squareBomb;

  useEffect(() => {
    if (!enabled) return undefined;
    const down = (event: KeyboardEvent) => {
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const keyDirection = inputDirection(key);
      if (keyDirection) {
        event.preventDefault();
        if (event.repeat || heldRef.current.some((held) => held.key === key)) return;
        // The chase camera steers a key when it goes down; held, it keeps
        // that board direction (input/chaseSteering.ts), a camera turn too.
        const direction = steerFor(null, keyDirection);
        heldRef.current = [...heldRef.current, { key, direction }];
        const fallback = heldRef.current.length > 1
          ? heldRef.current[heldRef.current.length - 2].direction
          : null;
        session.input(direction, undefined, fallback);
        return;
      }
      if (event.repeat) return;
      // The chase camera's recenter key (an online seat plays the default
      // bindings, where R is free). The camera is this screen's own: a turn
      // sends nothing to the room.
      if (CHASE_RECENTER_KEYS.has(key)) {
        if (recenterChase()) event.preventDefault();
        return;
      }
      const input = getInputStateForKey(key, DEFAULT_KEY_BINDINGS['1']);
      if (input.bomb) {
        if (!squareBombRef.current?.()) session.input(undefined, 'bomb');
      } else if (input.detonate) session.input(undefined, 'detonate');
      else if (input.special) session.input(undefined, 'ultimate');
      else if (input.cover) session.input(undefined, 'cover');
    };
    const up = (event: KeyboardEvent) => {
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const before = heldRef.current;
      const next = before.filter((held) => held.key !== key);
      if (next.length === before.length) return;
      heldRef.current = next;
      const active = next[next.length - 1];
      const fallback = next[next.length - 2];
      session.input(active?.direction ?? null, undefined, fallback?.direction ?? null);
    };
    const blur = () => {
      heldRef.current = [];
      session.input(null);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      heldRef.current = [];
      session.input(null);
    };
  }, [enabled, session]);
}

export type OnlineEngine = {
  store: EngineStore;
  motion: MotionStore;
  getState: () => ReturnType<OnlineSession['getSnapshot']>['gameState'];
  advanceFrame: (now: number) => void;
};

/** `state` with the seat's fighter where `from` draws it, so no glide is recorded for it. */
function withSeatFrom(
  state: GameEngineState,
  from: GameEngineState,
  seat: number | null
): GameEngineState {
  const own = seat === null ? undefined : state.players[seat];
  const drawn = seat === null ? undefined : from.players[seat];
  if (!own || !drawn || own.id !== drawn.id) return state;
  return {
    ...state,
    players: state.players.map((player, index) => (index === seat ? drawn : player)),
  };
}

/**
 * The online match as the screen draws it. Every entity is the server's,
 * except the player's own fighter: with `predict` (the default) it moves at
 * the key press and the server's snapshots correct it (network/onlinePrediction).
 */
export function useOnlineEngine(
  session: OnlineSession = getOnlineSession(),
  predict = true
): OnlineEngine {
  const storeRef = useRef<PublishingEngineStore>();
  if (!storeRef.current) storeRef.current = createEngineStore();
  const motionRef = useRef<MotionStore>();
  if (!motionRef.current) motionRef.current = createMotionStore();
  const predictorRef = useRef<OwnMovementPredictor | null>(null);
  if (predict && !predictorRef.current) predictorRef.current = new OwnMovementPredictor();
  /** The state on screen: the server's, with the own fighter where predicted. */
  const stateRef = useRef<OnlineSessionSnapshot['gameState']>(null);
  /** The newest state from the server. */
  const serverRef = useRef<OnlineSessionSnapshot['gameState']>(null);
  const lastFrameRef = useRef<number | null>(null);
  const lastSnapshotAtRef = useRef<number | null>(null);
  const advancePredictionRef = useRef<((now: number) => void) | null>(null);

  useEffect(() => {
    const motion = motionRef.current!;
    const store = storeRef.current!;
    const predictor = predictorRef.current;

    // A step due at `atMs` (performance.now() time) on the motion clock, which
    // stood at simTimeMs on the last frame.
    const motionTime = (atMs: number) => {
      const frameAt = lastFrameRef.current;
      if (frameAt === null) return motion.simTimeMs;
      const offset = Math.min(MAX_FRAME_DELTA_MS, Math.max(-MAX_FRAME_DELTA_MS, atMs - frameAt));
      return motion.simTimeMs + offset;
    };

    const recordOwnSteps = () => {
      if (!predictor) return;
      const steps = predictor.takeSteps();
      const playerId = predictor.playerId();
      if (!playerId) return;
      steps.forEach((step) => {
        recordMotion(
          motion,
          playerMotionId(playerId),
          step.from,
          step.to,
          motionTime(step.atMs),
          step.durationMs
        );
      });
    };

    /** Publishes what the predictor now draws, after an input or a frame. */
    const showPrediction = (atMs: number) => {
      if (!predictor) return;
      recordOwnSteps();
      const next = predictor.view();
      if (!next || next === stateRef.current) return;
      stateRef.current = next;
      store.publish(next);
      recordNetProbe('drawn', atMs, next, session.getSnapshot().seat);
    };

    const publishSessionState = () => {
      const snapshot = session.getSnapshot();
      const server = snapshot.gameState;
      const previousServer = serverRef.current;
      if (server === previousServer) return;
      serverRef.current = server;
      const before = stateRef.current;
      const receivedAt = performance.now();
      if (!server) {
        stateRef.current = null;
        lastSnapshotAtRef.current = null;
        predictor?.clear();
        clearMotion(motion);
        if (motion.cues) clearCues(motion.cues);
        store.publish(null);
        return;
      }
      recordNetProbe('server', receivedAt, server, snapshot.seat);
      const newMatch = !before || !previousServer || server.tick < previousServer.tick;
      let after = server;
      if (predictor) {
        if (newMatch) predictor.clear();
        predictor.setSeat(snapshot.seat);
        predictor.receive(server, snapshot.ack, receivedAt, snapshot.rttMs);
        after = predictor.view() ?? server;
      }
      if (newMatch) {
        clearMotion(motion);
        if (motion.cues) clearCues(motion.cues);
        predictor?.takeSteps();
      } else {
        const observedInterval = lastSnapshotAtRef.current === null
          ? TICK_MS
          : receivedAt - lastSnapshotAtRef.current;
        // Other entities glide toward the server's state as before; the own
        // fighter's glides come from the predictor's steps.
        recordTickMotion(
          motion,
          predictor ? withSeatFrom(before!, after, snapshot.seat) : before!,
          after,
          motion.simTimeMs,
          onlineGlideDuration(previousServer!.tick, server.tick, observedInterval)
        );
        if (motion.cues) recordStepCues(motion.cues, before!, after, motion.cues.clockMs);
        recordOwnSteps();
      }
      lastSnapshotAtRef.current = receivedAt;
      stateRef.current = after;
      store.publish(after);
      if (after !== server) recordNetProbe('drawn', receivedAt, after, snapshot.seat);
    };
    publishSessionState();
    const unsubscribe = session.subscribe(publishSessionState);
    // Each input this tab sends moves the own fighter at once.
    const stopInputs = predictor && session.onInput
      ? session.onInput((event) => {
        const atMs = event.type === 'sent' ? event.input.atMs : performance.now();
        if (event.type === 'reset') predictor.reset();
        else {
          recordNetProbe('input', atMs, stateRef.current, session.getSnapshot().seat);
          predictor.input(event.input);
        }
        showPrediction(atMs);
      })
      : undefined;
    advancePredictionRef.current = (now: number) => {
      if (!predictor) return;
      predictor.advance(now);
      showPrediction(now);
    };
    return () => {
      unsubscribe();
      stopInputs?.();
      advancePredictionRef.current = null;
    };
  }, [session]);

  const advanceFrame = useCallback((now: number) => {
    const previous = lastFrameRef.current;
    lastFrameRef.current = now;
    if (previous === null) return;
    const delta = Math.min(MAX_FRAME_DELTA_MS, Math.max(0, now - previous));
    const state = stateRef.current;
    if (!state?.paused) {
      motionRef.current!.simTimeMs += delta;
      if (motionRef.current!.cues) motionRef.current!.cues!.clockMs += delta;
    }
    // The held key repeats on the frame clock's real time, as on the server.
    advancePredictionRef.current?.(now);
  }, []);

  const getState = useCallback(() => stateRef.current, []);
  return {
    store: storeRef.current as EngineStore,
    motion: motionRef.current,
    getState,
    advanceFrame,
  };
}
