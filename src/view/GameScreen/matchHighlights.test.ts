import { createInitialState } from '../../engine/initialState';
import { parseMapRows } from '../../engine/mapLoader';
import { defaultMap } from '../../constants/contants';
import { CharacterId } from '../../content/types';
import { GameEngineState, PlayerMatchStats } from '../../engine/types';
import { formatClock, matchHighlights } from './matchHighlights';

function versus(characters: CharacterId[]): GameEngineState {
  return createInitialState({
    numPlayers: characters.length,
    totalRounds: 3,
    selectedMap: 'map1',
    selectedCharacters: characters,
    map: parseMapRows(defaultMap),
  });
}

function stats(own: Partial<PlayerMatchStats> = {}): PlayerMatchStats {
  return {
    eliminations: 0,
    selfEliminations: 0,
    falls: 0,
    powerUps: 0,
    closeEscapes: 0,
    biggestChain: 0,
    survivalTicks: 0,
    ...own,
  };
}

function withStats(
  state: GameEngineState,
  players: Record<string, PlayerMatchStats>
): GameEngineState {
  return { ...state, matchStats: { players, roundStartTick: 0, log: [] } };
}

describe('match highlights', () => {
  it('names the best player of each stat by slot, in a fixed order', () => {
    const state = withStats(versus(['naruto', 'gaara', 'deidara']), {
      player1: stats({ eliminations: 1, survivalTicks: 2400, powerUps: 4 }),
      player2: stats({
        eliminations: 3, survivalTicks: 2500, biggestChain: 4, closeEscapes: 1, closestEscape: 0.12,
      }),
      player3: stats({ survivalTicks: 900, closeEscapes: 2, closestEscape: 0.05 }),
    });

    expect(matchHighlights(state)).toEqual([
      {
        id: 'eliminations', title: 'Most eliminations', slots: [1], names: 'P2 Gaara', value: '3 eliminations',
      },
      {
        id: 'survival', title: 'Longest survival', slots: [1], names: 'P2 Gaara', value: '2:05 alive',
      },
      {
        id: 'chain', title: 'Biggest chain reaction', slots: [1], names: 'P2 Gaara', value: 'Chain of 4 bombs',
      },
      // The closest escape is the smallest gap, not the largest.
      {
        id: 'escape', title: 'Closest escape', slots: [2], names: 'P3 Deidara', value: '0.05 tiles from the flames',
      },
      {
        id: 'powerUps', title: 'Most power-ups', slots: [0], names: 'P1 Naruto', value: '4 power-ups',
      },
    ]);
  });

  it('shares a tied highlight, telling two of the same shinobi apart', () => {
    const state = withStats(versus(['gaara', 'gaara']), {
      player1: stats({ eliminations: 1, survivalTicks: 600 }),
      player2: stats({ eliminations: 1, survivalTicks: 400 }),
    });

    const [eliminations] = matchHighlights(state);
    expect(eliminations).toMatchObject({
      slots: [0, 1], names: 'P1 Gaara & P2 Gaara', value: '1 elimination',
    });
  });

  it('leaves out what nobody earned: no kills, lone bombs, no pickups', () => {
    const state = withStats(versus(['naruto', 'gaara']), {
      player1: stats({ survivalTicks: 300, biggestChain: 0 }),
      player2: stats({ survivalTicks: 200 }),
    });

    expect(matchHighlights(state).map((highlight) => highlight.id)).toEqual(['survival']);
  });

  it('skips the rival-only highlights for a lone player', () => {
    const state = withStats(versus(['naruto']), {
      player1: stats({
        eliminations: 2, survivalTicks: 900, biggestChain: 3, powerUps: 1,
      }),
    });

    // Alone, the best survivor and eliminator would always be you.
    expect(matchHighlights(state).map((highlight) => highlight.id)).toEqual(['chain', 'powerUps']);
  });

  it('shows a boss raid only the team highlights, and a lone mission none', () => {
    const mission = (numPlayers: number, bossRaid = false) => createInitialState({
      mode: 'solo',
      numPlayers,
      totalRounds: 1,
      selectedMap: 'hiddenLeaf',
      stageId: 'hiddenLeaf',
      selectedCharacters: (['naruto', 'gaara', 'sasuke'] as CharacterId[]).slice(0, numPlayers),
      map: parseMapRows(defaultMap),
      ...(bossRaid ? { bossRaid } : {}),
    });
    const players = {
      // P2's bomb took P1 out: friendly fire, not a feat.
      player1: stats({ survivalTicks: 400, powerUps: 2 }),
      player2: stats({
        eliminations: 1, survivalTicks: 900, biggestChain: 3, closestEscape: 0.1, closeEscapes: 1,
      }),
    };

    const raid = withStats(mission(2, true), players);
    expect(raid.campaign).toBeDefined();
    expect(matchHighlights(raid).map((highlight) => highlight.id))
      .toEqual(['chain', 'escape', 'powerUps']);
    expect(matchHighlights(withStats(mission(2), players)).map((highlight) => highlight.id))
      .toEqual(['chain', 'escape', 'powerUps']);
    expect(matchHighlights(withStats(mission(1), { player1: players.player2 }))).toEqual([]);
  });

  it('shows nothing for a match without an event log', () => {
    expect(matchHighlights(versus(['naruto', 'gaara']))).toEqual([]);
  });

  it('reads a match clock in minutes and seconds', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(59_400)).toBe('0:59');
    expect(formatClock(125_000)).toBe('2:05');
  });
});
