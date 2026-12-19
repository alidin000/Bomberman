// The moment a village's last character fragment is found mid-mission. It
// borrows the sealed boss's reward plate (MatchBeatOverlay): what just
// unlocked and why, for a few seconds where the round's plates sit. The live
// region is always mounted, so a screen reader hears the unlock as it lands.
import React, { useEffect } from 'react';
import { StageId, getCampaignVillage, getCharacterDefinition } from '../../content';
import {
  fragmentOwnerText, fragmentRewardName, getFragmentSet,
} from '../../content/characterFragments';
import { BeatLayer, RoundOverDetail, RoundOverPlate } from './MatchBeatOverlay.styles';
import { bottomPlateOffset } from './MatchBeatOverlay';
import { CaptionLiveRegion } from './GameScreen.styles';
import { hudInsets, hudLayout } from './scene/cameraFraming';
import { useViewportSize } from './useViewportSize';
import { useHudDevice } from '../../input/touchMode';

/** How long the plate stays up. */
export const FRAGMENT_UNLOCK_BEAT_MS = 3200;

/** The plate's two lines: "Itachi unlocked", then where the fragments were. */
export function fragmentUnlockLines(stageId: StageId): { text: string; detail: string } {
  const set = getFragmentSet(stageId);
  const village = getCampaignVillage(stageId).villageName;
  if (!set) return { text: 'Unlocked', detail: `Every character fragment found in ${village}` };
  // A shinobi's own need no owner; "All 5 of Deidara's fragments" do.
  const what = set.reward.kind === 'shinobi'
    ? 'character fragments'
    : `of ${fragmentOwnerText(set)} fragments`;
  return {
    text: `${fragmentRewardName(set)} unlocked`,
    detail: `All ${set.needed} ${what} found in ${village}`,
  };
}

// The plate's colour: the owner's, or the war village's.
function accentOf(stageId: StageId): string {
  const owner = getFragmentSet(stageId)?.characterId;
  return owner ? getCharacterDefinition(owner).secondaryColor : '#f2c14e';
}

type FragmentUnlockBeatProps = {
  // The village whose fragments just gave their reward, or null when nothing is showing.
  stageId: StageId | null;
  // A round's result covers the arena: no plate, but the time still runs out.
  hidden: boolean;
  hudScale: number;
  onDone: () => void;
};

// Memoised: GameScreen re-renders with its view, this changes once per unlock.
export const FragmentUnlockBeat = React.memo(({
  stageId, hidden, hudScale, onDone,
}: FragmentUnlockBeatProps) => {
  const { width, height } = useViewportSize();
  const device = useHudDevice();
  useEffect(() => {
    if (!stageId) return undefined;
    const timer = window.setTimeout(onDone, FRAGMENT_UNLOCK_BEAT_MS);
    return () => window.clearTimeout(timer);
  }, [stageId, onDone]);
  const lines = stageId && !hidden ? fragmentUnlockLines(stageId) : null;
  // A campaign's plates sit just above the bottom HUD band, clear of the
  // caption; short screens put them at the top (as MatchBeatOverlay does).
  const insets = hudInsets(hudScale, width, height, device);
  const place: React.CSSProperties = hudLayout(width, height) === 'short'
    ? { top: 8 }
    : { bottom: bottomPlateOffset(width, height, insets.bottom) };
  return (
    <>
      <CaptionLiveRegion role="status" aria-atomic="true">
        {lines ? `${lines.text}. ${lines.detail}.` : ''}
      </CaptionLiveRegion>
      {stageId && lines && (
        <BeatLayer style={place}>
          <RoundOverPlate aria-hidden="true" accent={accentOf(stageId)}>
            {lines.text}
            <RoundOverDetail>{lines.detail}</RoundOverDetail>
          </RoundOverPlate>
        </BeatLayer>
      )}
    </>
  );
});
FragmentUnlockBeat.displayName = 'FragmentUnlockBeat';
