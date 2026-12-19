import { useEffect, useState } from 'react';
import { gameReducer } from '../../engine/reducer';
import type { Direction, GameConfig, GameEngineState } from '../../engine/types';
import type { CharacterId } from '../../content/types';
import { createReplayStreamReader, readReplayAction } from '../../network/replay';

// Where the ghost of the day's best run stands at each moment of a retry.
// The best run's stream is played once through the reducer, on states of
// its own, from the day's config: the same INIT and the same actions give
// the same run, so this is where that run's ninja really was. The live
// match never sees any of it; the scene only draws the ghost from it.

export interface GhostStep {
  x: number;
  y: number;
  facing?: Direction;
  alive: boolean;
}

export interface GhostTrack {
  characterId: CharacterId;
  /**
   * The best run's ninja at each engine tick (GameEngineState.tick, which
   * counts live ticks from GO): where it stood when that tick ended.
   */
  steps: GhostStep[];
}

function stepOf(state: GameEngineState): GhostStep | null {
  const player = state.players[0];
  return player ? {
    x: player.x, y: player.y, facing: player.facing, alive: player.alive,
  } : null;
}

/**
 * Builds a ghost's path a slice at a time: each call plays up to
 * `maxActions` more of the stream and returns the path once it is done
 * (null when the stream does not play from this config), undefined before.
 * A full daily run is a few thousand actions, a quarter of a second of
 * reducer work, so the screen builds it in slices between frames.
 */
export function createGhostTrackBuilder(
  config: GameConfig,
  stream: string
): (maxActions: number) => GhostTrack | null | undefined {
  let state = gameReducer(null, { type: 'INIT', config });
  const first = state && stepOf(state);
  const steps: GhostStep[] = first ? [first] : [];
  const reader = createReplayStreamReader(stream);
  let result: GhostTrack | null | undefined = first ? undefined : null;

  const play = (maxActions: number): GhostTrack | null | undefined => {
    for (let count = 0; count < maxActions; count += 1) {
      const action = readReplayAction(reader);
      if (!action) return state ? { characterId: state.players[0].characterId, steps } : null;
      // The run is one match: a restart or a rematch would be another run.
      if (action.type === 'INIT' || action.type === 'RESTART') return null;
      state = gameReducer(state, action);
      const step = state && stepOf(state);
      if (!state || !step || state.tick > steps.length) return null;
      steps[state.tick] = step;
    }
    return undefined;
  };

  return (maxActions) => {
    if (result !== undefined) return result;
    try {
      result = play(maxActions);
    } catch {
      // A stream that does not read: no ghost rather than a wrong one.
      result = null;
    }
    return result;
  };
}

/** The ghost's path, or null when the stream does not play from this config. */
export function buildGhostTrack(config: GameConfig, stream: string): GhostTrack | null {
  const build = createGhostTrackBuilder(config, stream);
  let track = build(Infinity);
  while (track === undefined) track = build(Infinity);
  return track;
}

/** The ghost at a live tick: null once its run had ended or its ninja fell. */
export function ghostStepAt(track: GhostTrack, tick: number): GhostStep | null {
  const step = track.steps[tick];
  return step && step.alive ? step : null;
}

// Actions per slice: about ten milliseconds of reducer work.
const SLICE_ACTIONS = 300;

/**
 * The ghost's path for a stream, built in slices between frames (null
 * while there is no stream). A new best's path replaces the last one once
 * it is built; until then the last one stays.
 */
export function useGhostTrack(config: GameConfig, stream: string | null): GhostTrack | null {
  const [built, setBuilt] = useState<GhostTrack | null>(null);
  useEffect(() => {
    if (!stream) return undefined;
    const build = createGhostTrackBuilder(config, stream);
    let timer = 0;
    const work = () => {
      const track = build(SLICE_ACTIONS);
      if (track === undefined) timer = window.setTimeout(work, 0);
      else setBuilt(track);
    };
    timer = window.setTimeout(work, 0);
    return () => window.clearTimeout(timer);
  }, [config, stream]);
  return stream ? built : null;
}
