/* eslint-disable react/no-unknown-property */
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils';
import type { ArenaRulesState, Point } from '../../../engine/types';
import { toWorld } from './sceneSpace';

// The arena rules' marked crates (engine/arenaModifiers.ts), told apart by
// shape, not colour alone: a volatile crate carries an orange warning
// triangle, a powder crate a red disc, each on an ink plate, laid on the
// crate's top. One merged mesh per shape keeps it to four draw calls
// however many crates are marked; the geometry is rebuilt only when a crate
// lights or bursts. Transparent basic materials only, which the shader
// warmup already compiles, so nothing compiles mid-match.

// Just above the tallest crate (0.66) so it reads from the match camera.
const MARK_HEIGHT = 0.72;

const VOLATILE_MATERIAL = new THREE.MeshBasicMaterial({
  color: '#f97316', transparent: true, opacity: 0.96,
});
const POWDER_MATERIAL = new THREE.MeshBasicMaterial({
  color: '#dc2626', transparent: true, opacity: 0.96,
});
const INK_MATERIAL = new THREE.MeshBasicMaterial({
  color: '#211d1a', transparent: true, opacity: 0.9,
});

type Shape = { radius: number; segments: number; theta: number };

// A triangle pointing up the screen for volatile crates; a disc for powder.
const VOLATILE_SHAPE: Shape = { radius: 0.3, segments: 3, theta: Math.PI / 2 };
const POWDER_SHAPE: Shape = { radius: 0.24, segments: 20, theta: 0 };
const INK_GROWTH = 0.07;
// The colour sits a hair above its ink plate, so the two never z-fight.
const MARK_LIFT: [number, number, number] = [0, 0.005, 0];

// Flat on the ground plane facing up, centred on each cell.
function markGeometry(cells: readonly Point[], shape: Shape): THREE.BufferGeometry | null {
  if (cells.length === 0) return null;
  const parts = cells.map(({ x, y }) => {
    const [wx, , wz] = toWorld(x, y);
    const part = new THREE.CircleGeometry(shape.radius, shape.segments, shape.theta);
    part.rotateX(-Math.PI / 2);
    part.translate(wx, MARK_HEIGHT, wz);
    return part;
  });
  const merged = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  return merged;
}

function useMarkGeometry(cells: readonly Point[], shape: Shape) {
  const geometry = useMemo(() => markGeometry(cells, shape), [cells, shape]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  return geometry;
}

const VOLATILE_INK: Shape = { ...VOLATILE_SHAPE, radius: VOLATILE_SHAPE.radius + INK_GROWTH * 2 };
const POWDER_INK: Shape = { ...POWDER_SHAPE, radius: POWDER_SHAPE.radius + INK_GROWTH };

export function ArenaRuleMarkers({ rules }: { rules: ArenaRulesState }) {
  const volatileCells = rules.volatile;
  const powderCells = rules.powder;
  const volatile = useMarkGeometry(volatileCells, VOLATILE_SHAPE);
  const volatileInk = useMarkGeometry(volatileCells, VOLATILE_INK);
  const powder = useMarkGeometry(powderCells, POWDER_SHAPE);
  const powderInk = useMarkGeometry(powderCells, POWDER_INK);
  return (
    <group name="arena-rule-marks">
      {volatileInk && <mesh geometry={volatileInk} material={INK_MATERIAL} renderOrder={3} />}
      {volatile && (
        <mesh
          geometry={volatile}
          material={VOLATILE_MATERIAL}
          position={MARK_LIFT}
          renderOrder={4}
        />
      )}
      {powderInk && <mesh geometry={powderInk} material={INK_MATERIAL} renderOrder={3} />}
      {powder && (
        <mesh geometry={powder} material={POWDER_MATERIAL} position={MARK_LIFT} renderOrder={4} />
      )}
    </group>
  );
}
