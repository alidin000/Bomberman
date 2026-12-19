// The moment a shinobi's last character fragment is found mid-mission. It
// borrows the sealed boss's reward plate (MatchBeatOverlay): who just
// unlocked and why, for a few seconds where the round's plates sit. The live
// region is always mounted, so a screen reader hears the unlock as it lands.
import React, { useEffect } from 'react';
import { CharacterId, getCampaignVillage, getCharacterDefinition } from '../../content';
import { getCharacterFragmentSet } from '../../content/characterFragments';
import { BeatLayer, RoundOverDetail, RoundOverPlate } from './MatchBeatOverlay.styles';
import { bottomPlateOffset } from './MatchBeatOverlay';
import { CaptionLiveRegion } from './GameScreen.styles';
import { hudInsets, hudLayout } from './scene/cameraFraming';
import { useViewportSize } from './useViewportSize';
import { useHudDevice } from '../../input/touchMode';

/** How long the plate stays up. */
export const FRAGMENT_UNLOCK_BEAT_MS = 3200;

/** The plate's two lines: "Itachi unlocked", then where the fragments were. */
export function fragmentUnlockLines(characterId: CharacterId): { text: string; detail: string } {
  const { name } = getCharacterDefinition(characterId);
  const set = getCharacterFragmentSet(characterId);
  const village = set ? getCampaignVillage(set.stageId).villageName : '';
  let detail = 'Every character fragment found';
  if (set) {
    detail = set.needed === 1
      ? `Character fragment found in ${village}`
      : `All ${set.needed} character fragments found in ${village}`;
  }
  return { text: `${name} unlocked`, detail };
}

type FragmentUnlockBeatProps = {
  // The shinobi just unlocked, or null when nothing is showing.
  characterId: CharacterId | null;
  // A round's result covers the arena: no plate, but the time still runs out.
  hidden: boolean;
  hudScale: number;
  onDone: () => void;
};

// Memoised: GameScreen re-renders with its view, this changes once per unlock.
export const FragmentUnlockBeat = React.memo(({
  characterId, hidden, hudScale, onDone,
}: FragmentUnlockBeatProps) => {
  const { width, height } = useViewportSize();
  const device = useHudDevice();
  useEffect(() => {
    if (!characterId) return undefined;
    const timer = window.setTimeout(onDone, FRAGMENT_UNLOCK_BEAT_MS);
    return () => window.clearTimeout(timer);
  }, [characterId, onDone]);
  const lines = characterId && !hidden ? fragmentUnlockLines(characterId) : null;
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
      {characterId && lines && (
        <BeatLayer style={place}>
          <RoundOverPlate aria-hidden="true" accent={getCharacterDefinition(characterId).secondaryColor}>
            {lines.text}
            <RoundOverDetail>{lines.detail}</RoundOverDetail>
          </RoundOverPlate>
        </BeatLayer>
      )}
    </>
  );
});
FragmentUnlockBeat.displayName = 'FragmentUnlockBeat';
