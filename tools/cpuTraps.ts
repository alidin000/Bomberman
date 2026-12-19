/* eslint-disable no-console -- a command-line report */
// How CPU players fare under the arena rules (Volatile walls, Chain
// reaction): CPU-vs-CPU matches through the game's own engine loop and CPU
// code, with each rule set on the same maps, seeds and fighters. It counts
// deaths by cause (an arena charge or chain, a rival's bomb, the CPU's own
// bomb, sudden death, monsters), the seats' wins, and what one CPU decision
// costs. Run from the repository root:
//
//   npm run cpu:traps -- [--matches 24] [--workers 3] [--levels hard,normal,easy]
//
// A death to an arena charge is one whose blast or flame belongs to no
// player: in Local Arena only the rules' charges are such bombs.
import { availableParallelism } from 'node:os';
import {
  Worker, isMainThread, parentPort, workerData,
} from 'node:worker_threads';
import {
  advanceEngineFrame, applyEngineAction, createEngineLoop, getMoveRepeatMs,
} from '../src/hooks/engineLoop';
import { createCpuSquad, thinkCpuPlayer } from '../src/ai/cpuPlayer';
import {
  ROUND_START_COUNTDOWN_MS,
  VERSUS_ROUND_MS,
  parseMapRows,
} from '../src/engine';
import { PRESSURE_FILL_MS } from '../src/engine/suddenDeath';
import type {
  ArenaModifierId, GameConfig, GameEngineState, PlayerSlotController,
} from '../src/engine/types';
import { CHARACTER_DEFINITIONS, CharacterId } from '../src/content';
import { ArenaMapId, arenaMapRows } from '../src/content/arenaMaps';

const FRAME_MS = 1000 / 60;
const MAX_FRAMES = Math.ceil(
  (ROUND_START_COUNTDOWN_MS + VERSUS_ROUND_MS + PRESSURE_FILL_MS + 30_000) / FRAME_MS
);
// Decisions are timed on a fresh copy of the CPUs every this many ticks.
const PROBE_EVERY_TICKS = 40;

const MAPS: ArenaMapId[] = ['hiddenLeaf', 'hiddenMist', 'rome'];
const RULE_SETS: { label: string; modifiers: ArenaModifierId[] }[] = [
  { label: 'none', modifiers: [] },
  { label: 'volatile', modifiers: ['volatileWalls'] },
  { label: 'chain', modifiers: ['chainReaction'] },
  { label: 'both', modifiers: ['volatileWalls', 'chainReaction'] },
];
const FIGHTERS: CharacterId[] = CHARACTER_DEFINITIONS.map((character) => character.id);

type Cause = 'rule' | 'rival' | 'own' | 'pressure' | 'monster' | 'other';
const CAUSES: Cause[] = ['rule', 'rival', 'own', 'pressure', 'monster', 'other'];

interface Task {
  level: 'easy' | 'normal' | 'hard';
  rules: number;
  map: number;
  match: number;
}

interface Result {
  deaths: Record<Cause, number>;
  /** Seat that won (0 or 1), -1 a draw, -2 a match that never ended. */
  winner: number;
  endMs: number;
  thinkMs: number[];
}

function causeOf(state: GameEngineState, slot: number): Cause {
  const player = state.players[slot];
  const cause = player.deathCause;
  if (!cause) return 'other';
  if (cause.kind === 'blast' || cause.kind === 'flame') {
    if (cause.byPlayerId === undefined) return 'rule';
    return cause.byPlayerId === player.id ? 'own' : 'rival';
  }
  if (cause.kind === 'pressure') return 'pressure';
  if (cause.kind === 'enemy' || cause.kind === 'ghost' || cause.kind === 'hazard') return 'monster';
  return 'other';
}

// What one decision costs mid-match: a fresh copy of the CPUs that has
// noticed every bomb on the field, each thinking once.
function probeThinking(state: GameEngineState, samples: number[]): void {
  const probe = createCpuSquad(state);
  if (!probe) return;
  for (let k = 0; k < probe.brains.length; k += 1) {
    const brain = probe.brains[k];
    if (state.players[brain.slot].alive) {
      state.bombs.forEach((bomb) => brain.seen.set(bomb.id, state.tick - 1000));
      brain.rethink = true;
      const t0 = performance.now();
      thinkCpuPlayer(probe, brain, state, getMoveRepeatMs);
      samples.push(performance.now() - t0);
    }
  }
}

