import * as THREE from 'three';
import type { CityBuildingStyle } from './cityBuildings';
import {
  Cell, GeometryBuilder, V3, hashString, lathe, pick, seeded, wx, wz,
} from './cityGeometry';

/**
 * What stands along a city's river (docs/CITY_BUILDINGS_PLAN.md, phase 5):
 * iron bollards on the quays, and a few moored boats on the water. Both stand
 * only on water cells, which are grid walls, so neither ever stands where a
 * fighter, a bomb or a flame can be. A pond inside the board (Barcelona's, in
 * the Plaça de Gaudí) keeps its plain stone rim: nobody moors there.
 */

/** Floor a quay's bollards may face: open, walkable ground, never a bridge deck. */
const QUAY_FLOORS = new Set(['.', 'r', 'p', 'g', 'x', 't']);
/** A bollard's middle, in from the bank: on the quay's 0.08-wide rim (boardLandmarks.ts). */
const BOLLARD_IN = 0.045;
/** A short cast-iron post with a flared head, standing on the rim's top (0.05). */
const BOLLARD_RINGS = [
  { r: 0.028, y: 0.05 },
  { r: 0.022, y: 0.115 },
  { r: 0.034, y: 0.13 },
  { r: 0, y: 0.15 },
];
export const BOLLARD_TOP = BOLLARD_RINGS[BOLLARD_RINGS.length - 1].y;

/** Highest point of a boat at rest, well under today's wall (0.94). */
export const BOAT_TOP = 0.37;
/** A boat lies along one column of water, over two rows. */
const BOAT_HALF_LENGTH = 0.84;
const BOAT_HALF_BEAM = 0.27;

const SIDES: readonly [number, number][] = [[0, -1], [0, 1], [-1, 0], [1, 0]];

/**
 * The water cells of every river: each body of water that reaches the
 * board's border ring, where a river runs off the board. Water either side of
 * a bridge's deck is the same river. A pond inside the board is left out.
 */
export function riverCells(rows: readonly string[]): Set<string> {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const joins = (x: number, y: number) => rows[y]?.[x] === 'w' || rows[y]?.[x] === 'd';
  const seen = new Set<string>();
  const rivers = new Set<string>();
  rows.forEach((row, y0) => Array.from(row).forEach((cls, x0) => {
    if (cls !== 'w' || seen.has(`${x0},${y0}`)) return;
    const group: Cell[] = [];
    const stack: Cell[] = [{ x: x0, y: y0 }];
    seen.add(`${x0},${y0}`);
    while (stack.length) {
      const cell = stack.pop() as Cell;
      group.push(cell);
      SIDES.forEach(([dx, dy]) => {
        const key = `${cell.x + dx},${cell.y + dy}`;
        if (joins(cell.x + dx, cell.y + dy) && !seen.has(key)) {
          seen.add(key);
          stack.push({ x: cell.x + dx, y: cell.y + dy });
        }
      });
    }
    const water = group.filter(({ x, y }) => rows[y][x] === 'w');
    const runsOff = water.some(({ x, y }) => x <= 1 || y <= 1 || x >= width - 2 || y >= height - 2);
    if (runsOff) water.forEach(({ x, y }) => rivers.add(`${x},${y}`));
  }));
  return rivers;
}

/**
 * Where the quays' bollards stand, in lattice units: on the rim inside each
 * river cell beside walkable floor, on every other cell along the bank, so
 * they stand two cells (28 m) apart.
 */
export function bollardSpots(rows: readonly string[]): { u: number; v: number }[] {
  const spots: { u: number; v: number }[] = [];
  riverCells(rows).forEach((key) => {
    const [x, y] = key.split(',').map(Number);
    SIDES.forEach(([dx, dy]) => {
      if (!QUAY_FLOORS.has(rows[y + dy]?.[x + dx] ?? '')) return;
      // Along a north or south bank the cells run in x; along a side bank in y.
      if ((dy !== 0 ? x : y) % 2 !== 0) return;
      const u = dx === 0 ? x + 0.5 : x + (dx < 0 ? BOLLARD_IN : 1 - BOLLARD_IN);
      const v = dy === 0 ? y + 0.5 : y + (dy < 0 ? BOLLARD_IN : 1 - BOLLARD_IN);
      spots.push({ u, v });
    });
  });
  return spots;
}

export type BoatBerth = {
  /** The boat's middle, in lattice units (cell (x, y) is [x, x+1] x [y, y+1]). */
  u: number;
  v: number;
  /** 0: the bow points north (away from the camera); PI: toward it. */
  heading: number;
  /** Where the boat starts in its gentle bob, in radians. */
  phase: number;
};

