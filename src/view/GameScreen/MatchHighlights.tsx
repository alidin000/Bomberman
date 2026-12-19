import React from 'react';
import { GameEngineState } from '../../engine/types';
import { matchHighlights } from './matchHighlights';
import { playerSlotColor } from './playerSlots';
import {
  HighlightName,
  HighlightSwatch,
  HighlightTitle,
  HighlightValue,
  ResultHighlights,
} from './RoundResultDialog.styles';

/**
 * The post-match highlights from the match's recorded events: most
 * eliminations, longest survival, biggest chain reaction, closest escape and
 * most power-ups. Nothing shows when nobody earned any.
 */
export const MatchHighlights = ({ state }: { state: GameEngineState }) => {
  const highlights = matchHighlights(state);
  if (highlights.length === 0) return null;
  return (
    <ResultHighlights aria-labelledby="match-highlights-title">
      <h3 id="match-highlights-title">Match highlights</h3>
      <ul>
        {highlights.map((highlight) => (
          <li key={highlight.id}>
            <HighlightTitle>{highlight.title}</HighlightTitle>
            <HighlightName>
              {highlight.slots.map((slot) => (
                <HighlightSwatch key={slot} slotColor={playerSlotColor(slot)} aria-hidden="true" />
              ))}
              {highlight.names}
            </HighlightName>
            <HighlightValue>{highlight.value}</HighlightValue>
          </li>
        ))}
      </ul>
    </ResultHighlights>
  );
};
