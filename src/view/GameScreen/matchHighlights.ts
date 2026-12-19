// The post-match highlights: the best of each recorded stat, read from the
// engine's event log (GameEngineState.matchStats), never guessed from the
// final board. A highlight nobody earned is left out.
import { TICK_MS } from '../../engine/constants';
import { GameEngineState, PlayerMatchStats } from '../../engine/types';
import { isVersus, slotName } from './matchCopy';

export type MatchHighlightId = 'eliminations' | 'survival' | 'chain' | 'escape' | 'powerUps';

export type MatchHighlight = {
  id: MatchHighlightId;
  title: string;
  // Who earned it, by slot; more than one on a tie.
  slots: number[];
  // "P1 Naruto", or "P1 Naruto & P3 Gaara" on a tie.
  names: string;
  // What they did: "3 eliminations", "Chain of 4 bombs".
  value: string;
};

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "2:05": a match clock reading. */
export function formatClock(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

type HighlightRule = {
  id: MatchHighlightId;
  title: string;
  // The stat; undefined means this player has none.
  read: (stats: PlayerMatchStats) => number | undefined;
  // Smallest wins (the closest escape) instead of largest.
  lowest?: boolean;
  // Worth a highlight at all.
  counts: (value: number) => boolean;
  // Only with rivals: alone, the best survivor or eliminator is trivially you.
  needsRivals?: boolean;
  // Also when the players are one team (an online co-op mission or boss
  // raid). A teammate's elimination there is friendly fire, and fallen
  // ninjas regroup, so neither kills nor survival read as a feat.
  team?: boolean;
  describe: (value: number) => string;
};

const RULES: HighlightRule[] = [
  {
    id: 'eliminations',
    title: 'Most eliminations',
    read: (stats) => stats.eliminations,
    counts: (value) => value > 0,
    needsRivals: true,
    describe: (value) => plural(value, 'elimination'),
  },
  {
    id: 'survival',
    title: 'Longest survival',
    read: (stats) => stats.survivalTicks,
    counts: (value) => value > 0,
    needsRivals: true,
    describe: (value) => `${formatClock(value * TICK_MS)} alive`,
  },
  {
    id: 'chain',
    title: 'Biggest chain reaction',
    read: (stats) => stats.biggestChain,
    counts: (value) => value >= 2,
    team: true,
    describe: (value) => `Chain of ${value} bombs`,
  },
  {
    id: 'escape',
    title: 'Closest escape',
    read: (stats) => stats.closestEscape,
    lowest: true,
    counts: () => true,
    team: true,
    describe: (value) => `${value.toFixed(2)} tiles from the flames`,
  },
  {
    id: 'powerUps',
    title: 'Most power-ups',
    read: (stats) => stats.powerUps,
    counts: (value) => value > 0,
    team: true,
    describe: (value) => plural(value, 'power-up'),
  },
];

/**
 * The highlights of a match so far, in a fixed order. Versus shows them all;
 * a team of two or more (online co-op or a boss raid) only the team ones; a
 * lone campaign or training run none. Empty without a log.
 */
export function matchHighlights(state: GameEngineState): MatchHighlight[] {
  const stats = state.matchStats;
  if (!stats) return [];
  const versus = isVersus(state);
  const rivals = state.players.length > 1;
  if (!versus && !rivals) return [];
  return RULES.flatMap((pick) => {
    if (!versus && !pick.team) return [];
    if (pick.needsRivals && !rivals) return [];
    const values = state.players.map((player) => {
      const own = stats.players[player.id];
      return own ? pick.read(own) : undefined;
    });
    const earned = values.filter((value): value is number => (
      value !== undefined && pick.counts(value)
    ));
    if (earned.length === 0) return [];
    const best = pick.lowest ? Math.min(...earned) : Math.max(...earned);
    const slots = values.flatMap((value, slot) => (value === best ? [slot] : []));
    return [{
      id: pick.id,
      title: pick.title,
      slots,
      names: slots.map((slot) => slotName(state, slot)).join(' & '),
      value: pick.describe(best),
    }];
  });
}
