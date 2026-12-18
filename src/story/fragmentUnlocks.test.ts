import {
  beforeEach, describe, expect, it,
} from 'vitest';
import {
  STORY_PROGRESS_KEY,
  STORY_PROGRESS_VERSION,
  clearUnlockNotices,
  completeCampaignStage,
  loadStoryProgress,
  recordCampaignDiscoveries,
  saveStoryProgress,
} from './progress';

const MIST_FRAGMENT = 'hiddenMist-archive-fragment';

describe('character fragments unlock shinobi (save v7)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('unlocks a shinobi the moment their last fragment is found, before the clear', () => {
    const { progress, unlocked } = recordCampaignDiscoveries('hiddenMist', [MIST_FRAGMENT]);

    expect(unlocked).toEqual(['itachi']);
    expect(progress.unlockedCharacters).toEqual(['deidara', 'itachi']);
    // The fragment counts for Itachi, whoever found it.
    expect(progress.fragments).toEqual({ itachi: 1 });
    expect(progress.completedStages).not.toContain('hiddenMist');
    // The hub shows the unlock card on the next visit, and it is saved.
    expect(progress.unlockNotices).toEqual(['itachi']);
    expect(loadStoryProgress().unlockedCharacters).toContain('itachi');
  });

  it('still unlocks a shinobi by clearing their village with no fragment found', () => {
    const progress = completeCampaignStage('hiddenMist', 'isobu');

    expect(progress.unlockedCharacters).toContain('itachi');
    expect(progress.fragments).toEqual({});
    expect(progress.unlockNotices).toEqual([]);
  });

  it('unlocks once when both happen: fragment first, then the clear', () => {
    recordCampaignDiscoveries('hiddenMist', [MIST_FRAGMENT]);
    const progress = completeCampaignStage('hiddenMist', 'isobu');

    expect(progress.unlockedCharacters.filter((id) => id === 'itachi')).toHaveLength(1);
    expect(progress.unlockNotices).toEqual(['itachi']);
  });

  it('gives no unlock moment for a shinobi already unlocked by the clear', () => {
    completeCampaignStage('hiddenMist', 'isobu');
    const { progress, unlocked } = recordCampaignDiscoveries('hiddenMist', [MIST_FRAGMENT]);

    expect(unlocked).toEqual([]);
    expect(progress.unlockNotices).toEqual([]);
    // The count still shows on the hub.
    expect(progress.fragments).toEqual({ itachi: 1 });
    expect(progress.unlockedCharacters.filter((id) => id === 'itachi')).toHaveLength(1);
  });

  it('unlocks no one for a fragment no shinobi owns, or for other secrets', () => {
    const { progress, unlocked } = recordCampaignDiscoveries('akatsukiHideout', [
      'akatsukiHideout-archive-fragment',
      'hiddenMist-scroll-cache',
      'hiddenMist-zetsu-burrow',
    ]);

    expect(unlocked).toEqual([]);
    expect(progress.unlockedCharacters).toEqual(['deidara']);
    expect(progress.fragments).toEqual({});
  });

  it('shows each unlock card once: the hub clears what it showed', () => {
    recordCampaignDiscoveries('hiddenLeaf', ['hiddenLeaf-archive-fragment']);
    recordCampaignDiscoveries('hiddenMist', [MIST_FRAGMENT]);
    expect(loadStoryProgress().unlockNotices).toEqual(['naruto', 'itachi']);

    clearUnlockNotices();
    const progress = loadStoryProgress();
    expect(progress.unlockNotices).toEqual([]);
    expect(progress.unlockedCharacters).toEqual(['deidara', 'naruto', 'itachi']);
  });
});

