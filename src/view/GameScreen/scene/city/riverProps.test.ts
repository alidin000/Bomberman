import * as THREE from 'three';
import { ArenaMapId, getArenaMap } from '../../../../content/arenaMaps';
import { CITY_LOOKS } from '../../../../content/stageLooks';
import { sceneTileMask } from '../arenaScene';
import { MAP_OFFSET_X, MAP_OFFSET_Z, TILE_SIZE } from '../sceneSpace';
import { CITY_BUILDING_STYLES, buildCityBuildings } from './cityBuildings';
import {
  BOAT_TOP, BOLLARD_TOP, boatBerths, boatMatrix, bollardSpots, buildBoatGeometry, riverCells,
} from './riverProps';

// The river's bollards and boats on every city map, as each draws in play:
// its mask rows after cityMaskRows, with the river running out under the border.
const rowsOf = (id: ArenaMapId) => {
  const arena = getArenaMap(id)!;
  return sceneTileMask(arena, CITY_LOOKS[arena.lookId as 'rome'], false)!.rows;
};
const WALKABLE = new Set(['.', 'r', 'p', 'g', 'x', 't']);
// Today's wall height: what a boat stays far under.
const WALL_HEIGHT = 0.94;
const EPS = 1e-6;

const lattice = (point: THREE.Vector3) => ({
  u: point.x / TILE_SIZE - MAP_OFFSET_X + 0.5,
  v: point.z / TILE_SIZE - MAP_OFFSET_Z + 0.5,
});

/** A boat's vertices where it lies at `time` (null: at rest). */
function boatPoints(
  geometry: THREE.BufferGeometry,
  berth: Parameters<typeof boatMatrix>[0],
  time: number | null
): THREE.Vector3[] {
  const matrix = boatMatrix(berth, time, new THREE.Matrix4());
  const position = geometry.getAttribute('position');
  return Array.from({ length: position.count }, (_unused, index) => (
    new THREE.Vector3().fromBufferAttribute(position, index).applyMatrix4(matrix)
  ));
}

describe('the river\'s boats', () => {
  const rows = rowsOf('budapest');
  const style = CITY_BUILDING_STYLES.budapest;
  const berths = boatBerths(rows, style.boats!.count, 'budapest');
  const geometry = buildBoatGeometry(style);
  const river = riverCells(rows);
  // The rocking's extremes come round within a minute.
  const times = [null, ...Array.from({ length: 240 }, (_unused, index) => index * 0.25)];

  it('moors Budapest\'s boats on the Danube, one to a stretch between its bridges', () => {
    expect(berths).toHaveLength(style.boats!.count);
    expect(boatBerths(rows, style.boats!.count, 'budapest')).toEqual(berths);
    // A bridge's deck lies between the two boats.
    const [north, south] = [...berths].sort((p, q) => p.v - q.v);
    const deckRows = rows.flatMap((row, y) => (row.includes('d') ? [y] : []));
    expect(deckRows.some((y) => y > north.v && y < south.v)).toBe(true);
  });

  it('keeps every boat on river cells, with only water behind it, rocking or at rest', () => {
    berths.forEach((berth) => {
      times.forEach((time) => {
        const stray: string[] = [];
        boatPoints(geometry, berth, time).forEach((point) => {
          const { u, v } = lattice(point);
          const x = Math.floor(u);
          const y = Math.floor(v);
          // What a boat could hide from the camera, the row north of it, is water too.
          const clear = river.has(`${x},${y}`) && river.has(`${x},${y - 1}`);
          if (!clear && stray.length < 3) stray.push(`${u.toFixed(2)},${v.toFixed(2)}`);
          expect(point.y).toBeLessThanOrEqual(BOAT_TOP + 0.05);
        });
        expect(stray).toEqual([]);
      });
    });
    expect(BOAT_TOP + 0.05).toBeLessThan(WALL_HEIGHT / 2);
  });

  it('rocks only when motion is allowed, and lies square at rest', () => {
    const [berth] = berths;
    const rest = boatMatrix(berth, null, new THREE.Matrix4());
    const moved = times.slice(1).some((time) => (
      !boatMatrix(berth, time, new THREE.Matrix4()).equals(rest)
    ));
    expect(moved).toBe(true);
    const position = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    rest.decompose(position, turn, new THREE.Vector3());
    expect(position.y).toBe(0);
    const up = new THREE.Vector3(0, 1, 0);
    const heading = new THREE.Quaternion().setFromAxisAngle(up, berth.heading);
    expect(turn.angleTo(heading)).toBeCloseTo(0, 6);
  });

  it('costs one small model, drawn once per berth', () => {
    expect(geometry.getAttribute('position').count / 3).toBeLessThanOrEqual(120);
    const built = buildCityBuildings(rows, style, 'budapest');
    expect(built.boats?.berths).toEqual(berths);
  });

  it('keeps boats off a pond and off maps without water', () => {
    (['rome', 'barcelona', 'romeControl'] as const).forEach((id) => {
      const mapRows = rowsOf(id);
      expect({ id, berths: boatBerths(mapRows, 3, id) }).toEqual({ id, berths: [] });
    });
    // Barcelona's water is the pond in the Plaça de Gaudí: no river.
    const barcelona = rowsOf('barcelona');
    expect(barcelona.join('').split('w').length - 1).toBeGreaterThan(0);
    expect(riverCells(barcelona).size).toBe(0);
  });
});

