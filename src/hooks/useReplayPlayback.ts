import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
} from 'react';
import { TICK_MS } from '../engine';
import { PackedReplay } from '../network/replay';
import { MAX_FRAME_DELTA_MS } from './engineLoop';
import { EngineStore, PublishingEngineStore, createEngineStore } from './engineStore';
import { advanceReplayPlayback, createReplayPlayback } from './replayPlayback';

export type ReplaySpeed = 1 | 2;

export type ReplayProgress = {
  // Whole seconds of the recording played so far.
  seconds: number;
  finished: boolean;
};

/**
 * Plays a packed replay the way useGameEngineStore plays a match: one frame
 * driver the 3D scene calls before it draws (and a rAF loop of its own), a
 * published state for the views, and the loop's motion store. Pause and the
 * speed only change how fast replay time runs.
 */
export function useReplayPlayback(replay: PackedReplay) {
  // One recording per mount (key the caller by it); "Watch again" starts a
  // new playback of it.
  const [playback, setPlayback] = useState(() => createReplayPlayback(replay));
  const storeRef = useRef<PublishingEngineStore | null>(null);
  if (!storeRef.current) storeRef.current = createEngineStore();
  const store = storeRef.current;
  // The replay's first state (its INIT) before the first frame is drawn.
  useLayoutEffect(() => {
    store.publish(playback.loop.state);
  }, [playback, store]);

  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState<ReplaySpeed>(1);
  const controls = useRef({ paused, speed });
  controls.current = { paused, speed };
  const [progress, setProgress] = useState<ReplayProgress>({ seconds: 0, finished: false });

  const lastFrameTimeRef = useRef<number | null>(null);
  const advanceFrame = useCallback((now: number) => {
    const last = lastFrameTimeRef.current;
    if (last !== null && now <= last) return;
    lastFrameTimeRef.current = now;
    const frameMs = last === null ? 0 : Math.min(Math.max(now - last, 0), MAX_FRAME_DELTA_MS);
    if (!controls.current.paused) advanceReplayPlayback(playback, frameMs * controls.current.speed);
    store.publish(playback.loop.state);
    const seconds = Math.floor((playback.ticksPlayed * TICK_MS) / 1000);
    const { finished } = playback;
    setProgress((current) => (
      current.seconds === seconds && current.finished === finished ? current : { seconds, finished }
    ));
  }, [playback, store]);

  useEffect(() => {
    lastFrameTimeRef.current = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      advanceFrame(now);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [advanceFrame]);

  const getState = useCallback(() => playback.loop.state, [playback]);
  const togglePause = useCallback(() => setPaused((value) => !value), []);
  const restart = useCallback(() => {
    setPlayback(createReplayPlayback(replay));
    setPaused(false);
    setProgress({ seconds: 0, finished: false });
  }, [replay]);

  return {
    store: store as EngineStore,
    motion: playback.loop.motion,
    getState,
    advanceFrame,
    paused,
    togglePause,
    speed,
    setSpeed,
    progress,
    totalSeconds: Math.ceil((playback.totalTicks * TICK_MS) / 1000),
    restart,
  };
}
