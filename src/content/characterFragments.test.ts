import { describe, expect, it } from 'vitest';
import { CAMPAIGN_VILLAGES } from './campaign';
import { getCampaignMission } from './campaignMissions';
import {
  characterFragmentProgress,
  countCharacterFragments,
  fragmentCountText,
  fragmentSetOf,
  fragmentsFoundIn,
  fragmentsInSave,
  fragmentsOfClear,
  fragmentUnlocks,
  getCharacterFragmentSet,
  getFragmentSet,
  getFragmentSets,
  type MissionFragmentState,
} from './characterFragments';
import { SCARF_LOOKS } from './scarves';
import { STAGE_DEFINITIONS } from './stages';
import type { StageId } from './types';
import { VILLAGE_REQUESTS } from './villageRequests';
import { getVillageSecrets } from './villageSecrets';
import { gameReducer } from '../engine/reducer';
import { loadCampaignMapRows, parseMapRows } from '../engine/mapLoader';
import type { CampaignRuntimeState } from '../engine/types';
import { DEFAULT_STORY_PROGRESS, getStoryUpgrade } from '../story/progress';
import { getOfferedRequests } from '../story/villageVisit';

const MIST = [
  'hiddenMist-archive-fragment',
  'hiddenMist-zetsu-burrow',
  'hiddenMist-fragment-mini-boss',
  'hiddenMist-fragment-event',
  'hiddenMist-fragment-request',
];

// Every objective the boss arena waits on, directly or through another.
function gateObjectives(stageId: StageId): Set<string> {
  const mission = getCampaignMission(stageId)!;
  const needed = new Set<string>();
  const visit = (id: string) => {
    if (needed.has(id)) return;
    needed.add(id);
    mission.objectives.find((objective) => objective.id === id)?.requires?.forEach(visit);
  };
  mission.bossArena.requires?.forEach(visit);
  return needed;
}

