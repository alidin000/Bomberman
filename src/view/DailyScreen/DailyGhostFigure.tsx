/* eslint-disable react/no-unknown-property */
import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import type { CharacterId } from '../../content/types';
import { EngineStore } from '../../hooks/engineStore';
import { CastFigure } from '../GameScreen/scene/cast/CastFigure';
import { castFigureMesh } from '../GameScreen/scene/cast/castGeometry';
import { FACING_HEADING, turnToward } from '../GameScreen/scene/motionFeel';
import { toWorld } from '../GameScreen/scene/sceneSpace';
import { GhostTrack, ghostStepAt } from './dailyGhostTrack';

/**
 * What the ghost draws from. The daily screen changes it in place (a new
 * best, the on/off toggle) and the figure reads it every frame, so the
 * scene never re-renders for it.
 */
export interface DailyGhostSource {
  track: GhostTrack | null;
  shown: boolean;
}

// How fast the ghost glides to its next cell: about a fighter's own ease.
const FOLLOW_RATE = 14;
// Tags the figure for the scene tests.
const GHOST_MARK = { dailyGhost: true };

type DailyGhostFigureProps = {
  source: DailyGhostSource;
  store: EngineStore;
  characterId: CharacterId;
};

/**
 * The day's best run as a see-through figure (the Ghost power-up's look)
 * walking beside the live ninja, at the same tick of its run. It only
 * reads the live tick; it never takes part in the match. It shows while a
 * round plays, and goes where the best run ended or its ninja fell.
 */
export function DailyGhostFigure({ source, store, characterId }: DailyGhostFigureProps) {
  const ref = useRef<THREE.Group>(null);
  // Whether it stood on the board last frame: it snaps in, then glides.
  const placed = useRef(false);
  const figure = castFigureMesh(characterId);

  useFrame((_, delta) => {
    const group = ref.current;
    if (!group) return;
    const live = store.getState();
    const step = source.shown && source.track && live?.phase === 'playing'
      ? ghostStepAt(source.track, live.tick)
      : null;
    group.visible = step !== null;
    if (!step) {
      placed.current = false;
      return;
    }
    const [x, , z] = toWorld(step.x, step.y);
    const follow = placed.current ? 1 - Math.exp(-delta * FOLLOW_RATE) : 1;
    group.position.x += (x - group.position.x) * follow;
    group.position.z += (z - group.position.z) * follow;
    if (step.facing) {
      const heading = FACING_HEADING[step.facing];
      group.rotation.y = placed.current ? turnToward(group.rotation.y, heading, delta) : heading;
    }
    placed.current = true;
  });

  return (
    <group ref={ref} visible={false} userData={GHOST_MARK}>
      <CastFigure figure={figure} seeThrough castShadow={false} />
    </group>
  );
}
