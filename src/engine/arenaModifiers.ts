import { GameMap } from '../model/gameItem';
import {
  ArenaModifierId, ArenaRulesState, BombState, DestroyedBox, GameConfig, GameEngineState, Point,
} from './types';
import { BOX_DESTROY_MS, TICK_MS } from './constants';
import { createBomb } from './bombs';
import { mintEntityId } from './entityIds';
import { nextRandom } from './random';
import { VERSUS_ROUND_MS } from './suddenDeath';

// Optional arena rules, chosen per match (GameConfig.modifiers). Both work
// on marked crates picked from the round's seed when the round starts:
// - Volatile walls: a volatile crate lights itself at its own time in the
//   round. It turns into a lit charge (a short fuse, then a blast).
// - Chain reaction: a powder crate that a blast breaks bursts a moment
//   later with a blast of its own, which can break the next powder crate.
//   With both rules on, a volatile crate a blast breaks early bursts too.
// Charges are ordinary bombs owned by no player, so blasts, chains, drops,
// damage and the CPU's danger map all follow the usual rules. Nothing here
// draws from `rngSeed`, so the drop rolls are the same with the rules on.

export const ARENA_MODIFIER_IDS: readonly ArenaModifierId[] = ['volatileWalls', 'chainReaction'];

/** Owner of the charges the arena lights itself: no player. */
export const ARENA_CHARGE_OWNER = 'arena';

// Share of the eligible crates each rule marks, with a floor for sparse maps.
export const VOLATILE_SHARE = 0.08;
export const VOLATILE_MIN = 3;
export const POWDER_SHARE = 0.12;
export const POWDER_MIN = 4;
// No marked crate this close (in steps) to a player's start: nobody is
// caught by the arena before they can move.
export const MARK_SPAWN_CLEARANCE = 3;

// Volatile crates light between these times into the round (the last one
// at least this long before the round's clock runs out).
export const VOLATILE_FIRST_MS = 12000;
export const VOLATILE_END_MARGIN_MS = 10000;
// A lit volatile crate's fuse and reach: two seconds to step out of a cross.
export const VOLATILE_FUSE_MS = 2000;
export const VOLATILE_RANGE = 2;
// A broken powder crate bursts this long after the blast that broke it.
export const CHAIN_FUSE_MS = 400;
export const CHAIN_RANGE = 2;

// Mixed into the round's seed, so the marks never reuse the drop rolls.
const ARENA_SEED_SALT = 0xa7e7a5ed;

/** Known ids only, once each, in the catalog's order. */
export function normalizeModifiers(value: unknown): ArenaModifierId[] {
  if (!Array.isArray(value)) return [];
  return ARENA_MODIFIER_IDS.filter((id) => value.includes(id));
}

export function hasModifier(config: Pick<GameConfig, 'modifiers'>, id: ArenaModifierId): boolean {
  return config.modifiers?.includes(id) ?? false;
}

function shuffled<T>(items: T[], seed: number): { items: T[]; seed: number } {
  const out = [...items];
  let current = seed;
  for (let index = out.length - 1; index > 0; index -= 1) {
    const draw = nextRandom(current);
    current = draw.seed;
    const swap = Math.floor(draw.value * (index + 1));
    [out[index], out[swap]] = [out[swap], out[index]];
  }
  return { items: out, seed: current };
}

function markCount(total: number, share: number, min: number): number {
  return Math.min(total, Math.max(min, Math.round(total * share)));
}

/**
 * The round's marked crates, or null without arena rules. `tick` is the
 * round's first tick: volatile crates light that many ticks plus their time.
 */
