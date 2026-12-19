import {
  beforeEach, describe, expect, it,
} from 'vitest';
import {
  STORY_PROGRESS_KEY,
  STORY_PROGRESS_VERSION,
  clearNewShinobi,
  clearUnlockNotices,
  completeCampaignStage,
  loadStoryProgress,
  recordCampaignDiscoveries,
  saveStoryProgress,
} from './progress';
import { scarfOptions } from './villageRewards';
import { unlockedScarves } from './villageVisit';

const MIST_ROOMS = ['hiddenMist-archive-fragment', 'hiddenMist-zetsu-burrow'];
const MIST_MATCH = [
  'hiddenMist-fragment-mini-boss',
  'hiddenMist-fragment-event',
  'hiddenMist-fragment-request',
];

// Four of Itachi's five: both rooms, the mini-boss and the event.
function findFourMist() {
  return recordCampaignDiscoveries('hiddenMist', MIST_ROOMS, MIST_MATCH.slice(0, 2));
}

describe('character fragments unlock shinobi (save v7)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('unlocks a shinobi at their fifth fragment, before the clear, and not at the fourth', () => {
    const four = findFourMist();
    expect(four.unlocked).toEqual([]);
    expect(four.progress.fragments).toEqual({ itachi: 4 });
    expect(four.progress.unlockedCharacters).toEqual(['deidara']);
    // Rooms pay reputation as secrets; the match's fragments pay nothing more.
    expect(four.progress.reputation).toEqual({ hiddenMist: 2 });

    const { progress, unlocked } = recordCampaignDiscoveries('hiddenMist', MIST_ROOMS, MIST_MATCH);
    expect(unlocked).toEqual(['hiddenMist']);
    expect(progress.unlockedCharacters).toEqual(['deidara', 'itachi']);
    expect(progress.fragments).toEqual({ itachi: 5 });
    expect(progress.completedStages).not.toContain('hiddenMist');
    expect(progress.reputation).toEqual({ hiddenMist: 2 });
    // The hub's card and the deck's "New", saved.
    expect(progress.unlockNotices).toEqual(['hiddenMist']);
    expect(progress.newShinobi).toEqual(['itachi']);
    expect(loadStoryProgress().unlockedCharacters).toContain('itachi');
  });

  it('keeps fragments found in a lost attempt, so a replay finishes the count', () => {
    findFourMist();
    // The replay finds the request; what it repeats counts once.
    const { progress, unlocked } = recordCampaignDiscoveries('hiddenMist', MIST_ROOMS, [MIST_MATCH[2]]);
    expect(unlocked).toEqual(['hiddenMist']);
    expect(progress.foundFragments).toHaveLength(5);
  });

  it('still unlocks a shinobi by clearing their village with no fragment found', () => {
    const progress = completeCampaignStage('hiddenMist', 'isobu');

    expect(progress.unlockedCharacters).toContain('itachi');
    expect(progress.fragments).toEqual({});
    expect(progress.unlockNotices).toEqual([]);
    // The deck still marks them new.
    expect(progress.newShinobi).toEqual(['itachi']);
  });

  it('unlocks once when both happen: fragments first, then the clear', () => {
    recordCampaignDiscoveries('hiddenMist', MIST_ROOMS, MIST_MATCH);
    const progress = completeCampaignStage('hiddenMist', 'isobu');

    expect(progress.unlockedCharacters.filter((id) => id === 'itachi')).toHaveLength(1);
    expect(progress.unlockNotices).toEqual(['hiddenMist']);
    expect(progress.newShinobi).toEqual(['itachi']);
  });

  it('gives no unlock moment for a shinobi the clear already unlocked', () => {
    completeCampaignStage('hiddenMist', 'isobu');
    clearNewShinobi();
    const { progress, unlocked } = recordCampaignDiscoveries('hiddenMist', MIST_ROOMS, MIST_MATCH);

    expect(unlocked).toEqual([]);
    expect(progress.unlockNotices).toEqual([]);
    expect(progress.newShinobi).toEqual([]);
    // The count still shows on the hub.
    expect(progress.fragments).toEqual({ itachi: 5 });
  });

  it('unlocks Deidara\'s Sand Guard Charm from the Hideout\'s five, before its clear', () => {
    const { progress, unlocked } = recordCampaignDiscoveries(
      'akatsukiHideout',
      ['akatsukiHideout-archive-fragment', 'akatsukiHideout-zetsu-burrow'],
      [
        'akatsukiHideout-fragment-mini-boss',
        'akatsukiHideout-fragment-event',
        'akatsukiHideout-fragment-request',
      ]
    );
    expect(unlocked).toEqual(['akatsukiHideout']);
    expect(progress.unlockedUpgrades).toContain('sandGuard');
    expect(progress.fragments).toEqual({ deidara: 5 });
    // No shinobi changed hands.
    expect(progress.unlockedCharacters).toEqual(['deidara']);
    expect(progress.newShinobi).toEqual([]);
    // The clear after it pays the same charm once.
    const cleared = completeCampaignStage('akatsukiHideout', 'matatabi');
    expect(cleared.unlockedUpgrades.filter((id) => id === 'sandGuard')).toHaveLength(1);
  });

  it('weaves the One Banner scarf from the war\'s five, once', () => {
    const fourth = recordCampaignDiscoveries(
      'greatShinobiWar',
      ['greatShinobiWar-archive-fragment', 'greatShinobiWar-zetsu-burrow'],
      ['greatShinobiWar-fragment-mini-boss', 'greatShinobiWar-fragment-event']
    );
    expect(unlockedScarves(fourth.progress)).not.toContain('oneBanner');
    expect(scarfOptions(fourth.progress).at(-1)).toEqual({
      id: 'oneBanner',
      unlocked: false,
      needs: 'Find all five Great Shinobi War character fragments',
    });

    const { progress, unlocked } = recordCampaignDiscoveries(
      'greatShinobiWar',
      [],
      ['greatShinobiWar-fragment-request']
    );
    expect(unlocked).toEqual(['greatShinobiWar']);
    expect(unlockedScarves(progress)).toContain('oneBanner');
    expect(progress.unlockNotices).toEqual(['greatShinobiWar']);
    // Found again on a replay, it gives nothing new.
    clearUnlockNotices();
    const again = recordCampaignDiscoveries(
      'greatShinobiWar',
      ['greatShinobiWar-scroll-cache'],
      ['greatShinobiWar-fragment-request']
    );
    expect(again.unlocked).toEqual([]);
    expect(loadStoryProgress().unlockNotices).toEqual([]);
  });

  it('ignores ids that are not fragments, and secrets that are not fragment rooms', () => {
    const { progress, unlocked } = recordCampaignDiscoveries(
      'hiddenMist',
      ['hiddenMist-scroll-cache'],
      ['hiddenMist-fragment-nowhere']
    );
    expect(unlocked).toEqual([]);
    expect(progress.foundFragments).toEqual([]);
    expect(progress.fragments).toEqual({});
  });

  it('shows each unlock card once, and each "New" until the deck shows it', () => {
    recordCampaignDiscoveries('hiddenLeaf', ['hiddenLeaf-archive-fragment', 'hiddenLeaf-zetsu-burrow'], [
      'hiddenLeaf-fragment-mini-boss', 'hiddenLeaf-fragment-event', 'hiddenLeaf-fragment-request',
    ]);
    recordCampaignDiscoveries('hiddenMist', MIST_ROOMS, MIST_MATCH);
    expect(loadStoryProgress().unlockNotices).toEqual(['hiddenLeaf', 'hiddenMist']);
    expect(loadStoryProgress().newShinobi).toEqual(['naruto', 'itachi']);

    clearUnlockNotices();
    expect(loadStoryProgress().unlockNotices).toEqual([]);
    // The hub's card does not clear the deck's badge.
    expect(loadStoryProgress().newShinobi).toEqual(['naruto', 'itachi']);
    clearNewShinobi();
    const progress = loadStoryProgress();
    expect(progress.newShinobi).toEqual([]);
    expect(progress.unlockedCharacters).toEqual(['deidara', 'naruto', 'itachi']);
  });
});

