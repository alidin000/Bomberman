import * as THREE from 'three';
import type { CityLandmarkKind } from '../../../../content/stageLooks';
import type { LandmarkPart, Tone } from '../landmarkGeometry';

/**
 * The city arenas' skyline places, built like the villages' famous places
 * (landmarkGeometry.ts bakes and merges them onto LANDMARK_MATERIAL). Each is
 * stylised massing only: terraces, blocks, columns, towers and roofs. No
 * sculpture, statues, signs, screens or lighting effects.
 *
 * Origin is the footprint centre at ground level, the front faces +z (the
 * camera), and nothing reaches past LANDMARK_EXTENTS.
 */

type Vec3 = [number, number, number];

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cylinder = (top: number, bottom: number, h: number, segments: number) => (
  new THREE.CylinderGeometry(top, bottom, h, segments)
);
const cone = (r: number, h: number, segments: number) => new THREE.ConeGeometry(r, h, segments);
const halfDome = (r: number, segments: number, rings: number) => (
  new THREE.SphereGeometry(r, segments, rings, 0, Math.PI * 2, 0, Math.PI / 2)
);

function at(
  geometry: THREE.BufferGeometry,
  tone: Tone,
  position: Vec3,
  rotate?: Vec3,
  color?: string
): LandmarkPart {
  return {
    geometry, tone, at: position, rotate, color,
  };
}

/** A part whose bottom sits at `y` (boxes, cones and cylinders are centred). */
function standing(
  geometry: THREE.BufferGeometry,
  tone: Tone,
  height: number,
  x: number,
  y: number,
  z: number,
  rotate?: Vec3,
  color?: string
): LandmarkPart {
  return at(geometry, tone, [x, y + height / 2, z], rotate, color);
}

/** A ridge roof along x whose eaves sit at `y`: a triangular prism. */
function ridgeRoof(width: number, depth: number, height: number, y: number): LandmarkPart {
  const roof = new THREE.CylinderGeometry(1, 1, width, 3, 1);
  roof.rotateZ(Math.PI / 2);
  roof.rotateX(-Math.PI / 2);
  roof.scale(1, height / 1.5, depth / 1.732);
  return at(roof, 'trim', [0, y + height / 3, 0]);
}

const RECESS = '#7a7266';

// --- Rome ------------------------------------------------------------------------

/**
 * Trajan's Market's hemicycle: curved round a centre this far in front of
 * the footprint centre, so its hollow faces the camera.
 */
const HEMICYCLE_CENTRE = 2.6;
/** The hemicycle runs this many radians either side of straight back. */
const HEMICYCLE_SPAN = 1.0;
/** Facets per curve; each tier has one opening per facet. */
const HEMICYCLE_BAYS = 9;
/** Shop doors and windows in the brick: dark, and no glow. */
const OPENING = '#4a3a32';

/**
 * A curved wall: the ring sector between radii `inner` and `outer` round the
 * hemicycle's centre, standing from `y0` to `y1`, in flat facets.
 */
function curvedWall(inner: number, outer: number, y0: number, y1: number): THREE.BufferGeometry {
  // Drawn in the shape's plane with its y as -z, then stood up.
  const arc = (radius: number) => Array.from({ length: HEMICYCLE_BAYS + 1 }, (_unused, index) => {
    const angle = -HEMICYCLE_SPAN + (2 * HEMICYCLE_SPAN * index) / HEMICYCLE_BAYS;
    return new THREE.Vector2(
      radius * Math.sin(angle),
      radius * Math.cos(angle) - HEMICYCLE_CENTRE
    );
  });
  const shape = new THREE.Shape().setFromPoints([...arc(outer), ...arc(inner).reverse()]);
  const wall = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false });
  wall.rotateX(-Math.PI / 2);
  wall.translate(0, y0, 0);
  return wall;
}

/** A part on the hemicycle's hollow face, in the middle of facet `bay`, facing out of it. */
function onFacet(
  geometry: THREE.BufferGeometry,
  tone: Tone,
  height: number,
  radius: number,
  bay: number,
  y: number,
  color?: string
): LandmarkPart {
  const angle = -HEMICYCLE_SPAN + ((bay + 0.5) * 2 * HEMICYCLE_SPAN) / HEMICYCLE_BAYS;
  // The facet's middle lies a little inside the curve through its corners.
  const facet = radius * Math.cos(HEMICYCLE_SPAN / HEMICYCLE_BAYS);
  return standing(
    geometry,
    tone,
    height,
    facet * Math.sin(angle),
    y,
    HEMICYCLE_CENTRE - facet * Math.cos(angle),
    [0, -angle, 0],
    color
  );
}