function playMatch(task: Task): Result {
  const pair = task.match % (FIGHTERS.length * (FIGHTERS.length - 1));
  const first = FIGHTERS[Math.floor(pair / (FIGHTERS.length - 1))];
  const rest = FIGHTERS.filter((id) => id !== first);
  const second = rest[pair % (FIGHTERS.length - 1)];
  const level: PlayerSlotController = `cpu-${task.level}`;
  const mapId = MAPS[task.map];
  const { modifiers } = RULE_SETS[task.rules];
  const config: GameConfig = {
    mode: 'local',
    numPlayers: 2,
    totalRounds: 1,
    selectedMap: mapId,
    map: parseMapRows(arenaMapRows(mapId)),
    selectedCharacters: [first, second],
    // The same seed for a match under every rule set: only the rules differ.
    seed: 7000 + task.map * 1013 + task.match * 37,
    controllers: [level, level],
    ...(modifiers.length > 0 ? { modifiers } : {}),
  };
  const loop = createEngineLoop();
  applyEngineAction(loop, { type: 'INIT', config });
  const thinkMs: number[] = [];
  let lastProbe = -1;
  for (let frame = 0; frame < MAX_FRAMES && loop.state!.phase === 'playing'; frame += 1) {
    advanceEngineFrame(loop, FRAME_MS);
    const state = loop.state!;
    if (state.phase === 'playing' && state.roundStartTicksRemaining <= 0
      && state.tick - lastProbe >= PROBE_EVERY_TICKS) {
      lastProbe = state.tick;
      probeThinking(state, thinkMs);
    }
  }
  const state = loop.state!;
  const deaths = Object.fromEntries(CAUSES.map((cause) => [cause, 0])) as Record<Cause, number>;
  state.players.forEach((player, slot) => {
    if (!player.alive) deaths[causeOf(state, slot)] += 1;
  });
  let winner = -2;
  if (state.phase !== 'playing') {
    const won = state.roundWinners[0];
    winner = state.players.findIndex((player) => player.id === won);
  }
  return {
    deaths, winner, endMs: state.roundElapsedMs, thinkMs,
  };
}

function options() {
  const args = process.argv.slice(2);
  const value = (name: string) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : undefined;
  };
  return {
    matches: Number(value('matches') ?? 24),
    workers: Number(value('workers') ?? Math.max(1, Math.min(3, availableParallelism() - 1))),
    levels: (value('levels') ?? 'hard,normal,easy').split(',') as Task['level'][],
  };
}

function percentile(sorted: number[], share: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
}

function report(tasks: Task[], results: Result[], matchesPerCell: number): void {
  const levels = [...new Set(tasks.map((task) => task.level))];
  levels.forEach((level) => {
    console.log(`\n### CPU ${level} vs CPU ${level}: ${MAPS.join(', ')}, ${matchesPerCell} matches per map\n`);
    console.log('| Rules | Matches | Deaths /100 | Rule | Rival | Own | Sudden death | Monster | P1 wins | P2 wins | Draws | Median s | Think mean ms | p50 | p99 | max |');
    console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    RULE_SETS.forEach((rules, index) => {
      const mine = results.filter((_, i) => tasks[i].level === level && tasks[i].rules === index);
      if (mine.length === 0) return;
      const per100 = (count: number) => ((count * 100) / mine.length).toFixed(0);
      const sum = (cause: Cause) => mine.reduce((total, result) => total + result.deaths[cause], 0);
      const all = CAUSES.reduce((total, cause) => total + sum(cause), 0);
      const think = mine.flatMap((result) => result.thinkMs).sort((a, b) => a - b);
      const mean = think.reduce((total, ms) => total + ms, 0) / Math.max(1, think.length);
      const ends = mine.map((result) => result.endMs).sort((a, b) => a - b);
      const wins = (seat: number) => mine.filter((result) => result.winner === seat).length;
      console.log(`| ${rules.label} | ${mine.length} | ${per100(all)} | ${per100(sum('rule'))} | ${per100(sum('rival'))} | ${per100(sum('own'))} | ${per100(sum('pressure'))} | ${per100(sum('monster'))} | ${wins(0)} | ${wins(1)} | ${wins(-1) + wins(-2)} | ${(percentile(ends, 0.5) / 1000).toFixed(0)} | ${mean.toFixed(3)} | ${percentile(think, 0.5).toFixed(3)} | ${percentile(think, 0.99).toFixed(3)} | ${percentile(think, 1).toFixed(2)} |`);
    });
  });
}

async function main(): Promise<void> {
  const { matches, workers, levels } = options();
  const tasks: Task[] = levels.flatMap((level) => RULE_SETS.flatMap((_, rules) => MAPS.flatMap(
    (__, map) => Array.from({ length: matches }, (___, match) => ({
      level, rules, map, match,
    }))
  )));
  const started = Date.now();
  const results: Result[] = new Array(tasks.length);
  if (workers <= 1) {
    tasks.forEach((task, index) => { results[index] = playMatch(task); });
  } else {
    let next = 0;
    await Promise.all(Array.from({ length: workers }, () => new Promise<void>((resolve, reject) => {
      const worker = new Worker(process.argv[1], { workerData: { worker: true } });
      const send = () => {
        if (next >= tasks.length) {
          worker.terminate().then(() => resolve(), reject);
          return;
        }
        const index = next;
        next += 1;
        worker.postMessage({ index, task: tasks[index] });
      };
      worker.on('message', ({ index, result }: { index: number; result: Result }) => {
        results[index] = result;
        send();
      });
      worker.on('error', reject);
      send();
    })));
  }
  console.log(`${tasks.length} matches in ${Math.round((Date.now() - started) / 1000)} s`);
  report(tasks, results, matches);
}

if (isMainThread) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
} else if (workerData?.worker) {
  parentPort!.on('message', ({ index, task }: { index: number; task: Task }) => {
    parentPort!.postMessage({ index, result: playMatch(task) });
  });
}
