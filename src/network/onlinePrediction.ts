/* eslint-disable no-param-reassign -- a held key is a mutable accumulator, as on the server */
import { gameReducer } from '../engine/reducer';
import { Direction, GameEngineState, PlayerState } from '../engine/types';
import { getMoveRepeatMs } from '../hooks/engineLoop';
import type { SentInput } from './onlineSession';

// Client-side prediction of the local player's own movement in an online
// match. The server stays the authority: it applies each input on its next
// 50 ms tick and repeats a held direction every 28 ms (18 ms for fast
// fighters), and every snapshot says which input it applied last (`ack`).
// Waiting for that snapshot costs a round trip plus up to one tick before
// the fighter moves on screen.
//
// So the browser moves its own fighter at once, through the engine's own
// MOVE rules, on a copy of the newest server state, with the server's
// repeat timing. On each snapshot it takes the server's state, re-applies
// the inputs the server has not applied yet, and continues the held key up
// to now. A prediction that agrees within a step or two is kept (and
// nudged); one that does not (a wall, a bomb, another player, a stun,
// death) is replaced: a small jump glides, a large one snaps. Bombs, other
// players and monsters always come from the server; only the own fighter's
// x, y and facing are predicted.

type Point = { x: number; y: number };

/** The server's held key for a seat: what its next ticks repeat. */
type HeldKey = {
  direction: Direction | null;
  fallback: Direction | null;
  /** Time held since the last repeat step, as the server's moveAccumulatorMs. */
  accumulatorMs: number;
};

export type PredictedStep = {
  from: Point;
  to: Point;
  /** When the step is due (performance.now() time). */
  atMs: number;
  /** How long the renderer glides it; 0 draws it at once. */
  durationMs: number;
  /** The server corrected the prediction; not a step the player took. */
  correction: boolean;
};

/**
 * A prediction that agrees with the server this closely (in cells) is kept.
 * The server repeats a held key in 50 ms bursts and the press waits for its
 * next tick, so an exact prediction still differs by a step or two.
 */
export const PREDICTION_TOLERANCE = 0.2;
/** A correction longer than this (in cells) is drawn at once, not glided. */
export const PREDICTION_SNAP_DISTANCE = 1;
/** How long a small correction glides. */
export const CORRECTION_GLIDE_MS = 100;
/**
 * An input still not acknowledged after this long never reached the server
 * (its socket dropped), so it is no longer replayed.
 */
export const LOST_INPUT_MS = 3000;
// A held key the server has not heard yet is assumed half a repeat along,
// the middle of where the server's own accumulator can be.
const HALF_STEP = 0.5;
// A replay never runs more steps than a few seconds of fast movement.
const MAX_REPLAY_STEPS = 200;
const EPSILON = 1e-6;

function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < EPSILON && Math.abs(a.y - b.y) < EPSILON;
}