/**
 * Trajan's Market (Mercati di Traiano), about 800 m north-west of the
 * Colosseum: an ancient market, not a memorial, in brick with travertine
 * doorframes, and no sculpture. Three brick tiers step back up the hemicycle
 * (shop doors, windows under alternating gables, small upper windows), the
 * Great Hall stands behind on the left, and the medieval Torre delle Milizie
 * rises behind on the right.
 */
function trajansMarketParts(): LandmarkPart[] {
  const tiers = [
    { inner: 2.55, y0: 0, y1: 0.72 },
    { inner: 2.88, y0: 0.72, y1: 1.38 },
    { inner: 3.16, y0: 1.38, y1: 1.92 },
  ];
  const outer = 3.45;
  const parts: LandmarkPart[] = [];
  tiers.forEach(({ inner, y0, y1 }) => {
    parts.push(
      at(curvedWall(inner, outer, y0, y1), 'body', [0, 0, 0]),
      // The cornice: a travertine lip along the tier's top.
      at(curvedWall(inner - 0.05, inner + 0.12, y1 - 0.05, y1 + 0.02), 'trim', [0, 0, 0])
    );
  });
  // Each opening stands a little proud of its facet, so it reads at a distance.
  const [shops, windows, upper] = tiers.map(({ inner }) => inner - 0.015);
  for (let bay = 0; bay < HEMICYCLE_BAYS; bay += 1) {
    parts.push(
      onFacet(box(0.28, 0.48, 0.03), 'trim', 0.48, shops + 0.01, bay, 0.03),
      onFacet(box(0.2, 0.4, 0.05), 'body', 0.4, shops, bay, 0.06, OPENING),
      onFacet(box(0.17, 0.3, 0.05), 'body', 0.3, windows, bay, 0.82, OPENING),
      onFacet(box(0.27, 0.05, 0.06), 'trim', 0.05, windows, bay, 1.15),
      onFacet(box(0.12, 0.13, 0.05), 'body', 0.13, upper, bay, 1.55, OPENING)
    );
    if (bay % 2 === 0) {
      parts.push(onFacet(cone(0.15, 0.09, 4).scale(1, 1, 0.25), 'trim', 0.09, windows, bay, 1.2));
    }
  }
  // The Great Hall behind the tiers, its windows showing above them.
  parts.push(
    standing(box(1.9, 2.3, 0.42), 'body', 2.3, -1.45, 0, -1.04),
    standing(box(2.0, 0.07, 0.5), 'trim', 0.07, -1.45, 2.3, -1.04)
  );
  [-2.15, -1.8, -1.45, -1.1, -0.75].forEach((x) => {
    parts.push(standing(box(0.16, 0.16, 0.04), 'body', 0.16, x, 2.02, -0.82, undefined, OPENING));
  });
  // The Torre delle Milizie: a tall brick shaft, a narrower upper stage and
  // a battlemented top, low enough that the battlements stay on screen at
  // round start (cityLandmarks.test.ts).
  const tower = { x: 1.25, z: -0.84 };
  parts.push(
    standing(box(0.84, 2.25, 0.84), 'body', 2.25, tower.x, 0, tower.z),
    standing(box(0.9, 0.07, 0.9), 'trim', 0.07, tower.x, 2.25, tower.z),
    standing(box(0.64, 0.6, 0.64), 'body', 0.6, tower.x, 2.32, tower.z),
    standing(box(0.7, 0.06, 0.7), 'trim', 0.06, tower.x, 2.92, tower.z)
  );
  [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([dx, dz]) => {
    parts.push(standing(box(0.14, 0.12, 0.14), 'body', 0.12, tower.x + dx * 0.27, 2.98, tower.z + dz * 0.27));
  });
  // Slit windows on the camera's face of each stage.
  [[-0.17, 1.96, 0.84], [0.17, 1.96, 0.84], [-0.13, 2.52, 0.64], [0.13, 2.52, 0.64]]
    .forEach(([dx, y, size]) => {
      const z = tower.z + size / 2;
      parts.push(standing(box(0.1, 0.22, 0.04), 'body', 0.22, tower.x + dx, y, z, undefined, OPENING));
    });
  return parts;
}