describe('the quays\' bollards', () => {
  it('stand on the rim of river cells beside walkable ground, two cells apart, none by a bridge', () => {
    const rows = rowsOf('budapest');
    const river = riverCells(rows);
    const spots = bollardSpots(rows);
    expect(spots.length).toBeGreaterThan(10);
    spots.forEach(({ u, v }) => {
      const x = Math.floor(u);
      const y = Math.floor(v);
      expect(river.has(`${x},${y}`)).toBe(true);
      // On the rim along exactly the bank it faces.
      const banks = [
        { near: v - y, beyond: rows[y - 1][x] },
        { near: y + 1 - v, beyond: rows[y + 1][x] },
        { near: u - x, beyond: rows[y][x - 1] },
        { near: x + 1 - u, beyond: rows[y][x + 1] },
      ].filter(({ near }) => near < 0.08);
      expect(banks).toHaveLength(1);
      expect(WALKABLE.has(banks[0].beyond)).toBe(true);
    });
    // Along one bank, never two in neighbouring cells.
    spots.forEach((p) => spots.forEach((q) => {
      if (p !== q) expect(Math.hypot(p.u - q.u, p.v - q.v)).toBeGreaterThan(0.5);
    }));
    const lines = new Map<string, number[]>();
    spots.forEach(({ u, v }) => {
      const side = Math.abs(u - Math.round(u)) < 0.1;
      const key = side ? `u${u}` : `v${v}`;
      lines.set(key, [...(lines.get(key) ?? []), side ? v : u]);
    });
    lines.forEach((along) => {
      along.sort((p, q) => p - q).forEach((at, index) => {
        if (index > 0) expect(at - along[index - 1]).toBeGreaterThanOrEqual(2 - EPS);
      });
    });
  });

  it('stand only by a river: none round Barcelona\'s pond or on dry maps', () => {
    (['rome', 'barcelona', 'romeControl'] as const).forEach((id) => {
      expect({ id, spots: bollardSpots(rowsOf(id)) }).toEqual({ id, spots: [] });
    });
  });

  it('rise no higher than a low post', () => {
    const rows = rowsOf('budapest');
    const river = riverCells(rows);
    const built = buildCityBuildings(rows, CITY_BUILDING_STYLES.budapest, 'budapest');
    // The bollards are the only detail on the river's own cells.
    const position = built.detail.getAttribute('position');
    const point = new THREE.Vector3();
    let top = 0;
    for (let index = 0; index < position.count; index += 1) {
      point.fromBufferAttribute(position, index);
      const { u, v } = lattice(point);
      if (river.has(`${Math.floor(u)},${Math.floor(v)}`)) top = Math.max(top, point.y);
    }
    expect(top).toBeGreaterThan(0.1);
    expect(top).toBeLessThanOrEqual(BOLLARD_TOP + EPS);
  });
});
