import type { ArenaModifierId } from '../engine/types';
import { ARENA_MODIFIER_IDS, VOLATILE_FUSE_MS } from '../engine/arenaModifiers';

/** What the Mission Deck, the countdown and the HUD say about an arena rule. */
export interface ArenaModifierDefinition {
  id: ArenaModifierId;
  name: string;
  /** One line under the name: what happens and how to play it. */
  description: string;
}

const DEFINITIONS: Record<ArenaModifierId, ArenaModifierDefinition> = {
  volatileWalls: {
    id: 'volatileWalls',
    name: 'Volatile walls',
    description: `Marked crates light themselves during the round, then blow ${VOLATILE_FUSE_MS / 1000} s later.`,
  },
  chainReaction: {
    id: 'chainReaction',
    name: 'Chain reaction',
    description: 'Blast a marked powder crate and it bursts a moment later, setting off the next one.',
  },
};

export const ARENA_MODIFIERS: readonly ArenaModifierDefinition[] = ARENA_MODIFIER_IDS
  .map((id) => DEFINITIONS[id]);

export function getArenaModifier(id: ArenaModifierId): ArenaModifierDefinition {
  return DEFINITIONS[id];
}

/** "Volatile walls · Chain reaction", or '' for none. */
export function arenaModifierNames(ids: readonly ArenaModifierId[] | undefined): string {
  return (ids ?? []).map((id) => DEFINITIONS[id].name).join(' · ');
}
