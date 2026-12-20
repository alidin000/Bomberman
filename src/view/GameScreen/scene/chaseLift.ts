/* eslint-disable no-param-reassign -- moves a scene group, once a frame */
import { RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { chaseSight } from './chaseCamera';

/**
 * How much taller the scenery stands in the chase view than overhead. The
 * overhead view's buildings rise to about a fighter's head (city eaves 1.15
 * to 1.4, the figure's head 1.15): a street from above, a toy town from
 * behind the fighter. In the chase view each kind below stands its one
 * factor taller, wherever the camera is: it is a 3D view, so what a building
 * hides stays hidden (the fighter's red danger tile still shows where they
 * stand). They grow upward only: every wall keeps its cell's footprint, and
 * the board's blocks and crates keep their heights. The overhead view
 * (blend 0) draws exactly what it did; between the two, the height follows
 * the camera's blend.
 */
export const CHASE_LIFT = {
  /**
   * Buildings on the board's walls (cities and villages). Round 10's
   * occlusion harness, landscape: at 1.1 no fighter starts a round wholly
   * hidden behind the border (Hidden Stone does from 1.15, Hidden Cloud from
   * 1.2), and over a match a city hides the fighter wholly 2.4% of the time
   * (1.5% at 1, 3.5% at 1.25, 11.4% at 1.5); a village never does.
   */
  buildings: 1.1,
  /** The city's outskirts, beyond the board's border: they hide no fighter. */
  outskirts: 1.5,
  /** The off-grid landmarks round the board and the far skyline. */
  landmarks: 1.5,
} as const;

/** The height scale at a chase blend: 1 overhead, `full` in the chase view. */
export function chaseLift(full: number, blend: number): number {
  return 1 + (full - 1) * Math.min(1, Math.max(0, blend));
}

/**
 * Scales a group's height (never its width) with the chase blend, from
 * `baseY` up: one matrix a frame, so its meshes, their shadows and their
 * culling bounds all follow with no vertex rewritten and no program built.
 */
export function useChaseLift(ref: RefObject<THREE.Object3D>, full: number, baseY = 0): void {
  useFrame(() => {
    const group = ref.current;
    if (!group) return;
    const lift = chaseLift(full, chaseSight.blend);
    if (group.scale.y === lift) return;
    group.scale.y = lift;
    group.position.y = baseY * (1 - lift);
  });
}