/**
 * Up to `count` berths on the river, one per stretch of open water (between
 * bridges) before a stretch gets a second. A boat takes two cells of one
 * column, and every cell round it, and the row north of it, is river too:
 * it keeps off the quays and the bridges, and what it could hide from the
 * camera is only water. Deterministic for a map.
 */
export function boatBerths(rows: readonly string[], count: number, seedText: string): BoatBerth[] {
  if (count <= 0) return [];
  const river = riverCells(rows);
  const last = rows.length - 2;
  const spots: Cell[] = [];
  river.forEach((key) => {
    const [x, y] = key.split(',').map(Number);
    if (y < 1 || y + 1 > last) return;
    for (let dy = -1; dy <= 2; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (!river.has(`${x + dx},${y + dy}`)) return;
      }
    }
    spots.push({ x, y });
  });
  // Stretches: spots that touch, largest first.
  const left = new Set(spots.map(({ x, y }) => `${x},${y}`));
  const stretches: Cell[][] = [];
  spots.sort((p, q) => p.y - q.y || p.x - q.x).forEach((start) => {
    if (!left.has(`${start.x},${start.y}`)) return;
    left.delete(`${start.x},${start.y}`);
    const stretch: Cell[] = [];
    const stack = [start];
    while (stack.length) {
      const spot = stack.pop() as Cell;
      stretch.push(spot);
      SIDES.forEach(([dx, dy]) => {
        const key = `${spot.x + dx},${spot.y + dy}`;
        if (left.delete(key)) stack.push({ x: spot.x + dx, y: spot.y + dy });
      });
    }
    stretches.push(stretch);
  });
  stretches.sort((p, q) => q.length - p.length);
  const rnd = seeded(hashString(`${seedText}|boats`));
  const berths: BoatBerth[] = [];
  const taken: Cell[] = [];
  for (let index = 0; index < count && stretches.length; index += 1) {
    const stretch = stretches[index % stretches.length];
    // Never alongside or nose to tail with another boat.
    const free = stretch.filter((spot) => taken.every((other) => (
      Math.abs(other.x - spot.x) > 1 || Math.abs(other.y - spot.y) > 3
    )));
    if (free.length) {
      const spot = pick(rnd, free);
      taken.push(spot);
      berths.push({
        u: spot.x + 0.5,
        v: spot.y + 1,
        heading: rnd() < 0.5 ? 0 : Math.PI,
        phase: rnd() * Math.PI * 2,
      });
    }
  }
  return berths;
}

/** A box round the origin, without its bottom, in the boat's own space. */
function block(
  builder: GeometryBuilder,
  [x0, x1]: [number, number],
  [z0, z1]: [number, number],
  [y0, y1]: [number, number],
  side: string,
  top: string
) {
  builder.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], top, [0, 1, 0]);
  builder.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], side, [0, 0, 1]);
  builder.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], side, [0, 0, -1]);
  builder.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], side, [1, 0, 0]);
  builder.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], side, [-1, 0, 0]);
}

/** Off a wall: windows stand this far proud of it, so they never flicker. */
const GLASS_OFF = 0.003;

/** A band of dark glass along a side wall at `x`, from `z0` to `z1`. */
function sideGlass(
  builder: GeometryBuilder,
  x: number,
  [z0, z1]: [number, number],
  [y0, y1]: [number, number],
  hex: string
) {
  const side = Math.sign(x);
  const at = x + side * GLASS_OFF;
  builder.quad([at, y0, z0], [at, y0, z1], [at, y1, z1], [at, y1, z0], hex, [side, 0, 0]);
}

/** A band of dark glass across an end wall at `z`, `half` either side of the middle. */
function endGlass(
  builder: GeometryBuilder,
  z: number,
  half: number,
  [y0, y1]: [number, number],
  hex: string
) {
  const end = Math.sign(z);
  const at = z + end * GLASS_OFF;
  builder.quad([-half, y0, at], [half, y0, at], [half, y1, at], [-half, y1, at], hex, [0, 0, end]);
}

/**
 * One generic river boat, its middle at the origin on the waterline and its
 * bow toward -z: a two-tone hull, a long cabin with a band of windows under a
 * sun deck, and a small wheelhouse. No livery, name or flag.
 */
