import { raidRewardFor } from '../content/raidRewards';
import { loadStoryProgress, saveStoryProgress } from './progress';
import { raidRewardTotal, settleRaidReward } from './raidRewards';

// A won online raid pays each winner's own save from the server's result
// (the server keeps no accounts): the win's Embers every time, and the first
// clear's the first time this save wins that raid.

describe('raid rewards', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('pays a campaign clear\'s rate at each difficulty, harder paying more', () => {
    expect(raidRewardFor('story')).toEqual({ embers: 11, firstClearEmbers: 27 });
    expect(raidRewardFor('normal')).toEqual({ embers: 15, firstClearEmbers: 35 });
    expect(raidRewardFor('hard')).toEqual({ embers: 19, firstClearEmbers: 44 });
  });

  it('pays the first clear once per raid, the win every time, and each result once', () => {
    saveStoryProgress({ ...loadStoryProgress(), currency: 100 });
    const sand = { stageId: 'hiddenSand' as const, difficulty: 'normal' as const };

    const first = settleRaidReward({ ...sand, key: 'a1', reward: raidRewardFor('normal') });
    expect(first).toEqual({
      ...sand, key: 'a1', embers: 15, firstClearEmbers: 35
    });
    expect(raidRewardTotal(first)).toBe(50);
    expect(loadStoryProgress()).toMatchObject({
      currency: 150, raidClears: ['hiddenSand'], lastRaid: first,
    });

    // The same result again (a reload, a seat back at the result): no new pay.
    expect(settleRaidReward({ ...sand, key: 'a1', reward: raidRewardFor('normal') })).toEqual(first);
    expect(loadStoryProgress().currency).toBe(150);

    // The next win of the same raid pays the win only.
    const again = settleRaidReward({ ...sand, key: 'b2', reward: raidRewardFor('normal') });
    expect(again).toMatchObject({ embers: 15, firstClearEmbers: 0 });
    expect(loadStoryProgress()).toMatchObject({ currency: 165, raidClears: ['hiddenSand'] });

    // Another village's raid is a first clear of its own, here on Hard.
    const mist = settleRaidReward({
      key: 'c3', stageId: 'hiddenMist', difficulty: 'hard', reward: raidRewardFor('hard'),
    });
    expect(raidRewardTotal(mist)).toBe(63);
    expect(loadStoryProgress()).toMatchObject({
      currency: 228, raidClears: ['hiddenSand', 'hiddenMist'],
    });
  });

  it('never pays a broken amount', () => {
    const report = settleRaidReward({
      key: 'd4', stageId: 'hiddenLeaf', difficulty: 'story', reward: { embers: -3, firstClearEmbers: 2.7 },
    });
    expect(report).toMatchObject({ embers: 0, firstClearEmbers: 2 });
    expect(loadStoryProgress().currency).toBe(2);
  });
});
