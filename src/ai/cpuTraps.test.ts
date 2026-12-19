/* eslint-disable no-param-reassign */
import { readFileSync } from 'node:fs';
import { parseMapRows } from '../engine/mapLoader';
import { createBomb } from '../engine/bombs';
import { withBomb } from '../engine/entityIds.testutil';
import { ARENA_CHARGE_OWNER, CHAIN_FUSE_MS } from '../engine/arenaModifiers';
import { EXPLOSION_MS, TICK_MS } from '../engine/constants';
import {
  ArenaModifierId, ArenaRulesState, GameConfig, GameEngineState, PlayerSlotController,
} from '../engine/types';
import {
  EngineLoop,
  advanceEngineFrame,
  applyEngineAction,
  createEngineLoop,
  getMoveRepeatMs,
} from '../hooks/engineLoop';
import { CpuSquad, createCpuSquad, thinkCpuPlayer } from './cpuPlayer';

// CPU players and the arena rules: what they foresee of Chain reaction
// bursts and lit Volatile crates, and what they do about it.

const FRAME_MS = 1000 / 60;
const WIDTH = 15;
// A burst lands up to a tick after the blast that broke its crate.
const BURST_FLAMES_MS = EXPLOSION_MS + TICK_MS;

function arena(rows: string[]) {
  return parseMapRows(rows.map((row) => row.split('')));
}

function config(
  map: GameConfig['map'],
  controllers: PlayerSlotController[],
  modifiers: ArenaModifierId[],
  seed = 7,
  selectedMap = 'cpu-test'
): GameConfig {
  return {
    mode: 'local',
    numPlayers: 2,
    totalRounds: 1,
    selectedMap,
    map,
    selectedCharacters: ['sasuke', 'naruto'],
    seed,
    controllers,
    modifiers,
  };
}

// A started round with exactly these marked crates.
function startRound(game: GameConfig, rules?: ArenaRulesState): EngineLoop {
  const loop = createEngineLoop();
  applyEngineAction(loop, { type: 'INIT', config: game });
  while (loop.state!.roundStartTicksRemaining > 0) advanceEngineFrame(loop, FRAME_MS);
  if (rules) loop.state = { ...loop.state!, arenaRules: rules };
  return loop;
}

function run(loop: EngineLoop, ms: number, onFrame?: (state: GameEngineState) => void) {
  for (let t = 0; t < ms && loop.state!.phase === 'playing'; t += FRAME_MS) {
    advanceEngineFrame(loop, FRAME_MS);
    onFrame?.(loop.state!);
  }
}

function placeBomb(
  loop: EngineLoop,
  ownerId: string,
  x: number,
  y: number,
  range: number,
  fuseMs: number
) {
  const map = loop.state!.map.map((row) => [...row]);
  map[y][x] = { range, coords: { x, y }, ownerId };
  loop.state = withBomb(
    { ...loop.state!, map },
    (id) => createBomb(id, ownerId, x, y, range, false, 'standard', fuseMs)
  );
}

function movePlayer(loop: EngineLoop, slot: number, x: number, y: number, activeBombs = 0) {
  loop.state = {
    ...loop.state!,
    players: loop.state!.players.map((player, index) => (
      index === slot ? {
        ...player, x, y, activeBombs,
      } : player
    )),
  };
}

// One decision by the first CPU, which noticed every bomb long ago; its
// danger field is left in squad.live.
function think(state: GameEngineState, squad = createCpuSquad(state)!): CpuSquad {
  const brain = squad.brains[0];
  state.bombs.forEach((bomb) => brain.seen.set(bomb.id, state.tick - 1000));
  brain.rethink = true;
  thinkCpuPlayer(squad, brain, state, getMoveRepeatMs);
  return squad;
}

const cell = (x: number, y: number) => y * WIDTH + x;

// Two crates on row 4, two cells apart: a burst from the first reaches the second.
const TWO_CRATES = [
  'WWWWWWWWWWWWWWW',
  'W             W',
  'W             W',
  'W             W',
  'W     B B     W',
  'W             W',
  'W             W',
  'W             W',
  'W             W',
  'WWWWWWWWWWWWWWW',
];

