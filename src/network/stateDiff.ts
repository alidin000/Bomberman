import { GameEngineState } from '../engine/types';
import { gameItem } from '../model/gameItem';

// What changed in the match since the snapshot a seat already holds, sent
// as small edits instead of whole values. Each step the engine copies the
// map's rows and rebuilds the players, but only a crate or two and a few
// fields really change: resending the whole 50x50 map for one broken crate
// was most of a raid room's traffic and compression work.
//
// A snapshot then carries three parts, applied in this order:
// - `patch`: top-level keys sent whole (numbers, strings, and values whose
//   edits would not be smaller);
// - `changes`: edits deeper in the state, one path each;
// - `cells`: map cells, as [x, y, new cell].
// The server builds them (`diffState`), the browser applies them to its own
// copy of the last state (`applyStateDiff`) and rejects any that do not fit.

/** A map cell that changed: its column, its row, and what it holds now. */
export type MapCellChange = [x: number, y: number, cell: gameItem];

/**
 * One edit below the top level: the value now at `path`, or, with no value,
 * that the key is gone. Object keys are strings, array indexes numbers.
 */
export type StateChange = [path: (string | number)[], value?: unknown];

export type StateDiff = {
  patch: Partial<GameEngineState>;
  changes: StateChange[];
  cells: MapCellChange[];
};

/** Past this many edits in one top-level value, the whole value is sent. */
const MAX_CHANGES_PER_KEY = 64;
/** Past this many changed cells, the whole map is sent. */
const MAX_CELL_CHANGES = 256;
/** A path no deeper than this; the state is far shallower. */
const MAX_PATH_DEPTH = 12;
/** A snapshot with more edits than this is not one the server would build. */
const MAX_DIFF_ENTRIES = 4096;
// Keys that would reach an object's prototype when assigned.
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

type Container = Record<string, unknown> | unknown[];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function has(object: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/**
 * Adds the edits that turn `before` into `after` to `out`. False when there
 * are more than the budget allows, so the caller sends the value whole.
 * Unchanged parts share references (the reducer keeps them), so the walk
 * only goes down what changed.
 */
function diffValue(
  out: StateChange[],
  path: (string | number)[],
  before: unknown,
  after: unknown
): boolean {
  if (before === after) return true;
  if (Array.isArray(before) && Array.isArray(after) && before.length === after.length) {
    for (let index = 0; index < after.length; index += 1) {
      if (before[index] !== after[index]
        && !diffValue(out, [...path, index], before[index], after[index])) return false;
    }
    return true;
  }
  if (isObject(before) && isObject(after)) {
    const keys = Object.keys(after);
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index];
      const next = after[key];
      if (before[key] !== next) {
        // JSON leaves out an undefined value, so it reads as a removed key.
        if (next === undefined) {
          if (before[key] !== undefined) out.push([[...path, key]]);
        } else if (!diffValue(out, [...path, key], before[key], next)) {
          return false;
        }
      }
    }
    Object.keys(before).forEach((key) => {
      if (!has(after, key) && before[key] !== undefined) out.push([[...path, key]]);
    });
    return out.length <= MAX_CHANGES_PER_KEY;
  }
  // A new leaf, or a value whose shape changed: sent whole at this path.
  out.push([path, after === undefined ? null : after]);
  return out.length <= MAX_CHANGES_PER_KEY;
}

function diffMap(
  before: GameEngineState['map'],
  after: GameEngineState['map']
): MapCellChange[] | null {
  if (before.length !== after.length) return null;
  const cells: MapCellChange[] = [];
  for (let y = 0; y < after.length; y += 1) {
    const from = before[y];
    const to = after[y];
    if (from !== to) {
      if (!from || !to || from.length !== to.length) return null;
      for (let x = 0; x < to.length; x += 1) {
        if (from[x] !== to[x]) {
          cells.push([x, y, to[x]]);
          if (cells.length > MAX_CELL_CHANGES) return null;
        }
      }
    }
  }
  return cells;
}

