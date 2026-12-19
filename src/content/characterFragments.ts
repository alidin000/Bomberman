// Character fragments (PRD §23: "Itachi, need 5 fragments, found in Mist
// Village"). Every village seals five fragments in its own mission, each
// found a different way:
//   1. its archive room (the secret room with the fragment on the floor),
//   2. its Zetsu burrow (the secret room with the elite ambush),
//   3. its mini-boss, beaten,
//   4. its village event, held through: the defense waves are where it hits,
//   5. its first board request (the Stranger one), finished.
// All five are in every attempt: the rooms stay hidden on a replay, the
// objectives come back, and the request stays on the board until it is done
// in a won mission. Finding all five of a village's fragments gives its
// reward, and so does clearing the village, whichever comes first.
//
// The five rewarding villages' fragments unlock their shinobi: Itachi's are
// in the Hidden Mist. Deidara starts unlocked and the Akatsuki Hideout pays
// his upgrade (campaign.ts "Deidara Upgrade"), so the Hideout's fragments are
// his and unlock the Sand Guard Charm early. The war rewards no one; its
// fragments weave the One Banner scarf.
import { CAMPAIGN_VILLAGES, type CampaignVillageDefinition } from './campaign';
import { getCampaignEvent } from './campaignEvents';
import { getCampaignMission } from './campaignMissions';
import { getCharacterDefinition } from './characters';
import { VILLAGE_REQUESTS } from './villageRequests';
import type { CharacterId, StageId } from './types';

export type FragmentSourceKind = 'archive' | 'burrow' | 'miniBoss' | 'event' | 'request';

export interface FragmentSource {
  // Saved once found (StoryProgress.foundFragments). A secret room's is its
  // secret id, so the rooms a save found before v7 count as found.
  id: string;
  kind: FragmentSourceKind;
  // What finds it in the mission: stepping into the secret room, completing
  // the objective, or finishing the request.
  secretId?: string;
  objectiveId?: string;
  requestId?: string;
  // Where to look, for the hub's list ("Confront Zabuza").
  label: string;
}

export type FragmentReward =
  | { kind: 'shinobi'; characterId: CharacterId }
  // The name is the story upgrade's (story/progress.ts STORY_UPGRADES).
  | {
    kind: 'upgrade';
    upgradeId: NonNullable<CampaignVillageDefinition['rewardUpgrade']>;
    name: string;
  }
  | { kind: 'scarf'; scarfId: 'oneBanner'; name: string };

export interface FragmentSet {
  // The village whose mission holds them.
  stageId: StageId;
  // Whose fragments they are: the shinobi they unlock, or Deidara in the
  // Hideout. The war's are no one's.
  characterId: CharacterId | null;
  reward: FragmentReward;
  sources: readonly FragmentSource[];
  // How many give the reward: all of them, so the count is always reachable.
  needed: number;
}

// The two villages that reward no shinobi.
const OTHER_REWARDS: Partial<Record<StageId, Pick<FragmentSet, 'characterId' | 'reward'>>> = {
  akatsukiHideout: {
    characterId: 'deidara',
    reward: { kind: 'upgrade', upgradeId: 'sandGuard', name: 'Sand Guard Charm' },
  },
  greatShinobiWar: {
    characterId: null,
    reward: { kind: 'scarf', scarfId: 'oneBanner', name: 'One Banner scarf' },
  },
};

function sourcesOf(stageId: StageId): FragmentSource[] {
  const mission = getCampaignMission(stageId);
  if (!mission) return [];
  const rooms = (kind: 'fragment' | 'zetsuBurrow', sourceKind: FragmentSourceKind) => (
    mission.hiddenAreas
      .filter((area) => area.kind === kind)
      .map((area): FragmentSource => ({
        id: area.id, kind: sourceKind, secretId: area.id, label: area.label,
      }))
  );
  const miniBoss = mission.objectives.find((objective) => objective.kind === 'miniBoss');
  const defense = mission.objectives.find((objective) => objective.kind === 'defense');
  const event = getCampaignEvent(stageId);
  // The Stranger request is on the board from the first visit.
  const request = (VILLAGE_REQUESTS[stageId] ?? []).find((item) => item.minTier === 'stranger');
  const sources: FragmentSource[] = [
    ...rooms('fragment', 'archive'),
    ...rooms('zetsuBurrow', 'burrow'),
  ];
  if (miniBoss) {
    sources.push({
      id: `${stageId}-fragment-mini-boss`,
      kind: 'miniBoss',
      objectiveId: miniBoss.id,
      label: miniBoss.label,
    });
  }
  if (defense && event) {
    sources.push({
      id: `${stageId}-fragment-event`,
      kind: 'event',
      objectiveId: defense.id,
      label: `${defense.label} through the ${event.name}`,
    });
  }
  if (request) {
    sources.push({
      id: `${stageId}-fragment-request`,
      kind: 'request',
      requestId: request.id,
      label: `Finish the board request "${request.title}"`,
    });
  }
  return sources;
}

let sets: readonly FragmentSet[] | null = null;

/** Every village's fragments, in campaign order. */
export function getFragmentSets(): readonly FragmentSet[] {
  // Worked out on first use, from the missions and the request boards.
  if (sets) return sets;
  sets = CAMPAIGN_VILLAGES.flatMap((village): FragmentSet[] => {
    const owner: Pick<FragmentSet, 'characterId' | 'reward'> | undefined = village.rewardCharacter
      ? {
        characterId: village.rewardCharacter,
        reward: { kind: 'shinobi', characterId: village.rewardCharacter },
      }
      : OTHER_REWARDS[village.stageId];
    const sources = sourcesOf(village.stageId);
    if (!owner || sources.length === 0) return [];
    return [{
      stageId: village.stageId, ...owner, sources, needed: sources.length,
    }];
  });
  return sets;
}