describe('CPU danger field under the arena rules', () => {
  function twoCrates(
    level: PlayerSlotController,
    modifiers: ArenaModifierId[],
    rules?: ArenaRulesState
  ) {
    const loop = startRound(config(arena(TWO_CRATES), [level, 'human'], modifiers), rules);
    // The rival's bomb two cells left of the first crate: its blast breaks it.
    placeBomb(loop, 'player2', 4, 4, 2, 1200);
    return think(loop.state!).live;
  }

  it('foresees a powder crate burst one chain fuse after the blast, and the burst it sets off next', () => {
    const live = twoCrates('cpu-hard', ['chainReaction'], {
      volatile: [], powder: [{ x: 6, y: 4 }, { x: 8, y: 4 }],
    });
    const first = 1200 + CHAIN_FUSE_MS;
    const second = first + CHAIN_FUSE_MS;
    // Above the first crate: only its burst reaches here.
    expect(live.burst[cell(6, 3)]).toBe(first);
    expect(live.onset[cell(6, 3)]).toBe(first);
    expect(live.clear[cell(6, 3)]).toBe(first + BURST_FLAMES_MS);
    // The second crate stood in the first burst's way, then burst itself.
    expect(live.burst[cell(8, 2)]).toBe(second);
    expect(live.burst[cell(10, 4)]).toBe(second);
    expect(live.onset[cell(10, 4)]).toBe(second);
    expect(live.burst[cell(11, 4)]).toBe(Infinity);
    expect(live.onset[cell(11, 4)]).toBe(Infinity);
    expect(live.chainEnd).toBe(second + BURST_FLAMES_MS);
  });

  it('counts an unlit volatile crate as a powder keg only with Chain reaction on', () => {
    const crate = { x: 6, y: 4, lightTick: 1_000_000 };
    const chained = twoCrates('cpu-hard', ['volatileWalls', 'chainReaction'], {
      volatile: [crate], powder: [],
    });
    expect(chained.burst[cell(6, 2)]).toBe(1200 + CHAIN_FUSE_MS);

    const plain = twoCrates('cpu-hard', ['volatileWalls'], { volatile: [crate], powder: [] });
    expect(plain.burst[cell(6, 2)]).toBe(Infinity);
    expect(plain.onset[cell(6, 2)]).toBe(Infinity);
    expect(plain.chainEnd).toBe(0);
  });

  it('adds nothing without arena rules', () => {
    const live = twoCrates('cpu-hard', []);
    expect(live.burst.every((at) => at === Infinity)).toBe(true);
    expect(live.onset[cell(6, 3)]).toBe(Infinity);
    // The blast itself is still there.
    expect(live.onset[cell(5, 4)]).toBe(1200);
  });

  it('treats a lit volatile crate as a bomb with the charge\'s own reach', () => {
    const loop = startRound(config(arena(TWO_CRATES), ['cpu-hard', 'human'], ['volatileWalls']), {
      volatile: [{ x: 6, y: 4, lightTick: 0 }], powder: [],
    });
    run(loop, 2 * TICK_MS);
    const charge = loop.state!.bombs.find((bomb) => bomb.ownerId === ARENA_CHARGE_OWNER);
    expect(charge).toMatchObject({ x: 6, y: 4 });
    const { live } = think(loop.state!);
    expect(live.onset[cell(6, 2)]).toBe(charge!.ticksRemaining);
    expect(live.onset[cell(4, 4)]).toBe(charge!.ticksRemaining);
    expect(live.onset[cell(6, 1)]).toBe(Infinity);
  });

  // Twelve powder crates, each beside a bomb that breaks it; the cell two
  // past each crate only its burst reaches.
  const ROWS_OF_CRATES = [
    'WWWWWWWWWWWWWWW',
    'W             W',
    ...Array.from({ length: 6 }, () => 'W  B       B  W'),
    'W             W',
    'WWWWWWWWWWWWWWW',
  ];
  function foreseen(live: CpuSquad['live']): number[] {
    return [2, 3, 4, 5, 6, 7]
      .flatMap((y) => [cell(5, y), cell(9, y)])
      .filter((at) => live.burst[at] < Infinity);
  }
  function rowsOfCrates(level: PlayerSlotController) {
    const powder = [2, 3, 4, 5, 6, 7].flatMap((y) => [{ x: 3, y }, { x: 11, y }]);
    const loop = startRound(config(arena(ROWS_OF_CRATES), [level, 'human'], ['chainReaction']), {
      volatile: [], powder,
    });
    [2, 3, 4, 5, 6, 7].forEach((y) => {
      placeBomb(loop, 'player2', 2, y, 1, 1500);
      placeBomb(loop, 'player2', 12, y, 1, 1500);
    });
    return loop;
  }

  it('lets CPU Hard foresee every burst', () => {
    const loop = rowsOfCrates('cpu-hard');
    expect(foreseen(think(loop.state!).live)).toHaveLength(12);
  });

  it('lets CPU Easy foresee only some bursts, and the same ones each time it thinks', () => {
    const loop = rowsOfCrates('cpu-easy');
    const squad = think(loop.state!);
    const first = foreseen(squad.live);
    expect(first.length).toBeGreaterThan(0);
    expect(first.length).toBeLessThan(12);
    run(loop, 200);
    expect(foreseen(think(loop.state!, squad).live)).toEqual(first);
  });
});

