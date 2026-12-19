// @vitest-environment node
import { snapshotForDelivery } from '../../server/onlineServer';
import { arenaMapRows } from '../content/arenaMaps';
import { getStageDefinition } from '../content/stages';
import { TICK_MS } from '../engine/constants';
import { loadCampaignMapRows, parseMapRows } from '../engine/mapLoader';
import { gameReducer } from '../engine/reducer';
import { Direction, GameConfig, GameEngineState } from '../engine/types';
import { GameAction } from '../engine/actions';
import { applyStateDiff, diffState, StateDiff } from './stateDiff';

// The server sends each step as edits to the state a seat already holds
// (diffState); the browser rebuilds the step from them (applyStateDiff).
// These play real matches through the reducer, as the room server does,
// and send every step through JSON as the socket would.

const SEATS = ['naruto', 'sasuke', 'deidara', 'gaara'] as const;
const DIRECTIONS: Direction[] = ['up', 'down', 'left', 'right'];

function versusConfig(seed: number): GameConfig {
  return {
    mode: 'onlinePreview',
    numPlayers: 4,
    totalRounds: 3,
    selectedMap: 'hiddenLeaf',
    stageId: 'hiddenLeaf',
    map: parseMapRows(arenaMapRows('hiddenLeaf')),
    selectedCharacters: [...SEATS],
    seed,
  };
}

function raidConfig(seed: number): GameConfig {
  const stage = getStageDefinition('hiddenLeaf');
  return {
    mode: 'solo',
    numPlayers: 4,
    totalRounds: 1,
    selectedMap: stage.mapId,
    stageId: 'hiddenLeaf',
    map: parseMapRows(loadCampaignMapRows(stage.mapId)),
    selectedCharacters: [...SEATS],
    seed,
    bossRaid: true,
  };
}

/** Seeded bots that turn, stop and bomb about as often as players do. */
function* play(config: GameConfig, steps: number): Generator<[GameEngineState, GameEngineState]> {
  let seed = config.seed ?? 1;
  const roll = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  let state = gameReducer(null, { type: 'INIT', config })!;
  // Straight into play: the countdown and the boss entrance change little.
  state = { ...state, roundStartTicksRemaining: 0, bossIntroMsRemaining: 0 };
  const held: (Direction | null)[] = SEATS.map(() => null);
  for (let step = 0; step < steps && state.phase !== 'game_over'; step += 1) {
    const actions: GameAction[] = [];
    if (state.phase === 'round_end') {
      actions.push({ type: 'DISMISS_DIALOG' });
    } else {
      for (let index = 0; index < SEATS.length; index += 1) {
        const playerId = `player${index + 1}`;
        const draw = roll();
        if (draw < 0.08) {
          held[index] = roll() < 0.2 ? null : DIRECTIONS[Math.floor(roll() * 4)];
        } else if (draw < 0.1) {
          actions.push({ type: 'DROP_BOMB', playerId });
        }
        const direction = held[index];
        if (direction) actions.push({ type: 'MOVE', playerId, direction });
      }
      actions.push({ type: 'TICK', deltaMs: TICK_MS });
    }
    const before = state;
    state = actions.reduce((current, action) => gameReducer(current, action)!, state);
    yield [before, state];
  }
}

/** What a socket does to a value: JSON out, JSON in. */
function wire<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** The snapshot patch before protocol 6: every changed top-level key, whole. */
function wholeKeys(before: GameEngineState, after: GameEngineState): Partial<GameEngineState> {
  const patch: Record<string, unknown> = {};
  Object.entries(after).forEach(([key, value]) => {
    if ((before as unknown as Record<string, unknown>)[key] !== value) patch[key] = value;
  });
  return patch as Partial<GameEngineState>;
}