export function getFragmentSet(stageId: StageId): FragmentSet | undefined {
  return getFragmentSets().find((set) => set.stageId === stageId);
}

/** The set whose fragments unlock this shinobi; undefined for Deidara. */
export function getCharacterFragmentSet(characterId: CharacterId): FragmentSet | undefined {
  return getFragmentSets().find((set) => (
    set.reward.kind === 'shinobi' && set.reward.characterId === characterId
  ));
}

/** The set a secret room or other source is a fragment of; undefined for any other id. */
export function fragmentSetOf(id: string): FragmentSet | undefined {
  return getFragmentSets().find((set) => set.sources.some((source) => source.id === id));
}

function foundIn(set: FragmentSet, found: readonly string[]): number {
  return set.sources.filter((source) => found.includes(source.id)).length;
}

/** The fragments a save already proves found: its secret rooms and finished requests. */
export function fragmentsInSave(
  discoveredSecrets: readonly string[],
  completedRequests: readonly string[]
): string[] {
  return getFragmentSets().flatMap((set) => set.sources
    .filter((source) => (
      (!!source.secretId && discoveredSecrets.includes(source.secretId))
      || (!!source.requestId && completedRequests.includes(source.requestId))
    ))
    .map((source) => source.id));
}

/** A cleared village's mini-boss and event fragments: its clear beat both. */
export function fragmentsOfClear(stageId: StageId): string[] {
  return (getFragmentSet(stageId)?.sources ?? [])
    .filter((source) => source.kind === 'miniBoss' || source.kind === 'event')
    .map((source) => source.id);
}

// The parts of a mission's state (the engine's CampaignRuntimeState) that
// find fragments; structural, so content does not import the engine.
export interface MissionFragmentState {
  stageId: StageId;
  discoveredSecrets: readonly string[];
  objectives: readonly { id: string; status: string }[];
  village?: { requests: readonly { id: string; status: string }[] };
}

/** The fragments this mission has found so far, in source order. */
export function fragmentsFoundIn(campaign: MissionFragmentState): string[] {
  const set = getFragmentSet(campaign.stageId);
  if (!set) return [];
  return set.sources.filter((source) => {
    if (source.secretId) return campaign.discoveredSecrets.includes(source.secretId);
    if (source.objectiveId) {
      return campaign.objectives.some((objective) => (
        objective.id === source.objectiveId && objective.status === 'complete'
      ));
    }
    return !!campaign.village?.requests.some((request) => (
      request.id === source.requestId && request.status === 'complete'
    ));
  }).map((source) => source.id);
}

/** Each owner's fragments found so far (Deidara's in the Hideout too). */
export function countCharacterFragments(
  found: readonly string[]
): Partial<Record<CharacterId, number>> {
  const counts: Partial<Record<CharacterId, number>> = {};
  getFragmentSets().forEach((set) => {
    const count = foundIn(set, found);
    if (set.characterId && count > 0) counts[set.characterId] = count;
  });
  return counts;
}

export interface FragmentProgress {
  found: number;
  needed: number;
  stageId: StageId;
}

export function fragmentProgress(set: FragmentSet, found: readonly string[]): FragmentProgress {
  return { found: foundIn(set, found), needed: set.needed, stageId: set.stageId };
}

/** How far a shinobi's fragments are; null for one fragments do not unlock. */
export function characterFragmentProgress(
  characterId: CharacterId,
  found: readonly string[]
): FragmentProgress | null {
  const set = getCharacterFragmentSet(characterId);
  return set ? fragmentProgress(set, found) : null;
}

/** The sets whose fragments are all found, in campaign order. */
export function completeFragmentSets(found: readonly string[]): FragmentSet[] {
  return getFragmentSets().filter((set) => foundIn(set, found) >= set.needed);
}

/** Locked shinobi whose fragments are now all found: they unlock. */
export function fragmentUnlocks(
  found: readonly string[],
  unlockedCharacters: readonly CharacterId[]
): CharacterId[] {
  return completeFragmentSets(found).flatMap((set) => (
    set.reward.kind === 'shinobi' && !unlockedCharacters.includes(set.reward.characterId)
      ? [set.reward.characterId]
      : []
  ));
}

/** "2/5 fragments", as the Mission Deck and the hub show a count. */
export function fragmentCountText(progress: FragmentProgress): string {
  return `${progress.found}/${progress.needed} fragments`;
}

/** Whose they are, for a sentence: "Itachi's", "Deidara's", "the war's". */
export function fragmentOwnerText(set: FragmentSet): string {
  return set.characterId ? `${getCharacterDefinition(set.characterId).name}'s` : "the war's";
}

/** What finding them all does: "unlock Itachi", "weave the One Banner scarf". */
export function fragmentRewardText(set: FragmentSet): string {
  const { reward } = set;
  if (reward.kind === 'shinobi') return `unlock ${getCharacterDefinition(reward.characterId).name}`;
  if (reward.kind === 'upgrade') return `unlock his ${reward.name}`;
  return `weave the ${reward.name}`;
}

/** What it unlocked, as a title: "Itachi", "Sand Guard Charm", "One Banner scarf". */
export function fragmentRewardName(set: FragmentSet): string {
  const { reward } = set;
  return reward.kind === 'shinobi' ? getCharacterDefinition(reward.characterId).name : reward.name;
}
