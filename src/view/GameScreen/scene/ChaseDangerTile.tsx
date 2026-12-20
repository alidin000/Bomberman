/* eslint-disable react/no-unknown-property */
import React, { useLayoutEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { GameEngineState } from '../../../engine/types';
import { squareBlastStop } from '../../../engine/villageSquare';
import { bombDetonationTimes } from './bombFuse';
import { CellDanger, cellDanger } from './chaseDanger';
import { chaseSight } from './chaseCamera';
import { PULSE_HZ, pulseRate } from './flashSafety';
import { PERF_PROBE_ENABLED } from './PerfProbe';
import { toWorld } from './sceneSpace';

// The chased fighter's own floor tile, red while a blast or a boss strike
// will reach it: the "red zone under your feet" of games with area attacks.
// The blast reach outlines (GameScene3D's BombBlastPreviews) mark every cell
// a bomb will burn in both views; at the chase camera's low angle a far bomb
// is often behind a building, so the one cell that matters is marked again,
// boldly, where the player is looking. Chase view only: it fades in with the
// chase blend, so the overhead view draws exactly what it did.

/** Opacity while the tile is in reach, and at the top of the urgent beat. */
export const DANGER_TILE_OPACITY = { reach: 0.5, urgent: 0.9 } as const;
const URGENT_LOW = 0.6;
const URGENT_BEAT = pulseRate(PULSE_HZ.urgentBomb);

/**
 * The tile's opacity for a danger level: steady in reach; in the urgent last
 * stretch it beats with the bomb's own swell (under the flash limit), or
 * holds at its strongest with reduced motion.
 */
export function dangerTileOpacity(
  danger: CellDanger,
  seconds: number,
  reducedMotion: boolean
): number {
  if (danger === 'none') return 0;
  if (danger === 'reach') return DANGER_TILE_OPACITY.reach;
  if (reducedMotion) return DANGER_TILE_OPACITY.urgent;
  const beat = (1 + Math.sin(seconds * URGENT_BEAT)) / 2;
  return URGENT_LOW + (DANGER_TILE_OPACITY.urgent - URGENT_LOW) * beat;
}

// A whole cell, a little larger than the blast previews' urgent fill (0.84).
const TILE_GEOMETRY = new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2);
// The blast previews' settings (basic, transparent, no depth write) on an
// instanced mesh like theirs: their shader program, so the tile's first
// appearance compiles nothing. Only its opacity moves.
const TILE_MATERIAL = new THREE.MeshBasicMaterial({
  color: '#ef4444', transparent: true, opacity: 0, depthWrite: false,
});
TILE_MATERIAL.name = 'chase danger tile';
const TILE_MATRIX = new THREE.Matrix4();
const TILE_Y = 0.035;

declare global {
  interface Window {
    /** Under `?perf`: the chased fighter's danger and the tile's opacity as last drawn. */
    __bombermanChase?: { danger: CellDanger; opacity: number };
  }
}

/** Publishes what the tile drew for browser tests, under `?perf` only. */
function probe(danger: CellDanger, opacity: number) {
  if (!PERF_PROBE_ENABLED) return;
  // eslint-disable-next-line no-underscore-dangle
  const last = window.__bombermanChase;
  if (last?.danger !== danger || Math.abs(last.opacity - opacity) > 0.01) {
    // eslint-disable-next-line no-underscore-dangle
    window.__bombermanChase = { danger, opacity };
  }
}

type Clock = {
  bombs: GameEngineState['bombs'] | null;
  map: GameEngineState['map'] | null;
  players: GameEngineState['players'] | null;
  detonationMs: Map<string, number>;
};

function ChaseDangerTileBase({
  readState,
  reducedMotion,
}: {
  readState: () => GameEngineState | null;
  reducedMotion: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const clock = useRef<Clock>({
    bombs: null, map: null, players: null, detonationMs: new Map(),
  });
  const cell = useRef<string>('');
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (mesh) mesh.visible = false;
  }, []);
  useFrame(({ clock: frameClock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const state = readState();
    const fighter = chaseSight.playerId
      ? state?.players.find((player) => player.id === chaseSight.playerId && player.alive)
      : undefined;
    if (!state || !fighter || chaseSight.blend <= 0.01) {
      mesh.visible = false;
      probe('none', 0);
      return;
    }
    const stop = squareBlastStop(state);
    const times = clock.current;
    // Chains and fuses change only when a tick changes the bombs or the map.
    if (times.bombs !== state.bombs || times.map !== state.map || times.players !== state.players) {
      times.bombs = state.bombs;
      times.map = state.map;
      times.players = state.players;
      times.detonationMs = bombDetonationTimes(state.bombs, state.map, state.players, stop);
    }
    const x = Math.round(fighter.x);
    const y = Math.round(fighter.y);
    const { bombs, map, hazards } = state;
    const danger = cellDanger(x, y, bombs, map, times.detonationMs, hazards, stop);
    const beat = dangerTileOpacity(danger, frameClock.elapsedTime, reducedMotion);
    const opacity = beat * chaseSight.blend;
    mesh.visible = opacity > 0;
    probe(danger, opacity);
    if (!mesh.visible) return;
    TILE_MATERIAL.opacity = opacity;
    const at = `${x},${y}`;
    if (cell.current !== at) {
      cell.current = at;
      const [wx, , wz] = toWorld(x, y);
      mesh.setMatrixAt(0, TILE_MATRIX.makeTranslation(wx, TILE_Y, wz));
      mesh.instanceMatrix.needsUpdate = true;
    }
  });
  return (
    <instancedMesh
      ref={ref}
      args={[TILE_GEOMETRY, TILE_MATERIAL, 1]}
      frustumCulled={false}
      userData={{ chaseDangerTile: true }}
    />
  );
}

export const ChaseDangerTile = React.memo(ChaseDangerTileBase);
