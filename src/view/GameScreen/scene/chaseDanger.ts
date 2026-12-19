import type { BossHazard, GameEngineState } from '../../../engine/types';
import { BlastStop, FUSE_URGENT_MS, blastCells } from './bombFuse';
import { hazardWarningRemainingMs } from './hazardWarning';

/**
 * How much danger one floor cell is in, for the chased fighter's own tile:
 * none; inside a lit bomb's blast or under a boss strike's telegraph
 * ('reach'); or that blast (chains included) or strike is FUSE_URGENT_MS or
 * less from hitting ('urgent').
 */
export type CellDanger = 'none' | 'reach' | 'urgent';

export function cellDanger(
  x: number,
  y: number,
  bombs: GameEngineState['bombs'],
  map: GameEngineState['map'],
  detonationMs: ReadonlyMap<string, number>,
  hazards: readonly BossHazard[],
  stop?: BlastStop
): CellDanger {
  // Milliseconds until each hit on this cell; Infinity is a held remote bomb.
  const hits = [
    ...hazards
      .filter((hazard) => Math.round(hazard.x) === x && Math.round(hazard.y) === y)
      .map(hazardWarningRemainingMs),
    ...bombs
      // A bomb reaches no further than its range along its row or its column.
      .filter((bomb) => (bomb.x === x || bomb.y === y)
        && Math.abs(bomb.x - x) + Math.abs(bomb.y - y) <= bomb.range
        && blastCells(bomb, map, stop).some((cell) => cell.x === x && cell.y === y))
      .map((bomb) => detonationMs.get(bomb.id) ?? bomb.ticksRemaining),
  ];
  if (hits.length === 0) return 'none';
  return Math.min(...hits) <= FUSE_URGENT_MS ? 'urgent' : 'reach';
}