function changedCells(before: GameEngineState, after: GameEngineState): number {
  let changed = 0;
  after.map.forEach((row, y) => row.forEach((cell, x) => {
    if (cell !== before.map[y][x]) changed += 1;
  }));
  return changed;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

describe('state diffs on the wire', () => {
  it.each([
    ['a versus match on the 35x35 Hidden Leaf arena', versusConfig(11)],
    ['a boss raid on the 50x50 Hidden Leaf map', raidConfig(12)],
  ])('rebuild every step of %s from the edits alone', (_, config) => {
    let client: GameEngineState | null = null;
    let diffChars = 0;
    let wholeChars = 0;
    let mapSteps = 0;
    let steps = 0;
    Array.from(play(config, 1200)).forEach(([before, after], index) => {
      client ??= wire(before);
      const diff = diffState(before, after);
      if (before.map !== after.map && changedCells(before, after) > 0) {
        mapSteps += 1;
        // A broken crate is a few cells, never the whole map again.
        expect(diff.patch.map).toBeUndefined();
        expect(diff.cells).toHaveLength(changedCells(before, after));
      }
      diffChars += JSON.stringify(diff).length;
      wholeChars += JSON.stringify(wholeKeys(before, after)).length;
      const next: GameEngineState | null = applyStateDiff(client, wire(diff));
      expect(next).not.toBeNull();
      client = next!;
      if (index % 40 === 0) expect(client).toEqual(wire(after));
      steps += 1;
    });
    expect(steps).toBeGreaterThan(200);
    expect(mapSteps).toBeGreaterThan(5);
    // Measured at these seeds: the edits are a sixth of the whole keys
    // (versus 0.17, 419 characters a step; raid 0.14, 627).
    expect(diffChars / wholeChars).toBeLessThan(0.25);
  });

  it('keeps a seat whole across a dropped snapshot: the next one is a whole state', () => {
    const delivery = { needsFullSnapshot: true };
    let client: GameEngineState | null = null;
    let drops = 0;
    let fulls = 0;
    Array.from(play(versusConfig(21), 300)).forEach(([before, after], index) => {
      // A reader that falls behind every 25th step: its socket holds more
      // than the server's 16 KB limit, so that step is not sent.
      const buffered = index % 25 === 7 ? 17_000 : 0;
      const message = snapshotForDelivery(delivery, before, after, index, buffered, 16 * 1024);
      if (!message) {
        drops += 1;
        return;
      }
      const received = wire(message);
      if (received.state) {
        fulls += 1;
        client = received.state;
      } else {
        expect(received.base).toBe(client!.tick);
        client = applyStateDiff(client!, received);
      }
      expect(client).toEqual(wire(after));
    });
    expect(drops).toBeGreaterThanOrEqual(10);
    // The first state, then one after each drop.
    expect(fulls).toBe(drops + 1);
  });

  it('builds the next state without touching the one the screen still draws', () => {
    const [[before, after]] = Array.from(play(versusConfig(31), 1));
    const held = deepFreeze(wire(before));
    const diff = wire(diffState(before, after));
    expect(diff.changes.length).toBeGreaterThan(0);

    const next = applyStateDiff(held, diff)!;

    expect(next).toEqual(wire(after));
    // Untouched parts are shared, so a renderer keyed on them does no work.
    expect(next.map).toBe(held.map);
    expect(next.config).toBe(held.config);
  });

  it('removes keys the new state no longer has, at the top and deeper', () => {
    const [[state]] = Array.from(play(versusConfig(41), 1));
    const before = wire({ ...state, bossIntroMsRemaining: 1200 });
    const after = {
      ...before,
      bossIntroMsRemaining: undefined,
      players: before.players.map((player, index) => (
        index === 1 ? { ...player, name: undefined as unknown as string } : player
      )),
    };
    const diff = wire(diffState(before, after));

    const next = applyStateDiff(before, diff)!;

    expect('bossIntroMsRemaining' in next).toBe(false);
    expect('name' in next.players[1]).toBe(false);
    expect(next.players[0]).toBe(before.players[0]);
  });

  describe('from a bad server', () => {
    const [[base]] = Array.from(play(versusConfig(51), 1));
    const state = deepFreeze(wire(base));
    const width = state.map[0].length;
    const bad: [string, Partial<StateDiff> & Record<string, unknown>][] = [
      ['a cell past the right edge', { cells: [[width, 1, 'Empty']] }],
      ['a cell above the map', { cells: [[1, -1, 'Empty']] }],
      ['a cell at a fractional row', { cells: [[1, 1.5, 'Empty']] }],
      ['a cell that is a number', { cells: [[1, 1, 7 as unknown as 'Empty']] }],
      ['a cell missing its value', { cells: [[1, 1] as unknown as [number, number, 'Empty']] }],
      ['a path through a key the state lacks', { changes: [[['nothing', 'x'], 1]] }],
      ['a player past the end', { changes: [[['players', 4, 'x'], 1]] }],
      ['a path into a number', { changes: [[['tick', 'x'], 1]] }],
      ['a string index into an array', { changes: [[['players', '0'], {}]] }],
      ['a removed array element', { changes: [[['players', 0]]] }],
      ['a prototype key', { changes: [[['players', 0, '__proto__'], { polluted: true }]] }],
      ['a prototype key at the top', { patch: JSON.parse('{"__proto__": {"polluted": true}}') }],
      ['an empty path', { changes: [[[], 1]] }],
      ['a change that is not a list', { changes: [{ path: ['tick'] }] as unknown as StateDiff['changes'] }],
      ['cells that are not a list', { cells: 'Empty' as unknown as StateDiff['cells'] }],
      ['more edits than any step makes', {
        changes: Array.from({ length: 5000 }, () => [['round'], 1]) as StateDiff['changes'],
      }],
    ];

    it.each(bad)('rejects %s and leaves the state as it was', (_, diff) => {
      const before = JSON.stringify(state);

      expect(applyStateDiff(state, diff)).toBeNull();

      expect(JSON.stringify(state)).toBe(before);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });
  });
});
