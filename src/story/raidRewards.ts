// Paying a won online boss raid into this device's save. The room server
// keeps no accounts, so its result message names the reward
// (network/protocol.ts) and each winner's save pays itself from it.
import type { StageId } from '../content';
import type { RaidReward } from '../content/raidRewards';
import type { DifficultyId } from '../engine/difficulty';
import {
  RaidRewardReport,
  loadStoryProgress,
  saveStoryProgress,
} from './progress';

/** A won raid as the server reported it. */
export interface RaidWin {
  key: string;
  stageId: StageId;
  difficulty: DifficultyId;
  reward: RaidReward;
}

function wholeAmount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

export function raidRewardTotal(report: RaidRewardReport): number {
  return report.embers + report.firstClearEmbers;
}

/**
 * Pays a won raid's Embers: the win's, plus the first clear's if this save
 * never won that village's raid before. The same raid (`key`) pays once; a
 * second call returns what it paid.
 */
export function settleRaidReward(win: RaidWin): RaidRewardReport {
  const progress = loadStoryProgress();
  if (progress.lastRaid?.key === win.key) return progress.lastRaid;
  const firstClear = !progress.raidClears.includes(win.stageId);
  const report: RaidRewardReport = {
    key: win.key,
    stageId: win.stageId,
    difficulty: win.difficulty,
    embers: wholeAmount(win.reward.embers),
    firstClearEmbers: firstClear ? wholeAmount(win.reward.firstClearEmbers) : 0,
  };
  saveStoryProgress({
    ...progress,
    currency: progress.currency + raidRewardTotal(report),
    raidClears: firstClear ? [...progress.raidClears, win.stageId] : progress.raidClears,
    lastRaid: report,
  });
  return report;
}
