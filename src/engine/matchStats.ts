// Each step's stats are a fresh copy (editableStats), filled in place.
/* eslint-disable no-param-reassign */
import { GameAction } from './actions';
import { FLAME_HURT_RADIUS } from './grid';
import {
  ExplosionCell,
  GameEngineState,
  MatchEvent,
  MatchStats,
  PlayerMatchStats,
  PlayerState,
} from './types';

// The match's event log (GameEngineState.matchStats). The reducer diffs each
// step's state against the one before it and counts what happened: falls,
// pickups, close escapes and round time survived. Chain reactions are
// counted where the blast resolves (explodeBombs), since only it knows which
// bomb set off which. Nothing here feeds back into the simulation.

/** The log keeps this many latest events; the counters keep everything. */
export const MATCH_EVENT_LOG_LIMIT = 24;

/**
 * A close escape: a fresh blast came within this many cells of a player's
 * burn box (FLAME_HURT_RADIUS) without touching it. Standing still at the
 * centre of the tile beside a blast leaves 0.35, the usual way to wait one
 * out, so it does not count: the body must have been over the edge of that
 * tile, toward the flame (a ninja caught mid-run, or just past a ray's end).
 */
export const CLOSE_ESCAPE_GAP = 0.3;

// A flame burns a body whose centre is within this far of its cell centre on
// both axes (positionOverlapsCell with FLAME_HURT_RADIUS).
const BURN_REACH = 0.5 + FLAME_HURT_RADIUS;

function emptyPlayerStats(): PlayerMatchStats {
  return {
    eliminations: 0,
    selfEliminations: 0,
    falls: 0,
    powerUps: 0,
    closeEscapes: 0,
    biggestChain: 0,
    survivalTicks: 0,
  };
}

/**
 * The gap, in cells, between a player's burn box and a flame cell: 0 when
 * the flame burns them, else the straight-line distance between the two
 * squares. Rounded to hundredths so the log stays stable as JSON.
 */
export function escapeGap(player: Pick<PlayerState, 'x' | 'y'>, cell: { x: number; y: number }): number {
  const gapX = Math.max(0, Math.abs(player.x - cell.x) - BURN_REACH);
  const gapY = Math.max(0, Math.abs(player.y - cell.y) - BURN_REACH);
  return Math.round(Math.sqrt(gapX * gapX + gapY * gapY) * 100) / 100;
}

/** Flame cells a bomb lit (or relit) this step: new, or with more time than before. */
function freshBlastCells(before: ExplosionCell[], after: ExplosionCell[]): ExplosionCell[] {
  const previous = new Map(before.map((cell) => [`${cell.x},${cell.y}`, cell.ticksRemaining]));
  return after.filter((cell) => {
    if (cell.chipDamage) return false;
    const was = previous.get(`${cell.x},${cell.y}`);
    return was === undefined || cell.ticksRemaining > was;
  });
}

/** A copy of the stats to change: called once per step that records anything. */
function editableStats(stats: MatchStats | undefined): MatchStats {
  if (!stats) return { players: {}, roundStartTick: 0, log: [] };
  const players: Record<string, PlayerMatchStats> = {};
  Object.keys(stats.players).forEach((id) => {
    players[id] = { ...stats.players[id] };
  });
  return { players, roundStartTick: stats.roundStartTick, log: [...stats.log] };
}

function playerStats(stats: MatchStats, playerId: string): PlayerMatchStats {
  if (!stats.players[playerId]) stats.players[playerId] = emptyPlayerStats();
  return stats.players[playerId];
}

function logEvent(stats: MatchStats, event: MatchEvent): void {
  stats.log.push(event);
  const over = stats.log.length - MATCH_EVENT_LOG_LIMIT;
  if (over > 0) stats.log.splice(0, over);
}

/**
 * Counts the chain reactions one blast set off: `chains` lists, per bomb that
 * went off on its own, its owner and how many bombs went off with it (itself
 * included). Chains of one bomb are not events.
 */