describe('CPU play under the arena rules', () => {
  // The rival's bomb (4,4) is about to break a powder crate (6,4). The CPU
  // (7,4) stands outside the blast but in the dead-end corridor the burst
  // covers up to (8,4).
  const CORRIDOR = [
    'WWWWWWWWWWWWWWW',
    'W             W',
    'WWWWWWWWWWWWWWW',
    'WWWWWWWWWWWWWWW',
    'WWWW  B    WWWW',
    'WWWWWWWWWWWWWWW',
    'WWWWWWWWWWWWWWW',
    'WWWWWWWWWWWWW W',
    'WWWWWWWWWWWWW W',
    'WWWWWWWWWWWWWWW',
  ];

  it('leaves a cell a powder burst will cover before the crate breaks, for one past its reach', () => {
    const loop = startRound(config(arena(CORRIDOR), ['cpu-hard', 'human'], ['chainReaction']), {
      volatile: [], powder: [{ x: 6, y: 4 }],
    });
    movePlayer(loop, 0, 7, 4);
    placeBomb(loop, 'player2', 4, 4, 2, 300);
    const squad = think(loop.state!);
    const brain = squad.brains[0];
    expect(brain.fleeing).toBe(true);
    const refuge = brain.path[brain.pathLen - 1];
    expect(refuge % WIDTH).toBeGreaterThanOrEqual(9);
    expect(squad.live.burst[refuge]).toBe(Infinity);
  });

  // The rival is shut in below a powder crate; a plain crate is nearer the
  // CPU (6,1), the other way.
  const SHUT_IN = [
    'WWWWWWWWWWWWWWW',
    'W             W',
    'WWWWBWWWWWBWWWW',
    'WWWWWWWWWW WWWW',
    'WWWWWWWWWWWWWWW',
    'WWWWWWWWWWWWWWW',
    'WWWWWWWWWWWWWWW',
    'WWWWWWWWWWWWW W',
    'WWWWWWWWWWWWW W',
    'WWWWWWWWWWWWWWW',
  ];

  function firstBomb(level: PlayerSlotController) {
    const loop = startRound(config(arena(SHUT_IN), [level, 'human'], ['chainReaction']), {
      volatile: [], powder: [{ x: 10, y: 2 }],
    });
    movePlayer(loop, 0, 6, 1);
    movePlayer(loop, 1, 10, 3);
    let first: { x: number; y: number } | null = null;
    run(loop, 6000, (state) => {
      const bomb = state.bombs.find((b) => b.ownerId === 'player1');
      if (!first && bomb) first = { x: bomb.x, y: bomb.y };
    });
    return { first, rival: loop.state!.players[1] };
  }

  it('makes CPU Hard bomb the powder crate whose burst reaches a shut-in rival', () => {
    const { first, rival } = firstBomb('cpu-hard');
    expect(first).toEqual({ x: 10, y: 1 });
    expect(rival.alive).toBe(false);
  });

  it('leaves CPU Normal farming the nearest crate instead', () => {
    expect(firstBomb('cpu-normal').first).toEqual({ x: 4, y: 1 });
  });
});

describe('CPU decision cost under the arena rules', () => {
  it('stays well under a millisecond on a 35x35 stage with both rules on', () => {
    const rows = readFileSync('public/maps/hiddenLeaf.txt', 'utf8').trim().split(/\r?\n/);
    const game: GameConfig = {
      ...config(arena(rows), ['human', 'cpu-hard', 'cpu-hard'], ['volatileWalls', 'chainReaction'], 99, 'hiddenLeaf'),
      numPlayers: 3,
      selectedCharacters: ['naruto', 'deidara', 'sasuke'],
    };
    const loop = startRound(game);
    run(loop, 15000);
    const state = loop.state!;
    const squad = loop.cpu!;
    const samples: number[] = [];
    for (let round = 0; round < 400; round += 1) {
      squad.brains.forEach((brain) => {
        if (!state.players[brain.slot].alive) return;
        brain.rethink = true;
        const t0 = performance.now();
        thinkCpuPlayer(squad, brain, state, getMoveRepeatMs);
        samples.push(performance.now() - t0);
      });
    }
    samples.sort((a, b) => a - b);
    const mean = samples.reduce((sum, ms) => sum + ms, 0) / samples.length;
    expect(samples.length).toBeGreaterThan(0);
    expect(mean).toBeLessThan(1);
    expect(samples[Math.floor(samples.length / 2)]).toBeLessThan(0.5);
  });
});
