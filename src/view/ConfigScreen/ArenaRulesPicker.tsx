import React from 'react';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import type { ArenaModifierId } from '../../engine/types';
import { normalizeModifiers } from '../../engine/arenaModifiers';
import { ARENA_MODIFIERS } from '../../content/arenaModifiers';
import { RoundsRow, StageCaption } from './ConfigScreen.styles';

type ArenaRulesPickerProps = {
  value: readonly ArenaModifierId[];
  onChange: (next: ArenaModifierId[]) => void;
};

/**
 * Local Arena's optional arena rules: none, either or both. Each is a
 * pressed-or-not toggle, and the line under them says what the chosen
 * rules do, so the match holds no surprise.
 */
export function ArenaRulesPicker({ value, onChange }: ArenaRulesPickerProps) {
  const chosen = ARENA_MODIFIERS.filter((rule) => value.includes(rule.id));
  return (
    <>
      <RoundsRow>
        <span id="arena-rules-label">Arena rules</span>
        <ToggleButtonGroup
          value={value}
          onChange={(_event, next: unknown) => onChange(normalizeModifiers(next))}
          aria-labelledby="arena-rules-label"
          aria-describedby="arena-rules-caption"
          data-roving-group
        >
          {ARENA_MODIFIERS.map((rule) => (
            <ToggleButton key={rule.id} value={rule.id}>{rule.name}</ToggleButton>
          ))}
        </ToggleButtonGroup>
      </RoundsRow>
      <StageCaption id="arena-rules-caption">
        {chosen.length === 0
          ? 'Off: classic rules. Turn on a rule to change how crates behave.'
          : chosen.map((rule) => (
            <React.Fragment key={rule.id}>
              <strong>{rule.name}</strong>
              {' · '}
              {rule.description}
              {' '}
            </React.Fragment>
          ))}
      </StageCaption>
    </>
  );
}