describe('character fragment sets', () => {
  it('seals exactly five fragments in every village, one of each kind', () => {
    expect(getFragmentSets().map((set) => set.stageId))
      .toEqual(CAMPAIGN_VILLAGES.map((village) => village.stageId));
    getFragmentSets().forEach((set) => {
      expect(set.sources.map((source) => source.kind), set.stageId)
        .toEqual(['archive', 'burrow', 'miniBoss', 'event', 'request']);
      expect(set.needed, set.stageId).toBe(5);
    });
    // No fragment counts twice, here or across villages.
    const ids = getFragmentSets().flatMap((set) => set.sources.map((source) => source.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('puts every fragment in one playthrough of its own village, and again on a replay', () => {
    getFragmentSets().forEach(({ stageId, sources }) => {
      const mission = getCampaignMission(stageId)!;
      const gate = gateObjectives(stageId);
      const fresh = getOfferedRequests(stageId, DEFAULT_STORY_PROGRESS);
      // A replay at the top tier, that request still not done.
      const later = getOfferedRequests(stageId, {
        reputation: Object.fromEntries(STAGE_DEFINITIONS.map((stage) => [stage.id, 100])),
        completedRequests: VILLAGE_REQUESTS[stageId]
          .filter((request) => request.minTier !== 'stranger')
          .map((request) => request.id),
      });
      sources.forEach((source) => {
        if (source.secretId) {
          // A secret room of this mission (the layout tests reach each one),
          // hidden again on every attempt.
          expect(mission.hiddenAreas.map((area) => area.id), source.id).toContain(source.secretId);
          expect(mission.discoveredSecrets).toEqual([]);
        } else if (source.objectiveId) {
          // An objective the boss gate needs: no clear without it.
          expect(gate.has(source.objectiveId), source.id).toBe(true);
        } else {
          // On the board from the first visit, and until it is done.
          expect(fresh.map((request) => request.id), source.id).toContain(source.requestId);
          expect(later.map((request) => request.id), source.id).toContain(source.requestId);
        }
      });
    });
  });

  it('seals Itachi\'s five in the Hidden Mist, as the design asks', () => {
    const set = getCharacterFragmentSet('itachi')!;
    expect(set.stageId).toBe('hiddenMist');
    expect(set.sources.map((source) => source.id)).toEqual(MIST);
    expect(set.sources.map((source) => source.label)).toEqual([
      'Hunter-Nin Archive Fragment',
      'Canal Zetsu Burrow',
      'Confront Haku',
      'Protect Mist Relay Shrine through the Dense Fog',
      'Finish the board request "Harbour Lanterns"',
    ]);
    expect(fragmentSetOf('hiddenMist-zetsu-burrow')?.characterId).toBe('itachi');
    expect(fragmentSetOf('hiddenMist-scroll-cache')).toBeUndefined();
  });

  it('gives the Hideout\'s to Deidara\'s charm and the war\'s to the One Banner', () => {
    const hideout = getFragmentSet('akatsukiHideout')!;
    expect(hideout.characterId).toBe('deidara');
    expect(hideout.reward).toEqual({ kind: 'upgrade', upgradeId: 'sandGuard', name: 'Sand Guard Charm' });
    // The same upgrade the Hideout's clear pays, under its own name.
    expect(CAMPAIGN_VILLAGES.find((village) => village.stageId === 'akatsukiHideout')?.rewardUpgrade)
      .toBe('sandGuard');
    expect(getStoryUpgrade('sandGuard').name).toBe('Sand Guard Charm');
    const war = getFragmentSet('greatShinobiWar')!;
    expect(war.characterId).toBeNull();
    expect(war.reward).toEqual({ kind: 'scarf', scarfId: 'oneBanner', name: SCARF_LOOKS.oneBanner.name });
    expect(getCharacterFragmentSet('deidara')).toBeUndefined();
  });

  it('unlocks a shinobi at five found, not at four', () => {
    const four = MIST.slice(0, 4);
    expect(countCharacterFragments(four)).toEqual({ itachi: 4 });
    expect(fragmentUnlocks(four, ['deidara'])).toEqual([]);
    expect(fragmentUnlocks(MIST, ['deidara'])).toEqual(['itachi']);
    expect(fragmentUnlocks(MIST, ['deidara', 'itachi'])).toEqual([]);
    const itachi = characterFragmentProgress('itachi', four);
    expect(itachi).toEqual({ found: 4, needed: 5, stageId: 'hiddenMist' });
    expect(fragmentCountText(itachi!)).toBe('4/5 fragments');
    expect(characterFragmentProgress('deidara', four)).toBeNull();
  });

  it('reads what a save already proves: rooms found, requests done, and a clear', () => {
    expect(fragmentsInSave(
      ['hiddenMist-archive-fragment', 'hiddenMist-scroll-cache', 'hiddenLeaf-zetsu-burrow'],
      ['mist-ferry-lamps', 'mist-snagged-nets']
    )).toEqual(['hiddenLeaf-zetsu-burrow', 'hiddenMist-archive-fragment', 'hiddenMist-fragment-request']);
    expect(fragmentsOfClear('hiddenMist'))
      .toEqual(['hiddenMist-fragment-mini-boss', 'hiddenMist-fragment-event']);
  });

  it('finds them in a real mission as its rooms, objectives and request complete', () => {
    const stage = STAGE_DEFINITIONS.find((item) => item.id === 'hiddenMist')!;
    const state = gameReducer(null, {
      type: 'INIT',
      config: {
        mode: 'solo',
        numPlayers: 1,
        totalRounds: 1,
        selectedMap: stage.mapId,
        stageId: 'hiddenMist',
        selectedCharacters: ['sasuke', 'sasuke'],
        map: parseMapRows(loadCampaignMapRows(stage.mapId)),
        seed: 7,
        village: { reputationTier: 'stranger', embers: 0, offeredRequestIds: ['mist-ferry-lamps'] },
      },
    })!;
    // The engine's own state fits the shape this reads.
    const campaign: CampaignRuntimeState = state.campaign!;
    const start: MissionFragmentState = campaign;
    expect(fragmentsFoundIn(start)).toEqual([]);

    const complete = (kind: string) => campaign.objectives.map((objective) => (
      objective.kind === kind ? { ...objective, status: 'complete' as const } : objective
    ));
    expect(fragmentsFoundIn({
      ...campaign,
      discoveredSecrets: ['hiddenMist-zetsu-burrow', 'hiddenMist-scroll-cache'],
      objectives: complete('defense'),
    })).toEqual(['hiddenMist-zetsu-burrow', 'hiddenMist-fragment-event']);
    // An accepted request is not done; a finished one is.
    const request = (status: 'accepted' | 'complete') => ({
      ...campaign.village!,
      requests: campaign.village!.requests.map((item) => ({ ...item, status })),
    });
    expect(fragmentsFoundIn({ ...campaign, village: request('accepted') })).toEqual([]);
    expect(fragmentsFoundIn({
      ...campaign,
      objectives: complete('miniBoss'),
      village: request('complete'),
    })).toEqual(['hiddenMist-fragment-mini-boss', 'hiddenMist-fragment-request']);
  });

  it('tells the Secrets tracker whose fragment each room holds', () => {
    const [, archive, burrow] = getVillageSecrets('hiddenMist');
    expect(archive.gives).toMatch(
      /^A Character Fragment, one of Itachi's 5: find them all to unlock Itachi\. It also fills/
    );
    expect(burrow.gives).toMatch(
      /Beat it for the room\. Finding it is also a Character Fragment, one of Itachi's 5: find them all to unlock Itachi\.$/
    );
    expect(getVillageSecrets('akatsukiHideout')[1].gives)
      .toMatch(/one of Deidara's 5: find them all to unlock his Sand Guard Charm\./);
    expect(getVillageSecrets('greatShinobiWar')[1].gives)
      .toMatch(/one of the war's 5: find them all to weave the One Banner scarf\./);
  });
});
