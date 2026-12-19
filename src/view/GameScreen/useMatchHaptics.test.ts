import { createInitialState } from '../../engine/initialState';
import { parseMapRows } from '../../engine/mapLoader';
import { defaultMap } from '../../constants/contants';
import { GameEngineState, PlayerState } from '../../engine/types';
import { BLAST_FEEL_CELLS, matchHapticCue } from './useMatchHaptics';

const start: GameEngineState = {
  ...createInitialState({
    numPlayers: 2,
    totalRounds: 3,
    selectedMap: 'map1',
    map: parseMapRows(defaultMap),
  }),
  phase: 'playing',
  tick: 100,
};
const me = start.players[0];
const rival = start.players[1];
const FELT = { blasts: true };

/** The next published state: a tick on, with `change` applied. */
function next(change: Partial<GameEngineState>, players?: Partial<PlayerState>[]): GameEngineState {
  return {
    ...start,
    tick: start.tick + 1,
    ...change,
    players: players
      ? start.players.map((player, index) => ({ ...player, ...players[index] }))
      : start.players,
  };
}

const blastAt = (x: number, y: number) => ({ x, y, ticksRemaining: 500 });

describe('what the player feels', () => {
  it('buzzes for a bomb the player plants, never for a rival\'s', () => {
    expect(matchHapticCue(start, next({}, [{ activeBombs: 1 }]), me.id, FELT)).toBe('bomb');
    expect(matchHapticCue(start, next({}, [{}, { activeBombs: 1 }]), me.id, FELT)).toBeNull();
  });

  it('buzzes for a pickup of the player\'s own', () => {
    const mine = next({
      pickupMessages: [{
        id: 'p1', playerId: me.id, power: 'Detonator' as const, ticksRemaining: 900,
      }],
    });
    const theirs = next({
      pickupMessages: [{
        id: 'p2', playerId: rival.id, power: 'Detonator' as const, ticksRemaining: 900,
      }],
    });
    expect(matchHapticCue(start, mine, me.id, FELT)).toBe('pickup');
    expect(matchHapticCue(start, theirs, me.id, FELT)).toBeNull();
  });

  it('buzzes for a new blast close by, not for one across the arena or one already burning', () => {
    const x = Math.round(me.x);
    const y = Math.round(me.y);
    const near = next({ explosions: [blastAt(x + BLAST_FEEL_CELLS, y)] });
    const far = next({ explosions: [blastAt(x + BLAST_FEEL_CELLS + 1, y)] });
    expect(matchHapticCue(start, near, me.id, FELT)).toBe('blast');
    expect(matchHapticCue(start, far, me.id, FELT)).toBeNull();
    const burning = {
      ...near, tick: near.tick + 1, explosions: [blastAt(x + BLAST_FEEL_CELLS, y)],
    };
    expect(matchHapticCue(near, burning, me.id, FELT)).toBeNull();
  });

  it('leaves blasts out with Reduce motion (no felt shake), but keeps the rest', () => {
    const x = Math.round(me.x);
    const y = Math.round(me.y);
    const near = next({ explosions: [blastAt(x, y + 1)] }, [{ activeBombs: 1 }]);
    expect(matchHapticCue(start, near, me.id, { blasts: false })).toBe('bomb');
  });

  it('gives the strongest of what happened at once: a knockout over the blast that caused it', () => {
    const x = Math.round(me.x);
    const y = Math.round(me.y);
    // The deciding tick ends the round and moves the round number on.
    const caught = next(
      { explosions: [blastAt(x, y)], phase: 'round_end', round: start.round + 1 },
      [{ alive: false }]
    );
    expect(matchHapticCue(start, caught, me.id, FELT)).toBe('knockout');
    const survived = next({ explosions: [blastAt(x, y)] }, [{ survivalGraceMs: 1200 }]);
    expect(matchHapticCue(start, survived, me.id, FELT)).toBe('hit');
  });

  it('feels nothing across a restart, or out of a round that was not in play', () => {
    const restarted = { ...next({}, [{ activeBombs: 1 }]), tick: 0 };
    expect(matchHapticCue(start, restarted, me.id, FELT)).toBeNull();
    const roundOver = { ...start, phase: 'round_end' as const };
    expect(matchHapticCue(roundOver, next({}, [{ activeBombs: 1 }]), me.id, FELT)).toBeNull();
  });
});