// --- Barcelona ---------------------------------------------------------------------

/**
 * The Sagrada Família as massing: the nave, four bell towers along the
 * front, four towers round a taller central one, and the apse. The facades'
 * sculpture is left out; the finials are plain points in the accent.
 */
function sagradaFamiliaParts(): LandmarkPart[] {
  const parts: LandmarkPart[] = [
    standing(box(2.4, 1.5, 1.7), 'body', 1.5, 0, 0, -0.1),
    standing(box(1.9, 0.6, 0.3), 'body', 0.6, 0, 1.5, 0.55),
    standing(cylinder(0.55, 0.6, 1.2, 10), 'body', 1.2, 0, 0, -0.75),
    // The central tower, the tallest, and the one behind it.
    standing(cylinder(0.3, 0.42, 3.6, 10), 'body', 3.6, 0, 1.5, -0.35),
    standing(cone(0.34, 1.6, 10), 'trim', 1.6, 0, 5.1, -0.35),
    standing(cylinder(0.2, 0.28, 2.9, 8), 'body', 2.9, 0, 1.2, -0.85),
    standing(cone(0.24, 1.0, 8), 'trim', 1.0, 0, 4.1, -0.85),
  ];
  // Four bell towers along the front: the outer pair a little lower.
  [-0.9, -0.3, 0.3, 0.9].forEach((x) => {
    const height = Math.abs(x) > 0.5 ? 3.6 : 4.2;
    parts.push(
      standing(cylinder(0.17, 0.22, height, 8), 'body', height, x, 0, 0.55),
      standing(cone(0.2, 1.0, 8), 'trim', 1.0, x, height, 0.55),
      at(new THREE.OctahedronGeometry(0.09, 0), 'accent', [x, height + 1.05, 0.55])
    );
  });
  // Four towers round the central one.
  [[-0.65, -0.05], [0.65, -0.05], [-0.65, -0.7], [0.65, -0.7]].forEach(([x, z]) => {
    parts.push(
      standing(cylinder(0.16, 0.22, 2.6, 8), 'body', 2.6, x, 1.5, z),
      standing(cone(0.18, 0.9, 8), 'trim', 0.9, x, 4.1, z)
    );
  });
  return parts;
}

// --- Budapest ----------------------------------------------------------------------

/**
 * The Parliament on the Pest bank: a long riverside block under a red ridge
 * roof, the domed centre and its spire, two slender towers, pavilions with
 * hip roofs at each end, and pinnacles along the front.
 */
function parliamentParts(): LandmarkPart[] {
  const parts: LandmarkPart[] = [
    standing(box(8.2, 1.3, 1.5), 'body', 1.3, 0, 0, 0),
    ridgeRoof(8.0, 1.4, 0.5, 1.3),
    standing(box(7.6, 0.4, 0.03), 'trim', 0.4, 0, 0.5, 0.76, undefined, RECESS),
    standing(cylinder(0.75, 0.8, 0.7, 12), 'body', 0.7, 0, 1.3, 0),
    at(halfDome(0.75, 12, 4).scale(1, 1.35, 1), 'trim', [0, 2.0, 0]),
    standing(cone(0.16, 1.1, 8), 'trim', 1.1, 0, 2.95, 0),
  ];
  [-1, 1].forEach((side) => {
    parts.push(
      standing(cylinder(0.13, 0.16, 1.5, 6), 'body', 1.5, side * 1.6, 1.3, 0.35),
      standing(cone(0.17, 0.95, 6), 'trim', 0.95, side * 1.6, 2.8, 0.35),
      standing(box(1.3, 1.75, 1.7), 'body', 1.75, side * 3.45, 0, 0),
      standing(cone(1.05, 0.6, 4), 'trim', 0.6, side * 3.45, 1.75, 0, [0, Math.PI / 4, 0])
    );
  });
  [-2.8, -2.3, -1.0, -0.6, 0.6, 1.0, 2.3, 2.8].forEach((x) => {
    parts.push(standing(cone(0.06, 0.45, 4), 'trim', 0.45, x, 1.3, 0.7));
  });
  return parts;
}

export const CITY_LANDMARK_PARTS: Record<CityLandmarkKind, () => LandmarkPart[]> = {
  trajansMarket: trajansMarketParts,
  sagradaFamilia: sagradaFamiliaParts,
  parliament: parliamentParts,
};