/** The smallest edits that turn the state a seat holds into the new one. */
export function diffState(before: GameEngineState, after: GameEngineState): StateDiff {
  const patch: Record<string, unknown> = {};
  const changes: StateChange[] = [];
  let cells: MapCellChange[] = [];
  const previous = before as unknown as Record<string, unknown>;
  const next = after as unknown as Record<string, unknown>;
  Object.keys(next).forEach((key) => {
    const from = previous[key];
    const to = next[key];
    if (from === to) return;
    if (to === undefined) {
      if (from !== undefined) changes.push([[key]]);
      return;
    }
    if (key === 'map') {
      const mapCells = diffMap(before.map, after.map);
      if (mapCells) cells = mapCells;
      else patch.map = to;
      return;
    }
    const edits: StateChange[] = [];
    // An edit list only pays when it is shorter than the value it replaces.
    if (
      typeof to === 'object' && to !== null
      && diffValue(edits, [key], from, to)
      && JSON.stringify(edits).length < JSON.stringify(to).length
    ) {
      edits.forEach((edit) => changes.push(edit));
    } else {
      patch[key] = to;
    }
  });
  Object.keys(previous).forEach((key) => {
    if (!has(next, key) && previous[key] !== undefined) changes.push([[key]]);
  });
  return { patch: patch as Partial<GameEngineState>, changes, cells };
}

/** What a path step reaches: an index in range of an array, an own key of an object. */
function childAt(parent: Container, key: string | number): unknown {
  if (Array.isArray(parent)) {
    return typeof key === 'number' && key < parent.length ? parent[key] : undefined;
  }
  return typeof key === 'string' && has(parent, key) ? parent[key] : undefined;
}

function isPathKey(key: unknown): key is string | number {
  if (typeof key === 'number') return Number.isSafeInteger(key) && key >= 0;
  return typeof key === 'string' && !UNSAFE_KEYS.has(key);
}

/**
 * The state after `diff`, built from `state` without changing it (the
 * screen and the prediction still hold it). Null when an edit does not fit
 * the state it should apply to: a path that leaves it, an index or a cell
 * out of range, an unsafe key. The caller then keeps its state and asks for
 * a whole one.
 */
export function applyStateDiff(
  state: GameEngineState,
  diff: { patch?: unknown; changes?: unknown; cells?: unknown }
): GameEngineState | null {
  const { patch, changes = [], cells = [] } = diff;
  if (patch !== undefined && !isObject(patch)) return null;
  if (!Array.isArray(changes) || !Array.isArray(cells)) return null;
  if (changes.length + cells.length > MAX_DIFF_ENTRIES) return null;
  if (patch && Object.keys(patch).some((key) => UNSAFE_KEYS.has(key))) return null;
  // Only the ack moved: the same state, so nothing redraws.
  if ((!patch || Object.keys(patch).length === 0) && changes.length === 0 && cells.length === 0) {
    return state;
  }

  // Containers copied for this diff, which later edits may change in place.
  const fresh = new Set<unknown>();
  const copy = <T extends Container>(container: T): T => {
    if (fresh.has(container)) return container;
    const copied = (Array.isArray(container) ? [...container] : { ...container }) as T;
    fresh.add(copied);
    return copied;
  };
  const root = copy({ ...(state as unknown as Record<string, unknown>), ...(patch ?? {}) });

  for (let index = 0; index < changes.length; index += 1) {
    const change: unknown = changes[index];
    if (!Array.isArray(change) || change.length < 1 || change.length > 2) return null;
    const [path, value] = change;
    if (!Array.isArray(path) || path.length < 1 || path.length > MAX_PATH_DEPTH) return null;
    if (!path.every(isPathKey)) return null;
    let parent: Container = root;
    for (let depth = 0; depth < path.length - 1; depth += 1) {
      const key = path[depth];
      const child = childAt(parent, key);
      if (!Array.isArray(child) && !isObject(child)) return null;
      const copied: Container = copy(child);
      (parent as Record<string | number, unknown>)[key] = copied;
      parent = copied;
    }
    const last = path[path.length - 1];
    const removes = change.length === 1;
    if (Array.isArray(parent)) {
      // Edits never resize an array; a resized one is sent whole.
      if (typeof last !== 'number' || last >= parent.length || removes) return null;
      parent[last] = value;
    } else {
      if (typeof last !== 'string') return null;
      if (removes) delete parent[last];
      else parent[last] = value;
    }
  }

  if (cells.length > 0) {
    if (!Array.isArray(root.map)) return null;
    const map = copy(root.map as unknown[][]);
    root.map = map;
    for (let index = 0; index < cells.length; index += 1) {
      const cell: unknown = cells[index];
      if (!Array.isArray(cell) || cell.length !== 3) return null;
      const [x, y, item] = cell;
      if (!Number.isSafeInteger(y) || y < 0 || y >= map.length) return null;
      const row = map[y];
      if (!Array.isArray(row) || !Number.isSafeInteger(x) || x < 0 || x >= row.length) return null;
      if (typeof item !== 'string' && !isObject(item)) return null;
      const copiedRow = copy(row);
      map[y] = copiedRow;
      copiedRow[x] = item;
    }
  }
  return root as unknown as GameEngineState;
}
