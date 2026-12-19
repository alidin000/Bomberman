import { gameReducer } from './reducer';
import { GameAction } from './actions';
import {
  ArenaModifierId, GameConfig, GameEngineState, Point,
} from './types';
import { TICK_MS } from './constants';
import { parseMapRows } from './mapLoader';
import { createBomb } from './bombs';
import { withBomb } from './entityIds.testutil';
import { arenaMapRows } from '../content/arenaMaps';
import { VERSUS_ROUND_MS } from './suddenDeath';
import {
  ARENA_CHARGE_OWNER,
  CHAIN_FUSE_MS,
  MARK_SPAWN_CLEARANCE,
  VOLATILE_END_MARGIN_MS,
  VOLATILE_FIRST_MS,
  VOLATILE_FUSE_MS,
  createArenaRules,
  normalizeModifiers,
} from './arenaModifiers';
import { isBomb } from '../model/gameItem';

// A 15x10 test arena: the two versus spawns at (1,1) and (13,8), open floor,
// and crates only where a test puts them.
function testArena(crates: Point[] = []): string[][] {
  return Array.from({ length: 10 }, (_, y) => Array.from({ length: 15 }, (__, x) => {
    if (y === 0 || y === 9 || x === 0 || x === 14) return 'W';
    return crates.some((crate) => crate.x === x && crate.y === y) ? 'B' : ' ';
  }));
}

function config(
  rows: string[][],
  modifiers: ArenaModifierId[] | undefined,
  seed = 7,
  selectedMap = 'test-arena'
): GameConfig {
  return {
    mode: 'local',
    numPlayers: 2,
    totalRounds: 1,
    selectedMap,
    map: parseMapRows(rows),
    // No survival passive (Gaara's, Itachi's) to soften a hit.
    selectedCharacters: ['naruto', 'sasuke'],
    seed,
    modifiers,
  };
}

function reduce(state: GameEngineState | null, action: GameAction): GameEngineState {
  return gameReducer(state, action) as GameEngineState;
}

function start(matchConfig: GameConfig): GameEngineState {
  let state = reduce(null, { type: 'INIT', config: matchConfig });
  while (state.roundStartTicksRemaining > 0) state = reduce(state, { type: 'TICK', deltaMs: TICK_MS });
  return state;
}

function tickFor(state: GameEngineState, ms: number): GameEngineState {
  let next = state;
  for (let elapsed = 0; elapsed < ms && next.phase === 'playing'; elapsed += TICK_MS) {
    next = reduce(next, { type: 'TICK', deltaMs: TICK_MS });
  }
  return next;
}

function tickUntil(
  state: GameEngineState,
  done: (current: GameEngineState) => boolean,
  limitMs = 120000
) {
  let next = state;
  for (let elapsed = 0; elapsed < limitMs && !done(next); elapsed += TICK_MS) {
    next = reduce(next, { type: 'TICK', deltaMs: TICK_MS });
  }
  expect(done(next)).toBe(true);
  return next;
}

// A bomb lit on (x, y) by player 1, as placeBomb would leave the board.
function litBomb(state: GameEngineState, x: number, y: number, range: number, fuseMs: number) {
  const next = withBomb(state, (id) => createBomb(id, 'player1', x, y, range, false, 'standard', fuseMs));
  const map = next.map.map((row) => [...row]);
  map[y][x] = { range, coords: { x, y }, ownerId: 'player1' };
  return { ...next, map };
}

const isCrate = (state: GameEngineState, { x, y }: Point) => state.map[y][x] === 'Box';
const flameAt = (state: GameEngineState, { x, y }: Point) => (
  state.explosions.some((cell) => cell.x === x && cell.y === y)
);