describe('story progress v7 migration', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  // A v6 save: Leaf and Sand cleared, the Mist mission lost after its archive
  // room and burrow were found and its lantern request was done. The Mist
  // fragment was credited to Deidara, who found it. Itachi stayed locked.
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
    discoveredSecrets: ['hiddenLeaf-scroll-cache', ...MIST_ROOMS],
    rareScrolls: ['hiddenLeaf-scroll-cache'],
    storyCompleted: false,
    currency: 140,
    pack: [],
    upgradeRanks: {},
    paidClears: ['hiddenLeaf', 'hiddenSand'],
    paidSecrets: ['hiddenLeaf-scroll-cache', ...MIST_ROOMS],
    lastMission: null,
    completedRequests: ['mist-ferry-lamps'],
    stallSpend: null,
    claimedSecretSets: [],
    scarf: null,
    seenScenes: ['hiddenLeaf:before', 'hiddenLeaf:after'],
  };

  it('keeps every fragment a v6 save proves, and credits each cleared village\'s fights', () => {
    localStorage.setItem(STORY_PROGRESS_KEY, JSON.stringify(v6Save));

    const progress = loadStoryProgress();

    expect(progress.version).toBe(STORY_PROGRESS_VERSION);
    expect(progress.version).toBe(7);
    expect(progress.discoveredSecrets).toEqual(v6Save.discoveredSecrets);
    // Mist: both rooms and the request. Leaf and Sand: mini-boss and event.
    expect(progress.fragments).toEqual({ naruto: 2, gaara: 2, itachi: 3 });
    expect(progress.foundFragments).toEqual(expect.arrayContaining([
      ...MIST_ROOMS, 'hiddenMist-fragment-request',
      'hiddenLeaf-fragment-mini-boss', 'hiddenLeaf-fragment-event',
    ]));
    // Three of five is not enough: Itachi stays locked, no card, no "New".
    expect(progress.unlockedCharacters).toEqual(['deidara', 'naruto', 'gaara']);
    expect(progress.unlockNotices).toEqual([]);
    expect(progress.newShinobi).toEqual([]);
    // Nothing else moved.
    expect(progress.completedStages).toEqual(['hiddenLeaf', 'hiddenSand']);
    expect(progress.currency).toBe(140);
    expect(progress.paidSecrets).toEqual(v6Save.paidSecrets);
    expect(progress.seenScenes).toEqual(v6Save.seenScenes);
  });

  it('keeps a shinobi unlocked under the old one-fragment rule, with fewer than five', () => {
    // As an unreleased v7 build wrote it: Itachi unlocked by his one fragment.
    localStorage.setItem(STORY_PROGRESS_KEY, JSON.stringify({
      ...v6Save,
      version: 7,
      unlockedCharacters: ['deidara', 'naruto', 'gaara', 'itachi'],
      discoveredSecrets: ['hiddenMist-archive-fragment'],
      completedRequests: [],
      unlockNotices: ['itachi'],
    }));
    const progress = loadStoryProgress();
    expect(progress.unlockedCharacters).toContain('itachi');
    expect(progress.fragments.itachi).toBe(1);
    // Its old shinobi-id card is dropped: cards are per village now.
    expect(progress.unlockNotices).toEqual([]);
  });

  it('gives the reward when the proven fragments make five, and only once', () => {
    // The war cleared, both its rooms found and its request done.
    localStorage.setItem(STORY_PROGRESS_KEY, JSON.stringify({
      ...v6Save,
      completedStages: [...v6Save.completedStages, 'greatShinobiWar'],
      discoveredSecrets: ['greatShinobiWar-archive-fragment', 'greatShinobiWar-zetsu-burrow'],
      completedRequests: ['war-supply-bundles'],
    }));
    const progress = loadStoryProgress();
    expect(progress.unlockNotices).toEqual(['greatShinobiWar']);
    expect(unlockedScarves(progress)).toContain('oneBanner');

    // Saved once its card was shown, a reload gives nothing new.
    saveStoryProgress({ ...progress, unlockNotices: [] });
    expect(loadStoryProgress().unlockNotices).toEqual([]);
    expect(unlockedScarves(loadStoryProgress())).toContain('oneBanner');
  });

  it('keeps a v7 save\'s pending cards and "New" marks, dropping unknown ids', () => {
    localStorage.setItem(STORY_PROGRESS_KEY, JSON.stringify({
      ...loadStoryProgress(),
      unlockedCharacters: ['deidara', 'gaara'],
      foundFragments: ['hiddenSand-fragment-event', 'nowhere', 7],
      unlockNotices: ['hiddenSand', 'hiddenLeaf', 'konoha', 7],
      newShinobi: ['gaara', 'kakashi', 'gaara'],
    }));

    const progress = loadStoryProgress();
    expect(progress.foundFragments).toEqual(['hiddenSand-fragment-event']);
    expect(progress.unlockNotices).toEqual(['hiddenSand', 'hiddenLeaf']);
    expect(progress.newShinobi).toEqual(['gaara']);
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
    expect(progress.unlockedCharacters).toEqual(['deidara']);
    expect(progress.foundFragments).toEqual(['hiddenLeaf-archive-fragment']);
  });
});