describe('story progress v7 migration', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  // A v6 save that found the Mist fragment (credited to Deidara, who found
  // it) and the hideout's, then lost the Mist mission: Itachi stayed locked.
  const v6Save = {
    version: 6,
    completedBosses: ['kurama', 'shukaku'],
    completedStages: ['hiddenLeaf', 'hiddenSand'],
    unlockedCharacters: ['deidara', 'naruto', 'gaara'],
    unlockedStages: ['hiddenLeaf', 'hiddenSand', 'hiddenMist'],
    unlockedUpgrades: ['extraClay', 'blastTraining', 'quickUltimate'],
    selectedUpgrade: 'extraClay',
    lastCharacter: 'deidara',
    lastStage: 'hiddenMist',
    currentFlowStep: 'exploration',
    objectiveProgress: {},
    missionResults: { hiddenLeaf: 'success', hiddenSand: 'success', hiddenMist: 'failed' },
    fragments: { deidara: 2 },
    reputation: { hiddenLeaf: 12, hiddenSand: 10, hiddenMist: 2 },
    discoveredSecrets: ['hiddenLeaf-scroll-cache', MIST_FRAGMENT, 'akatsukiHideout-archive-fragment'],
    rareScrolls: ['hiddenLeaf-scroll-cache'],
    storyCompleted: false,
    currency: 140,
    pack: [],
    upgradeRanks: {},
    paidClears: ['hiddenLeaf', 'hiddenSand'],
    paidSecrets: ['hiddenLeaf-scroll-cache', MIST_FRAGMENT],
    lastMission: null,
    completedRequests: [],
    stallSpend: null,
    claimedSecretSets: [],
    scarf: null,
    seenScenes: ['hiddenLeaf:before', 'hiddenLeaf:after'],
  };

  it('loads a v6 save with its fragments kept, and unlocks a shinobi whose count is met', () => {
    localStorage.setItem(STORY_PROGRESS_KEY, JSON.stringify(v6Save));

    const progress = loadStoryProgress();

    expect(progress.version).toBe(STORY_PROGRESS_VERSION);
    expect(progress.version).toBe(7);
    // Every found fragment is still found; the counts are per owner now.
    expect(progress.discoveredSecrets).toEqual(v6Save.discoveredSecrets);
    expect(progress.fragments).toEqual({ itachi: 1 });
    expect(progress.unlockedCharacters).toEqual(['deidara', 'naruto', 'gaara', 'itachi']);
    expect(progress.unlockNotices).toEqual(['itachi']);
    // Nothing else moved.
    expect(progress.completedStages).toEqual(['hiddenLeaf', 'hiddenSand']);
    expect(progress.currency).toBe(140);
    expect(progress.paidSecrets).toEqual(v6Save.paidSecrets);
    expect(progress.seenScenes).toEqual(v6Save.seenScenes);
    expect(progress.lastCharacter).toBe('deidara');
  });

  it('gives no unlock card when the shinobi was already unlocked, and none twice', () => {
    localStorage.setItem(STORY_PROGRESS_KEY, JSON.stringify({
      ...v6Save,
      unlockedCharacters: ['deidara', 'naruto', 'gaara', 'itachi'],
    }));
    expect(loadStoryProgress().unlockNotices).toEqual([]);

    // Saved as v7 once its card was shown, a reload unlocks nothing new.
    localStorage.setItem(STORY_PROGRESS_KEY, JSON.stringify(v6Save));
    saveStoryProgress({ ...loadStoryProgress(), unlockNotices: [] });
    const reloaded = loadStoryProgress();
    expect(reloaded.unlockNotices).toEqual([]);
    expect(reloaded.unlockedCharacters.filter((id) => id === 'itachi')).toHaveLength(1);
  });

  it('keeps a v7 save\'s pending cards, dropping ids that are not shinobi', () => {
    localStorage.setItem(STORY_PROGRESS_KEY, JSON.stringify({
      ...loadStoryProgress(),
      unlockedCharacters: ['deidara', 'gaara'],
      unlockNotices: ['gaara', 'kakashi', 'gaara', 7],
    }));

    expect(loadStoryProgress().unlockNotices).toEqual(['gaara']);
  });

  it('starts a save older than v4 with its fragments recounted too', () => {
    localStorage.setItem(STORY_PROGRESS_KEY, JSON.stringify({
      version: 3,
      unlockedCharacters: ['deidara'],
      unlockedStages: ['hiddenLeaf'],
      fragments: { deidara: 1 },
      discoveredSecrets: ['hiddenLeaf-archive-fragment'],
    }));

    const progress = loadStoryProgress();
    expect(progress.fragments).toEqual({ naruto: 1 });
    expect(progress.unlockedCharacters).toEqual(['deidara', 'naruto']);
    expect(progress.unlockNotices).toEqual(['naruto']);
  });
});
