// The hub's shinobi cards: who their fragments just unlocked (on arrival,
// once), and each shinobi's fragment count with the village that holds them.
import React from 'react';
import {
  CHARACTER_DEFINITIONS, CharacterId, getCampaignVillage, getCharacterDefinition,
} from '../../content';
import {
  characterFragmentProgress,
  fragmentCountText,
  getCharacterFragmentSet,
  getCharacterFragmentSets,
} from '../../content/characterFragments';
import type { StoryProgress } from '../../story/progress';
import { CastPortrait } from '../portraits/CastPortrait';
import { FragmentRoster, HubPanel, UnlockNotice } from './HubSecrets.styles';

function shortName(name: string): string {
  return name.replace(/ Village$/, '');
}

/** The unlock card's line: what was found, where, and where to pick them. */
export function unlockNoticeText(characterId: CharacterId): string {
  const { name } = getCharacterDefinition(characterId);
  const set = getCharacterFragmentSet(characterId);
  if (!set) return `${name} is ready on the Mission Deck.`;
  const found = set.needed === 1
    ? 'the character fragment'
    : `all ${set.needed} character fragments`;
  const village = shortName(getCampaignVillage(set.stageId).villageName);
  return `You found ${found} sealed in ${village}. ${name} is ready on the Mission Deck.`;
}

/** A shinobi their fragments unlocked since the last visit. */
export const FragmentUnlockNotice = ({ characterId }: { characterId: CharacterId }) => {
  const { name } = getCharacterDefinition(characterId);
  const headingId = `hub-unlock-${characterId}`;
  return (
    <UnlockNotice aria-labelledby={headingId}>
      <CastPortrait id={characterId} labelled={false} />
      <h3 id={headingId}>{`${name} unlocked`}</h3>
      <p>{unlockNoticeText(characterId)}</p>
    </UnlockNotice>
  );
};

/** Each shinobi fragments unlock: found of needed, where, and unlocked or not. */
export const ShinobiFragmentsCard = ({ progress }: { progress: StoryProgress }) => {
  const unlockedCount = CHARACTER_DEFINITIONS
    .filter((character) => progress.unlockedCharacters.includes(character.id)).length;
  return (
    <HubPanel aria-labelledby="hub-shinobi-heading">
      <h4 id="hub-shinobi-heading">
        {`Shinobi · ${unlockedCount} of ${CHARACTER_DEFINITIONS.length} unlocked`}
      </h4>
      <p>
        Each shinobi&apos;s character fragments are sealed in a secret room of
        their village. Find them all, or clear the village, to unlock them.
      </p>
      <FragmentRoster aria-label="character fragments">
        {getCharacterFragmentSets().map((set) => {
          const fragments = characterFragmentProgress(set.characterId, progress.discoveredSecrets);
          if (!fragments) return null;
          const unlocked = progress.unlockedCharacters.includes(set.characterId);
          const village = shortName(getCampaignVillage(set.stageId).villageName);
          return (
            <li key={set.characterId}>
              <strong>{getCharacterDefinition(set.characterId).name}</strong>
              <span>{fragmentCountText(fragments)}</span>
              <span>{unlocked ? 'Unlocked' : `Locked · in ${village}`}</span>
            </li>
          );
        })}
      </FragmentRoster>
    </HubPanel>
  );
};