export function recordChainReactions(
  state: GameEngineState,
  chains: { ownerId?: string; length: number }[]
): GameEngineState {
  const real = chains.filter((chain) => chain.length >= 2);
  if (real.length === 0) return state;
  const stats = editableStats(state.matchStats);
  real.forEach(({ ownerId, length }) => {
    const owner = ownerId && state.players.some((player) => player.id === ownerId)
      ? ownerId
      : undefined;
    if (owner) {
      const own = playerStats(stats, owner);
      own.biggestChain = Math.max(own.biggestChain, length);
    }
    logEvent(stats, {
      kind: 'chain',
      round: state.round,
      tick: state.tick,
      ...(owner ? { playerId: owner } : {}),
      length,
    });
  });
  return { ...state, matchStats: stats };
}

/**
 * Records the events of one reducer step: who fell (and to whose bomb), who
 * picked up a power-up, who escaped a fresh blast by a hair, and, when the
 * round ends, how long each survivor lasted. Returns `after`, with new stats
 * only if something happened.
 */
export function trackMatchEvents(
  before: GameEngineState | null,
  after: GameEngineState | null,
  action: GameAction
): GameEngineState | null {
  if (!before || !after || before === after) return after;
  // A new match starts its own log.
  if (action.type === 'INIT' || action.type === 'RESTART') return after;

  // Copied on the first event of the step, then changed in place.
  const draft: { stats?: MatchStats } = {};
  const edit = (): MatchStats => {
    draft.stats ??= editableStats(after.matchStats);
    return draft.stats;
  };
  const startTick = () => (draft.stats ?? after.matchStats)?.roundStartTick ?? 0;

  if (before.players !== after.players) {
    after.players.forEach((player, index) => {
      const previous = before.players[index];
      if (!previous || previous.id !== player.id || previous.alive === player.alive) return;
      if (player.alive) {
        // Back up (a campaign or raid regroup): this life starts now, so take
        // off the time since the round started that its fall or the round's
        // end will add. Each life then counts once.
        const elapsed = after.tick - startTick();
        if (elapsed > 0) playerStats(edit(), player.id).survivalTicks -= elapsed;
        return;
      }
      const by = player.deathCause?.byPlayerId;
      const fallen = playerStats(edit(), player.id);
      fallen.falls += 1;
      // Alive through the ticks before this step. Rounds end only on a
      // tick, so whoever outlives this step outlasts them.
      fallen.survivalTicks += before.tick - startTick();
      if (by === player.id) fallen.selfEliminations += 1;
      else if (by && after.players.some((other) => other.id === by)) {
        playerStats(edit(), by).eliminations += 1;
      }
      logEvent(edit(), {
        kind: 'elimination',
        round: after.round,
        tick: after.tick,
        playerId: player.id,
        ...(by ? { byPlayerId: by } : {}),
        ...(player.deathCause ? { cause: player.deathCause.kind } : {}),
      });
    });
  }

  // Pickups happen on a move. A tick rebuilds every message, so only a
  // move's messages are compared, by identity.
  if (action.type === 'MOVE' && after.pickupMessages !== before.pickupMessages) {
    const seen = new Set(before.pickupMessages);
    after.pickupMessages.forEach((message) => {
      if (!seen.has(message)) playerStats(edit(), message.playerId).powerUps += 1;
    });
  }

  if (after.explosions !== before.explosions && after.explosions.length > 0) {
    const fresh = freshBlastCells(before.explosions, after.explosions);
    if (fresh.length > 0) {
      after.players.forEach((player, index) => {
        if (!player.alive || !before.players[index]?.alive) return;
        const gap = Math.min(...fresh.map((cell) => escapeGap(player, cell)));
        if (gap <= 0 || gap > CLOSE_ESCAPE_GAP) return;
        const own = playerStats(edit(), player.id);
        own.closeEscapes += 1;
        own.closestEscape = Math.min(own.closestEscape ?? gap, gap);
        logEvent(edit(), {
          kind: 'closeEscape', round: after.round, tick: after.tick, playerId: player.id, gap,
        });
      });
    }
  }

  if (before.phase === 'playing' && after.phase !== 'playing') {
    const ended = edit();
    after.players.forEach((player) => {
      if (player.alive) playerStats(ended, player.id).survivalTicks += after.tick - startTick();
    });
    ended.roundStartTick = after.tick;
  }

  return draft.stats ? { ...after, matchStats: draft.stats } : after;
}