export function createArenaRules(
  config: GameConfig,
  map: GameMap,
  starts: readonly Point[],
  seed: number,
  tick: number
): ArenaRulesState | null {
  const volatileOn = hasModifier(config, 'volatileWalls');
  const powderOn = hasModifier(config, 'chainReaction');
  if (!volatileOn && !powderOn) return null;

  const crates: Point[] = [];
  map.forEach((row, y) => row.forEach((cell, x) => {
    if (cell !== 'Box') return;
    const nearStart = starts.some((start) => (
      Math.abs(start.x - x) + Math.abs(start.y - y) <= MARK_SPAWN_CLEARANCE
    ));
    if (!nearStart) crates.push({ x, y });
  }));
  // eslint-disable-next-line no-bitwise -- a 32-bit seed, like random.ts
  const shuffle = shuffled(crates, (seed ^ ARENA_SEED_SALT) >>> 0);
  let rest = shuffle.items;
  let current = shuffle.seed;

  const volatileCount = volatileOn ? markCount(crates.length, VOLATILE_SHARE, VOLATILE_MIN) : 0;
  const roundMs = config.challenge?.timeLimitMs ?? VERSUS_ROUND_MS;
  const lastMs = Math.max(VOLATILE_FIRST_MS, roundMs - VOLATILE_END_MARGIN_MS);
  const volatile = rest.slice(0, volatileCount).map((crate) => {
    const draw = nextRandom(current);
    current = draw.seed;
    const lightMs = VOLATILE_FIRST_MS + draw.value * (lastMs - VOLATILE_FIRST_MS);
    return { x: crate.x, y: crate.y, lightTick: tick + Math.ceil(lightMs / TICK_MS) };
  });
  rest = rest.slice(volatileCount);
  const powder = powderOn
    ? rest.slice(0, markCount(rest.length, POWDER_SHARE, POWDER_MIN))
    : [];
  return { volatile, powder };
}

/** The state with this round's marked crates; unchanged without arena rules. */
export function withArenaRules(state: GameEngineState): GameEngineState {
  const rules = createArenaRules(
    state.config,
    state.map,
    state.players.map((player) => ({ x: player.x, y: player.y })),
    state.rngSeed,
    state.tick
  );
  return rules ? { ...state, arenaRules: rules } : state;
}

type Charge = { x: number; y: number; range: number; fuseMs: number };

// Each charge is an ordinary bomb on the board. A volatile crate's charge
// replaces the crate (it breaks open, empty: the charge was its cargo).
function lightCharges(state: GameEngineState, charges: Charge[]): GameEngineState {
  const map = state.map.map((row) => [...row]);
  const bombs: BombState[] = [...state.bombs];
  const destroyedBoxes: DestroyedBox[] = [...state.destroyedBoxes];
  let ids = state.entityIds;
  charges.forEach((charge) => {
    const cell = map[charge.y]?.[charge.x];
    if (cell !== 'Empty' && cell !== 'Box') return;
    if (cell === 'Box') {
      destroyedBoxes.push({
        x: charge.x,
        y: charge.y,
        ticksRemaining: BOX_DESTROY_MS,
        pendingPowerUp: null,
        pendingOutcome: null,
      });
    }
    map[charge.y][charge.x] = {
      range: charge.range,
      coords: { x: charge.x, y: charge.y },
      ownerId: ARENA_CHARGE_OWNER,
    };
    const [id, minted] = mintEntityId(ids, 'bomb');
    ids = minted;
    bombs.push(createBomb(
      id,
      ARENA_CHARGE_OWNER,
      charge.x,
      charge.y,
      charge.range,
      false,
      'standard',
      charge.fuseMs
    ));
  });
  return {
    ...state, map, bombs, destroyedBoxes, entityIds: ids,
  };
}

/**
 * Lights the volatile crates whose time has come and bursts the marked
 * crates a blast broke since the last tick. A crate that is no longer a crate
 * and whose cell is not open floor (a pressure block, a bomb set on it) is
 * simply dropped. Returns the same state when nothing happened.
 */
export function tickArenaRules(state: GameEngineState): GameEngineState {
  const rules = state.arenaRules;
  if (!rules || (rules.volatile.length === 0 && rules.powder.length === 0)) return state;
  const chain = hasModifier(state.config, 'chainReaction');
  const charges: Charge[] = [];
  let changed = false;

  const burst = (x: number, y: number) => {
    if (chain && state.map[y]?.[x] === 'Empty') {
      charges.push({
        x, y, range: CHAIN_RANGE, fuseMs: CHAIN_FUSE_MS,
      });
    }
  };

  const volatile = rules.volatile.filter((crate) => {
    const cell = state.map[crate.y]?.[crate.x];
    if (cell !== 'Box') {
      changed = true;
      burst(crate.x, crate.y);
      return false;
    }
    if (state.tick < crate.lightTick) return true;
    changed = true;
    charges.push({
      x: crate.x, y: crate.y, range: VOLATILE_RANGE, fuseMs: VOLATILE_FUSE_MS,
    });
    return false;
  });
  const powder = rules.powder.filter((crate) => {
    if (state.map[crate.y]?.[crate.x] === 'Box') return true;
    changed = true;
    burst(crate.x, crate.y);
    return false;
  });

  if (!changed) return state;
  const next = { ...state, arenaRules: { volatile, powder } };
  return charges.length > 0 ? lightCharges(next, charges) : next;
}
