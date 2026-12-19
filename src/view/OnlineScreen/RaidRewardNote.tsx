import React, { useEffect, useState } from 'react';
import { formatEmbers } from '../../content/hubShop';
import { DIFFICULTIES } from '../../engine/difficulty';
import type { RaidResultMessage } from '../../network/protocol';
import type { RaidRewardReport } from '../../story/progress';
import { raidRewardTotal, settleRaidReward } from '../../story/raidRewards';

/**
 * Pays a won raid into this device's save once the server's result says it
 * was won, and returns what it paid. Nothing is paid from the local state: a
 * lost raid, or no result yet, pays nothing.
 */
export function useRaidReward(result: RaidResultMessage | undefined): RaidRewardReport | null {
  const [paid, setPaid] = useState<RaidRewardReport | null>(null);
  useEffect(() => {
    if (!result?.won || !result.reward) return;
    try {
      setPaid(settleRaidReward({
        key: result.key,
        stageId: result.stageId,
        difficulty: result.difficulty,
        reward: result.reward,
      }));
    } catch {
      // No storage: the save cannot hold the reward, so none is shown.
    }
  }, [result]);
  // Only this result's pay: a rematch's start clears the result.
  return result?.won && paid?.key === result.key ? paid : null;
}

/** The raid result's reward line: what this device's save was paid. */
export function RaidRewardNote({ report }: { report: RaidRewardReport }) {
  const difficulty = DIFFICULTIES[report.difficulty].label;
  const detail = report.firstClearEmbers > 0
    ? `${report.embers} for the win on ${difficulty}, ${report.firstClearEmbers} for your first win of this raid.`
    : `For the win on ${difficulty}.`;
  return (
    <p role="status" aria-label="raid reward">
      <strong>{`+${formatEmbers(raidRewardTotal(report))}`}</strong>
      <br />
      {`${detail} Spend them in the village hub.`}
    </p>
  );
}