function distance(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function axisSign(direction: Direction): Point {
  if (direction === 'up') return { x: 0, y: -1 };
  if (direction === 'down') return { x: 0, y: 1 };
  if (direction === 'left') return { x: -1, y: 0 };
  return { x: 1, y: 0 };
}

function pointOf(player: PlayerState): Point {
  return { x: player.x, y: player.y };
}

/** The server's state with the seat's fighter where `from` has it. */
function withOwnFrom(
  server: GameEngineState,
  seat: number,
  from: Pick<PlayerState, 'x' | 'y' | 'facing'>
): GameEngineState {
  const own = server.players[seat];
  if (!own || (own.x === from.x && own.y === from.y && own.facing === from.facing)) return server;
  return {
    ...server,
    players: server.players.map((player, index) => (
      index === seat ? {
        ...player, x: from.x, y: from.y, facing: from.facing,
      } : player
    )),
  };
}

/** How an input changes the server's held key, as server/onlineServer.ts applies it. */
function applyHeldKey(key: HeldKey, input: SentInput): void {
  if (input.direction === undefined) return;
  const next = input.direction ?? null;
  if (next && next !== key.direction) key.accumulatorMs = 0;
  key.direction = next;
  key.fallback = input.fallbackDirection ?? null;
}

export class OwnMovementPredictor {
  private seat: number | null = null;

  /** The newest server state. */
  private server: GameEngineState | null = null;

  /** The server's state with the own fighter where it is predicted to be. */
  private world: GameEngineState | null = null;

  /** Inputs sent and not acknowledged yet, oldest first. */
  private pending: SentInput[] = [];

  /** The server's held key once it applied every acknowledged input. */
  private acked: HeldKey = { direction: null, fallback: null, accumulatorMs: 0 };

  /** When the newest acknowledged input left. */
  private ackedAtMs: number | null = null;

  /** The key this tab holds now, as the server will once it hears every input. */
  private held: HeldKey = { direction: null, fallback: null, accumulatorMs: 0 };

  /** How far `world` has been advanced (performance.now() time). */
  private clockMs: number | null = null;

  private steps: PredictedStep[] = [];

  private viewCache: {
    server: GameEngineState; own: PlayerState; view: GameEngineState;
  } | null = null;

  /** The seat whose fighter this tab moves; null switches prediction off. */
  setSeat(seat: number | null): void {
    if (seat === this.seat) return;
    this.seat = seat;
    this.world = this.server;
  }

  /** The id of the fighter this tab moves, once the match is known. */
  playerId(): string | null {
    return this.seat === null ? null : this.server?.players[this.seat]?.id ?? null;
  }

  /**
   * The server started this seat's input stream again (a seat taken or
   * resumed, a match or rematch started): it holds no key and expects no
   * earlier input.
   */
  reset(): void {
    this.pending = [];
    this.acked = { direction: null, fallback: null, accumulatorMs: 0 };
    this.ackedAtMs = null;
    this.held = { direction: null, fallback: null, accumulatorMs: 0 };
    if (this.server && this.seat !== null) {
      this.adopt(this.server, this.held, this.clockMs ?? 0);
    }
  }

  /** Forgets the match: nothing is shown until the next server state. */
  clear(): void {
    this.reset();
    this.server = null;
    this.world = null;
    this.clockMs = null;
    this.steps = [];
    this.viewCache = null;
  }

  /** An input that left this tab: its first step shows at once. */
  input(input: SentInput): void {
    this.pending.push(input);
    if (!this.world || this.seat === null) {
      applyHeldKey(this.held, input);
      return;
    }
    this.advance(input.atMs);
    this.world = this.press(this.world, this.held, input, true);
  }

  /** Repeats the held key up to `atMs`, like the server's ticks will. */
  advance(atMs: number): void {
    if (this.clockMs === null || atMs <= this.clockMs) {
      if (this.clockMs === null) this.clockMs = atMs;
      return;
    }
    if (this.world && this.seat !== null) {
      this.world = this.hold(this.world, this.held, this.clockMs, atMs, true);
    }
    this.clockMs = atMs;
  }

  /**
   * A snapshot from the server: `ack` is the newest input it applied,
   * `atMs` when the snapshot arrived, `rttMs` the measured round trip.
   */
  receive(state: GameEngineState, ack: number, atMs: number, rttMs?: number): void {
    this.server = state;
    while (this.pending.length > 0 && this.pending[0].seq <= ack) {
      const input = this.pending.shift()!;
      applyHeldKey(this.acked, input);
      this.ackedAtMs = input.atMs;
    }
    // A key never acknowledged never reached the server.
    this.pending = this.pending.filter((input) => atMs - input.atMs < LOST_INPUT_MS);
    const { seat } = this;
    const own = seat === null ? undefined : state.players[seat];
    if (seat === null || !own) {
      this.world = state;
      this.clockMs = atMs;
      return;
    }
    // The server lets go of a fallen fighter's key on every tick.
    if (!own.alive) {
      this.acked.direction = null;
      this.acked.accumulatorMs = 0;
    }

    // The client time this snapshot stands for: the server built it about a
    // round trip before it arrived, after the acknowledged input left and
    // before the next one arrived.
    let since = atMs - (rttMs ?? 0);
    if (this.ackedAtMs !== null) since = Math.max(since, this.ackedAtMs);
    if (this.pending.length > 0) since = Math.min(since, this.pending[0].atMs);
    since = Math.min(since, atMs);

    const replayKey: HeldKey = {
      ...this.acked,
      accumulatorMs: this.acked.direction ? getMoveRepeatMs(own) * HALF_STEP : 0,
    };
    let replay = state;
    let at = since;
    this.pending.forEach((input) => {
      const inputAt = Math.max(input.atMs, at);
      replay = this.hold(replay, replayKey, at, inputAt, false);
      replay = this.press(replay, replayKey, input, false);
      at = inputAt;
    });
    replay = this.hold(replay, replayKey, at, atMs, false);

    this.advance(atMs);
    const current = this.world?.players[seat];
    const expected = replay.players[seat];
    // Once every input is applied and no key is held, the server's position
    // is final and the fighter settles exactly on it.
    const settled = this.pending.length === 0 && !this.held.direction && !replayKey.direction;
    const live = state.phase === 'playing' && !state.paused;
    if (
      current && expected && live && !settled && current.alive && expected.alive
      && this.held.direction === replayKey.direction
      && distance(current, expected) <= PREDICTION_TOLERANCE + EPSILON
    ) {
      // Close enough: keep the smooth prediction on the server's world, and
      // let the next repeat come a little early or late to close the gap.
      this.world = withOwnFrom(state, seat, current);
      if (this.held.direction) {
        const axis = axisSign(this.held.direction);
        const lead = ((expected.x - current.x) * axis.x + (expected.y - current.y) * axis.y) / 0.1;
        if (Math.abs(lead) >= 1 - EPSILON) {
          this.held.accumulatorMs += Math.sign(lead) * getMoveRepeatMs(own) * HALF_STEP;
        }
      }
      this.clockMs = atMs;
      return;
    }
    this.adopt(replay, replayKey, atMs);
  }

  /** The state to draw: the server's, with the own fighter where predicted. */
  view(): GameEngineState | null {
    const { server, world, seat } = this;
    if (!server || !world || seat === null || world === server) return server;
    const own = world.players[seat];
    if (!own) return server;
    const cache = this.viewCache;
    if (cache && cache.server === server && cache.own === own) return cache.view;
    const view = withOwnFrom(server, seat, own);
    this.viewCache = { server, own, view };
    return view;
  }

  /** The steps and corrections since the last call, for the renderer to glide. */
  takeSteps(): PredictedStep[] {
    const { steps } = this;
    this.steps = [];
    return steps;
  }

  /** Switches to `replay` as the prediction, gliding or snapping the jump. */
  private adopt(replay: GameEngineState, key: HeldKey, atMs: number): void {
    const seat = this.seat!;
    const before = this.world?.players[seat];
    const after = replay.players[seat];
    this.world = replay;
    this.held = { ...key };
    this.clockMs = atMs;
    if (before && after && !samePoint(before, after)) {
      const far = distance(before, after) > PREDICTION_SNAP_DISTANCE;
      this.steps.push({
        from: pointOf(before),
        to: pointOf(after),
        atMs,
        durationMs: far ? 0 : CORRECTION_GLIDE_MS,
        correction: true,
      });
    }
  }

  /** One input, as the server applies it: a new direction moves at once. */
  private press(
    state: GameEngineState,
    key: HeldKey,
    input: SentInput,
    record: boolean
  ): GameEngineState {
    if (input.direction === undefined) return state;
    const next = input.direction ?? null;
    const fallback = input.fallbackDirection ?? null;
    let moved = state;
    if (next && next !== key.direction) {
      moved = this.move(state, next, fallback, input.atMs, record);
      key.accumulatorMs = 0;
    }
    key.direction = next;
    key.fallback = fallback;
    return moved;
  }

  /** The held key's repeat steps from `fromMs` to `toMs`. */
  private hold(
    state: GameEngineState,
    key: HeldKey,
    fromMs: number,
    toMs: number,
    record: boolean
  ): GameEngineState {
    const seat = this.seat!;
    const elapsed = toMs - fromMs;
    if (!key.direction || elapsed <= 0) return state;
    // The server's held-key clock runs only while a round is under way.
    if (state.phase !== 'playing' || state.paused) return state;
    if (!state.players[seat]?.alive) {
      key.direction = null;
      key.accumulatorMs = 0;
      return state;
    }
    let world = state;
    let at = fromMs;
    let accumulator = key.accumulatorMs;
    for (let step = 0; step < MAX_REPLAY_STEPS; step += 1) {
      const player = world.players[seat];
      const repeatMs = getMoveRepeatMs(player);
      const dueAt = at + Math.max(0, repeatMs - accumulator);
      if (dueAt > toMs) break;
      at = dueAt;
      accumulator = 0;
      world = this.move(world, key.direction, key.fallback, dueAt, record);
    }
    key.accumulatorMs = accumulator + (toMs - at);
    return world;
  }

  private move(
    state: GameEngineState,
    direction: Direction,
    fallback: Direction | null,
    atMs: number,
    record: boolean
  ): GameEngineState {
    const seat = this.seat!;
    const player = state.players[seat];
    if (!player) return state;
    const next = gameReducer(state, {
      type: 'MOVE', playerId: player.id, direction, fallbackDirection: fallback ?? undefined,
    }) ?? state;
    const moved = next.players[seat];
    if (record && moved && !samePoint(player, moved)) {
      this.steps.push({
        from: pointOf(player),
        to: pointOf(moved),
        atMs,
        durationMs: getMoveRepeatMs(player),
        correction: false,
      });
    }
    return next;
  }
}
