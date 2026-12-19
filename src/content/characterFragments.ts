// Character fragments (PRD §23). Each shinobi you can unlock has fragments
// sealed in the secret rooms of the village that rewards them: Itachi's are
// in the Hidden Mist. Finding all of them unlocks that shinobi, and so does
// clearing the village, whichever comes first.
//
// Each village seals one archive fragment today, so each shinobi needs one.
// A village given more fragment rooms raises its shinobi's count with no
// change here. The Akatsuki Hideout's and the war's fragments belong to no
// shinobi (every one is unlocked by then); they still pay and show a page.
import { CAMPAIGN_VILLAGES } from './campaign';
import { getCampaignMission } from './campaignMissions';
import type { CharacterId, StageId } from './types';

export interface CharacterFragmentSet {
  characterId: CharacterId;
  // The village whose secret rooms seal them.
  stageId: StageId;
  // Their campaign secret ids (`${stageId}-archive-fragment`).
  secretIds: readonly string[];
  // How many unlock the shinobi: all of them, so the count is always reachable.
  needed: number;
}

let sets: readonly CharacterFragmentSet[] | null = null;

/** Every shinobi that fragments can unlock, in campaign order. */
export function getCharacterFragmentSets(): readonly CharacterFragmentSet[] {
  // Worked out on first use, from the missions' secret rooms.
  if (sets) return sets;
  sets = CAMPAIGN_VILLAGES.flatMap((village) => {
    const characterId = village.rewardCharacter;
    const secretIds = (getCampaignMission(village.stageId)?.hiddenAreas ?? [])
      .filter((area) => area.kind === 'fragment')
      .map((area) => area.id);
    // A shinobi with no fragment to find unlocks by the clear alone.
    if (!characterId || secretIds.length === 0) return [];
    return [{
      characterId, stageId: village.stageId, secretIds, needed: secretIds.length,
    }];
  });
  return sets;
}

export function getCharacterFragmentSet(
  characterId: CharacterId
): CharacterFragmentSet | undefined {
  return getCharacterFragmentSets().find((set) => set.characterId === characterId);
}

/** The set a secret is a fragment of; undefined for any other secret. */
export function fragmentSetOf(secretId: string): CharacterFragmentSet | undefined {
  return getCharacterFragmentSets().find((set) => set.secretIds.includes(secretId));
}

/** Each shinobi's fragments found so far, counted from the secrets found. */
export function countCharacterFragments(
  discoveredSecrets: readonly string[]
): Partial<Record<CharacterId, number>> {
  const counts: Partial<Record<CharacterId, number>> = {};
  getCharacterFragmentSets().forEach((set) => {
    const found = set.secretIds.filter((id) => discoveredSecrets.includes(id)).length;
    if (found > 0) counts[set.characterId] = found;
  });
  return counts;
}

export interface CharacterFragmentProgress {
  found: number;
  needed: number;
  stageId: StageId;
}

/** How far a shinobi's fragments are; null for one fragments do not unlock. */
export function characterFragmentProgress(
  characterId: CharacterId,
  discoveredSecrets: readonly string[]
): CharacterFragmentProgress | null {
  const set = getCharacterFragmentSet(characterId);
  if (!set) return null;
  return {
    found: set.secretIds.filter((id) => discoveredSecrets.includes(id)).length,
    needed: set.needed,
    stageId: set.stageId,
  };
}

/** Locked shinobi whose fragments are now all found: they unlock. */
export function fragmentUnlocks(
  discoveredSecrets: readonly string[],
  unlockedCharacters: readonly CharacterId[]
): CharacterId[] {
  return getCharacterFragmentSets()
    .filter((set) => !unlockedCharacters.includes(set.characterId))
    .filter((set) => (
      set.secretIds.filter((id) => discoveredSecrets.includes(id)).length >= set.needed
    ))
    .map((set) => set.characterId);
}

/** "0/1 fragments", as the Mission Deck and the hub show a shinobi's count. */
export function fragmentCountText(progress: CharacterFragmentProgress): string {
  return `${progress.found}/${progress.needed} fragments`;
}
