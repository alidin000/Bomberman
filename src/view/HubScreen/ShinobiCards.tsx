// The hub's fragment cards: what a village's five character fragments just
// unlocked (on arrival, once), and each village's count, where they are and
// which are still to find.
import React from 'react';
import {
  CHARACTER_DEFINITIONS, StageId, getCampaignVillage, getCharacterDefinition,
} from '../../content';
import {
  fragmentCountText,
  fragmentOwnerText,
  fragmentProgress,
  fragmentRewardName,
  getFragmentSet,
  getFragmentSets,
  type FragmentSet,
} from '../../content/characterFragments';
import type { StoryProgress } from '../../story/progress';
import { unlockedScarves } from '../../story/villageVisit';
import { CastPortrait } from '../portraits/CastPortrait';
import { FragmentRoster, HubPanel, UnlockNotice } from './HubSecrets.styles';

function shortName(name: string): string {
  return name.replace(/ Village$/, '');
}

/** Where the reward is used: the Mission Deck, or the hub's scarves. */
function readyText(set: FragmentSet): string {
  const name = fragmentRewardName(set);
  if (set.reward.kind === 'shinobi') return `${name} is ready on the Mission Deck.`;
  if (set.reward.kind === 'upgrade') return `The ${name} is ready among the Mission Deck's upgrades.`;
  return `The ${name} is ready to wear: pick it under Scarf.`;
}

/** The unlock card's line: what was found, where, and where to use it. */
export function unlockNoticeText(stageId: StageId): string {
  const set = getFragmentSet(stageId);
  const village = shortName(getCampaignVillage(stageId).villageName);
  if (!set) return `You found every character fragment in ${village}.`;
  const what = set.reward.kind === 'shinobi'
    ? 'character fragments'
    : `of ${fragmentOwnerText(set)} fragments`;
  return `You found all ${set.needed} ${what} in ${village}. ${readyText(set)}`;
}

/** A village whose fragments gave their reward since the last visit. */
export const FragmentUnlockNotice = ({ stageId }: { stageId: StageId }) => {
  const set = getFragmentSet(stageId);
  const headingId = `hub-unlock-${stageId}`;
  return (
    <UnlockNotice aria-labelledby={headingId}>
      {set?.characterId && <CastPortrait id={set.characterId} labelled={false} />}
      <h3 id={headingId}>{`${set ? fragmentRewardName(set) : 'Reward'} unlocked`}</h3>
      <p>{unlockNoticeText(stageId)}</p>
    </UnlockNotice>
  );
};

// Whether the set's reward is had, by its fragments or by the clear.
function rewardHad(set: FragmentSet, progress: StoryProgress): boolean {
  const { reward } = set;
  if (reward.kind === 'shinobi') return progress.unlockedCharacters.includes(reward.characterId);
  if (reward.kind === 'upgrade') return progress.unlockedUpgrades.includes(reward.upgradeId);
  return unlockedScarves(progress).includes(reward.scarfId);
}

/** Each village's five: found of needed, what they give, and what is left. */
export const ShinobiFragmentsCard = ({ progress }: { progress: StoryProgress }) => {
  const unlockedCount = CHARACTER_DEFINITIONS
    .filter((character) => progress.unlockedCharacters.includes(character.id)).length;
  return (
    <HubPanel aria-labelledby="hub-shinobi-heading">
      <h4 id="hub-shinobi-heading">
        {`Shinobi · ${unlockedCount} of ${CHARACTER_DEFINITIONS.length} unlocked`}
      </h4>
      <p>
        Every village seals five character fragments: in its archive room and
        its Zetsu burrow, for beating its mini-boss, for holding out through
        its event, and for its first board request. All five unlock its
        shinobi, as clearing the village does. Deidara&apos;s, in the Hideout,
        unlock his Sand Guard Charm; the war&apos;s weave the One Banner scarf.
      </p>
      <FragmentRoster aria-label="character fragments">
        {getFragmentSets().map((set) => {
          const fragments = fragmentProgress(set, progress.foundFragments);
          const had = rewardHad(set, progress);
          const village = shortName(getCampaignVillage(set.stageId).villageName);
          const name = set.reward.kind === 'shinobi'
            ? fragmentRewardName(set)
            : `${set.characterId ? `${getCharacterDefinition(set.characterId).name} · ` : ''}${fragmentRewardName(set)}`;
          const left = set.sources.filter((source) => !progress.foundFragments.includes(source.id));
          return (
            <li key={set.stageId}>
              <strong>{name}</strong>
              <span>{fragmentCountText(fragments)}</span>
              <span>{had ? 'Unlocked' : `Locked · in ${village}`}</span>
              {!had && left.length > 0 && (
                <small>{`Still to find: ${left.map((source) => source.label).join('; ')}.`}</small>
              )}
            </li>
          );
        })}
      </FragmentRoster>
    </HubPanel>
  );
};
