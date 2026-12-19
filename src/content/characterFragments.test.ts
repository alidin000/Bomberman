import { describe, expect, it } from 'vitest';
import { CAMPAIGN_VILLAGES } from './campaign';
import { getCampaignMission } from './campaignMissions';
import {
  characterFragmentProgress,
  countCharacterFragments,
  fragmentCountText,
  fragmentSetOf,
  fragmentUnlocks,
  getCharacterFragmentSet,
  getCharacterFragmentSets,
} from './characterFragments';
import { getVillageSecrets } from './villageSecrets';

describe('character fragment sets', () => {
  it('gives every shinobi a village unlocks a fragment count the campaign can meet', () => {
    const rewarded = CAMPAIGN_VILLAGES.flatMap((village) => (
      village.rewardCharacter ? [village.rewardCharacter] : []
    ));
    expect(getCharacterFragmentSets().map((set) => set.characterId)).toEqual(rewarded);
    getCharacterFragmentSets().forEach((set) => {
      const rooms = getCampaignMission(set.stageId)?.hiddenAreas
        .filter((area) => area.kind === 'fragment')
        .map((area) => area.id) ?? [];
      // Never more than the village's fragment rooms hold, and at least one.
      expect(set.needed, set.characterId).toBeGreaterThanOrEqual(1);
      expect(set.needed, set.characterId).toBeLessThanOrEqual(rooms.length);
      set.secretIds.forEach((id) => expect(rooms).toContain(id));
    });
    // The starter needs none; no fragment counts for two shinobi.
    expect(getCharacterFragmentSet('deidara')).toBeUndefined();
    const ids = getCharacterFragmentSets().flatMap((set) => set.secretIds);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('seals Itachi\'s fragments in the Hidden Mist, as the design asks', () => {
    expect(getCharacterFragmentSet('itachi')).toEqual({
      characterId: 'itachi',
      stageId: 'hiddenMist',
      secretIds: ['hiddenMist-archive-fragment'],
      needed: 1,
    });
    expect(fragmentSetOf('hiddenMist-archive-fragment')?.characterId).toBe('itachi');
    expect(fragmentSetOf('akatsukiHideout-archive-fragment')).toBeUndefined();
    expect(fragmentSetOf('hiddenMist-scroll-cache')).toBeUndefined();
  });

  it('counts found fragments per owner and unlocks only locked shinobi whose count is met', () => {
    const found = ['hiddenMist-archive-fragment', 'hiddenLeaf-archive-fragment', 'akatsukiHideout-archive-fragment'];
    expect(countCharacterFragments(found)).toEqual({ naruto: 1, itachi: 1 });
    expect(fragmentUnlocks(found, ['deidara'])).toEqual(['naruto', 'itachi']);
    expect(fragmentUnlocks(found, ['deidara', 'naruto', 'itachi'])).toEqual([]);
    expect(fragmentUnlocks([], ['deidara'])).toEqual([]);
    const itachi = characterFragmentProgress('itachi', found);
    expect(itachi).toEqual({ found: 1, needed: 1, stageId: 'hiddenMist' });
    expect(fragmentCountText(itachi!)).toBe('1/1 fragments');
    expect(characterFragmentProgress('deidara', found)).toBeNull();
  });

  it('tells the Secrets tracker which shinobi a village fragment unlocks', () => {
    expect(getVillageSecrets('hiddenMist')[1].gives)
      .toMatch(/^A Character Fragment of Itachi: finding it unlocks Itachi\./);
    // The war's fragment belongs to no shinobi: it keeps the plain line.
    expect(getVillageSecrets('greatShinobiWar')[1].gives)
      .toMatch(/^A Character Fragment: fills your ultimate/);
  });
});