export function buildBoatGeometry(style: CityBuildingStyle): THREE.BufferGeometry {
  const boat = style.boats;
  const builder = new GeometryBuilder();
  if (!boat) return builder.build('city boat');
  const L = BOAT_HALF_LENGTH;
  const B = BOAT_HALF_BEAM;
  // The hull in plan, round the deck: a square stern and a pointed bow.
  const outline: [number, number][] = [
    [-B, L], [B, L], [B, -0.42], [0.16, -0.7], [0, -L], [-0.16, -0.7], [-B, -0.42],
  ];
  // Below the water's surface (-0.012), a dark hull, a light strake, the deck.
  const levels = [-0.03, 0.05, 0.1];
  const deck = levels[2];
  outline.forEach(([x0, z0], index) => {
    const [x1, z1] = outline[(index + 1) % outline.length];
    const out: V3 = [(x0 + x1) / 2, 0, (z0 + z1) / 2];
    [boat.hull, boat.cabin].forEach((hex, band) => {
      const [low, high] = [levels[band], levels[band + 1]];
      builder.quad([x0, low, z0], [x1, low, z1], [x1, high, z1], [x0, high, z0], hex, out);
    });
    builder.tri([0, deck, 0], [x0, deck, z0], [x1, deck, z1], boat.deck, [0, 1, 0]);
  });
  // The cabin under its sun deck, windows all round.
  const cabin = { x: 0.2, z0: -0.38, z1: 0.6 };
  const panes: [number, number] = [0.145, 0.225];
  block(builder, [-cabin.x, cabin.x], [cabin.z0, cabin.z1], [deck, 0.26], boat.cabin, boat.cabin);
  block(
    builder,
    [-cabin.x - 0.03, cabin.x + 0.03],
    [cabin.z0 - 0.04, cabin.z1 + 0.04],
    [0.26, 0.28],
    boat.deck,
    boat.deck
  );
  [-cabin.x, cabin.x].forEach((x) => {
    sideGlass(builder, x, [cabin.z0 + 0.06, cabin.z1 - 0.06], panes, style.window);
  });
  [cabin.z0, cabin.z1].forEach((z) => endGlass(builder, z, 0.15, panes, style.window));
  // The wheelhouse forward on the sun deck.
  const house = { x: 0.11, z0: -0.34, z1: -0.12 };
  const lookout: [number, number] = [0.3, 0.35];
  const wheelhouse: [number, number] = [0.28, BOAT_TOP];
  block(builder, [-house.x, house.x], [house.z0, house.z1], wheelhouse, boat.cabin, boat.deck);
  endGlass(builder, house.z0, 0.09, lookout, style.window);
  [-house.x, house.x].forEach((x) => {
    sideGlass(builder, x, [house.z0 + 0.03, house.z1 - 0.03], lookout, style.window);
  });
  return builder.build('city boat');
}

const BOB_POSITION = new THREE.Vector3();
const BOB_ROTATION = new THREE.Euler();
const BOB_QUATERNION = new THREE.Quaternion();
const BOB_SCALE = new THREE.Vector3(1, 1, 1);

/**
 * A boat's matrix at `time` seconds: rocking a little on the water, or at
 * rest when `time` is null (reduced motion). It moves about a hundredth of
 * a cell, so the boat never leaves its cells.
 */
export function boatMatrix(
  berth: BoatBerth,
  time: number | null,
  out: THREE.Matrix4
): THREE.Matrix4 {
  const t = time ?? 0;
  const still = time === null ? 0 : 1;
  const lift = still * 0.012 * Math.sin(t * 1.7 + berth.phase);
  const pitch = still * 0.015 * Math.sin(t * 0.9 + berth.phase * 0.6);
  const roll = still * 0.03 * Math.sin(t * 1.3 + berth.phase * 1.7);
  BOB_POSITION.set(wx(berth.u), lift, wz(berth.v));
  BOB_ROTATION.set(pitch, berth.heading, roll, 'YXZ');
  BOB_QUATERNION.setFromEuler(BOB_ROTATION);
  return out.compose(BOB_POSITION, BOB_QUATERNION, BOB_SCALE);
}

export type RiverBoats = { geometry: THREE.BufferGeometry; berths: readonly BoatBerth[] };

/**
 * A city's river props: the bollards into `detail` (they follow the scenery
 * setting and the cut-away with the rest of it), and its boats, if its style
 * moors any and the river has room.
 */
export function buildRiverProps(
  detail: GeometryBuilder,
  rows: readonly string[],
  style: CityBuildingStyle,
  seedText: string
): RiverBoats | undefined {
  bollardSpots(rows).forEach(({ u, v }) => {
    lathe(detail, u, v, BOLLARD_RINGS, style.railing, 0, 6);
  });
  const berths = boatBerths(rows, style.boats?.count ?? 0, seedText);
  return berths.length ? { geometry: buildBoatGeometry(style), berths } : undefined;
}