describe('arena modifiers', () => {
  it('keeps known ids once each, in catalog order', () => {
    expect(normalizeModifiers(['chainReaction', 'lowGravity', 'volatileWalls', 'chainReaction']))
      .toEqual(['volatileWalls', 'chainReaction']);
    expect(normalizeModifiers('volatileWalls')).toEqual([]);
  });

  describe('off', () => {
    it('adds nothing to the match and a broken crate stays broken', () => {
      const crate = { x: 5, y: 4 };
      [undefined, []].forEach((modifiers) => {
        let state = start(config(testArena([crate]), modifiers));
        expect(state).not.toHaveProperty('arenaRules');
        state = tickFor(litBomb(state, 3, 4, 2, 100), 1500);
        expect(isCrate(state, crate)).toBe(false);
        // No charge rose from the crate.
        expect(state.bombs).toEqual([]);
      });
    });

    it('plays a whole versus round exactly as with no modifier list', () => {
      const rows = arenaMapRows('hiddenLeaf');
      const run = (modifiers: ArenaModifierId[] | undefined) => {
        let state = start(config(rows, modifiers, 99, 'hiddenLeaf'));
        for (let step = 0; step < 400; step += 1) {
          if (step % 40 === 0) state = reduce(state, { type: 'DROP_BOMB', playerId: 'player1' });
          state = reduce(state, { type: 'MOVE', playerId: 'player1', direction: step % 80 < 40 ? 'right' : 'down' });
          state = reduce(state, { type: 'TICK', deltaMs: TICK_MS });
        }
        const { config: played, ...rest } = state;
        return { rest, modifiers: played.modifiers };
      };
      expect(run([]).rest).toEqual(run(undefined).rest);
    });
  });

  describe('marked crates', () => {
    it('come from the seed: the same seed marks the same crates, another seed others', () => {
      const rows = arenaMapRows('hiddenSand');
      const marks = (seed: number) => start(config(rows, ['volatileWalls', 'chainReaction'], seed, 'hiddenSand')).arenaRules;
      expect(marks(1234)).toEqual(marks(1234));
      expect(marks(1234)).not.toEqual(marks(4321));
    });

    it('never mark a crate near a start, never twice, and light within the round', () => {
      const rows = arenaMapRows('hiddenMist');
      const state = start(config(rows, ['volatileWalls', 'chainReaction'], 5, 'hiddenMist'));
      const rules = state.arenaRules!;
      const marked = [...rules.volatile, ...rules.powder];
      expect(rules.volatile.length).toBeGreaterThan(0);
      expect(rules.powder.length).toBeGreaterThan(0);
      expect(new Set(marked.map(({ x, y }) => `${x},${y}`)).size).toBe(marked.length);
      marked.forEach((crate) => {
        expect(isCrate(state, crate)).toBe(true);
        state.players.forEach((player) => {
          expect(Math.abs(player.x - crate.x) + Math.abs(player.y - crate.y))
            .toBeGreaterThan(MARK_SPAWN_CLEARANCE);
        });
      });
      rules.volatile.forEach(({ lightTick }) => {
        expect(lightTick * TICK_MS)
          .toBeGreaterThanOrEqual(state.tick * TICK_MS + VOLATILE_FIRST_MS);
        expect(lightTick * TICK_MS).toBeLessThanOrEqual(
          state.tick * TICK_MS + VERSUS_ROUND_MS - VOLATILE_END_MARGIN_MS + TICK_MS
        );
      });
    });

    it('leave the drop rolls alone: the seed the drops use is untouched', () => {
      const rows = arenaMapRows('hiddenLeaf');
      const plain = start(config(rows, [], 42, 'hiddenLeaf'));
      const ruled = start(config(rows, ['volatileWalls', 'chainReaction'], 42, 'hiddenLeaf'));
      expect(ruled.rngSeed).toBe(plain.rngSeed);
    });

    it('are marked again for every round, from that round\'s seed', () => {
      const rows = arenaMapRows('hiddenLeaf');
      const first = createArenaRules(config(rows, ['chainReaction'], 1, 'hiddenLeaf'), parseMapRows(rows), [{ x: 1, y: 1 }], 1, 0);
      const second = createArenaRules(config(rows, ['chainReaction'], 1, 'hiddenLeaf'), parseMapRows(rows), [{ x: 1, y: 1 }], 2, 0);
      expect(first).not.toEqual(second);
    });
  });

  describe('volatile walls', () => {
    const crate = { x: 7, y: 4 };

    it('light a marked crate at its time: the crate becomes a charge that blows', () => {
      let state = start(config(testArena([crate, { x: 9, y: 4 }]), ['volatileWalls']));
      const mark = state.arenaRules!.volatile
        .find((item) => item.x === crate.x && item.y === crate.y)!;
      expect(mark).toBeDefined();

      state = tickUntil(state, (next) => next.tick >= mark.lightTick - 1);
      expect(isCrate(state, crate)).toBe(true);
      expect(state.bombs).toEqual([]);

      state = reduce(state, { type: 'TICK', deltaMs: TICK_MS });
      const charge = state.bombs.find((bomb) => bomb.x === crate.x && bomb.y === crate.y);
      expect(charge).toMatchObject({ ownerId: ARENA_CHARGE_OWNER, manualDetonation: false });
      expect(charge!.ticksRemaining).toBe(VOLATILE_FUSE_MS);
      expect(isBomb(state.map[crate.y][crate.x])).toBe(true);
      // The crate breaks open empty: its cargo was the charge.
      expect(state.destroyedBoxes)
        .toContainEqual(expect.objectContaining({ ...crate, pendingPowerUp: null }));
      expect(state.arenaRules!.volatile.some((item) => item.x === crate.x)).toBe(false);

      state = tickFor(state, VOLATILE_FUSE_MS - TICK_MS);
      expect(flameAt(state, crate)).toBe(false);
      state = reduce(state, { type: 'TICK', deltaMs: TICK_MS });
      expect(flameAt(state, crate)).toBe(true);
      expect(flameAt(state, { x: 7, y: 6 })).toBe(true);
      expect(flameAt(state, { x: 5, y: 4 })).toBe(true);
    });

    it('catch a player standing in the charge\'s reach', () => {
      let state = start(config(testArena([crate]), ['volatileWalls']));
      const { lightTick } = state.arenaRules!.volatile[0];
      state = {
        ...state,
        players: state.players.map((player) => (
          player.id === 'player2' ? { ...player, x: 7, y: 6 } : player
        )),
      };
      // Player 2 never moves, so the arena's own blast takes them.
      state = tickUntil(state, (next) => next.tick >= lightTick);
      state = tickFor(state, VOLATILE_FUSE_MS + TICK_MS);
      const victim = state.players.find((player) => player.id === 'player2')!;
      expect(victim.alive).toBe(false);
      expect(victim.deathCause).toMatchObject({ kind: 'blast' });
    });

    it('do nothing for a crate a blast broke first (chain reaction off)', () => {
      let state = start(config(testArena([crate]), ['volatileWalls']));
      state = tickFor(litBomb(state, 5, 4, 2, 100), 1500);
      expect(isCrate(state, crate)).toBe(false);
      expect(state.arenaRules!.volatile).toEqual([]);
      expect(state.bombs).toEqual([]);
    });
  });

  describe('chain reaction', () => {
    // Player 1's bomb at (3,4) reaches the powder crate at (5,4) and stops
    // there; the crate at (7,4) is out of its reach.
    const powder = { x: 5, y: 4 };
    const next = { x: 7, y: 4 };

    function setUp(modifiers: ArenaModifierId[], marked: Point[]) {
      const state = start(config(testArena([powder, next]), modifiers));
      return litBomb({ ...state, arenaRules: { volatile: [], powder: marked } }, 3, 4, 2, 100);
    }

    it('bursts a broken powder crate a moment later, breaking the next crate', () => {
      let state = setUp(['chainReaction'], [powder]);
      state = tickUntil(state, (after) => !isCrate(after, powder), 1000);
      expect(isCrate(state, next)).toBe(true);
      const charge = state.bombs.find((bomb) => bomb.x === powder.x && bomb.y === powder.y);
      expect(charge).toMatchObject({ ownerId: ARENA_CHARGE_OWNER });
      expect(charge!.ticksRemaining).toBeLessThanOrEqual(CHAIN_FUSE_MS);

      state = tickFor(state, CHAIN_FUSE_MS + TICK_MS);
      expect(isCrate(state, next)).toBe(false);
      expect(state.bombs).toEqual([]);
    });

    it('carries on down a line of powder crates', () => {
      const third = { x: 9, y: 4 };
      let state = start(config(testArena([powder, next, third]), ['chainReaction']));
      state = litBomb(
        { ...state, arenaRules: { volatile: [], powder: [powder, next] } },
        3,
        4,
        2,
        100
      );
      state = tickFor(state, 100 + 2 * (CHAIN_FUSE_MS + TICK_MS) + 2 * TICK_MS);
      expect(isCrate(state, third)).toBe(false);
    });

    it('leaves an unmarked crate an ordinary crate', () => {
      let state = setUp(['chainReaction'], []);
      state = tickFor(state, 1500);
      expect(isCrate(state, powder)).toBe(false);
      expect(isCrate(state, next)).toBe(true);
      expect(state.bombs).toEqual([]);
    });

    it('is the same blast after blast for the same seed', () => {
      // Rome has no versus enemies, so nobody falls: nobody acts, and the
      // arena's own crates light and burst for 85 s.
      const rows = arenaMapRows('rome');
      const run = () => tickFor(
        start(config(rows, ['volatileWalls', 'chainReaction'], 2024, 'rome')),
        85000
      );
      const first = run();
      // The run saw the arena act: crates lit and burst.
      expect(first.entityIds!.bomb).toBeGreaterThan(5);
      expect(run()).toEqual(first);
    });
  });
});
