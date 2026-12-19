import type { DifficultyId } from '../engine/difficulty';
import { DIFFICULTY_REWARD_SCALE, MISSION_REWARDS } from './hubShop';

/**
 * What a won boss raid pays each winner, in Embers. The room server sends it
 * in the raid's result (network/protocol.ts), because it keeps no accounts:
 * each winner's own save pays it (story/raidRewards.ts).
 */
export interface RaidReward {
  /** Paid on every win. */
  embers: number;
  /** Paid on top, the first time this save wins this raid. */
  firstClearEmbers: number;
}

/**
 * A raid win pays what a campaign clear pays, at the same difficulty scale:
 * the repeat rate on every win, and the first clear's rate the first time a
 * save beats that raid.
 */
export function raidRewardFor(difficulty: DifficultyId): RaidReward {
  const scale = DIFFICULTY_REWARD_SCALE[difficulty] ?? 1;
  const embers = Math.round(MISSION_REWARDS.repeatClear * scale);
  return {
    embers,
    firstClearEmbers: Math.round(MISSION_REWARDS.firstClear * scale) - embers,
  };
}
