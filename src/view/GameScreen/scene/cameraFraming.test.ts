import * as THREE from 'three';
import {
  CAMERA_BACK,
  CAMERA_FOV_DEG,
  CAMERA_HEIGHT,
  FRAME_MARGIN,
  HudExtras,
  MAX_FRAMING,
  MIN_FRAMING,
  ScreenInsets,
  cardsInTopRow,
  framingScaleFor,
  groupShift,
  hudInsets,
  hudLayout,
  hudZoom,
  marginInView,
  maxFramingFor,
} from './cameraFraming';
import {
  HudDevice, NO_HUD_DEVICE, NO_SAFE_AREA, ONLINE_CORNER_PX, TouchSize, touchLayout,
} from '../../../input/touchLayout';

// Place a real three.js camera the way CameraRig does and project world
// points, so the framing maths is checked against the renderer's projection.
function cameraFor(scale: number, aimX: number, aimZ: number, aspect: number) {
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, aspect, 0.1, 1000);
  camera.position.set(aimX, CAMERA_HEIGHT * scale, aimZ + CAMERA_BACK * scale);
  camera.lookAt(aimX, 0, aimZ);
  camera.updateMatrixWorld();
  return camera;
}

function toScreen(camera: THREE.Camera, x: number, h: number, z: number) {
  const ndc = new THREE.Vector3(x, h, z).project(camera);
  return { x: (ndc.x + 1) / 2, y: (1 - ndc.y) / 2 };
}

// Players' cells in world units (1 cell = 1 unit); returns where the camera
// aims and how far it zooms, exactly as CameraRig derives them.
function frame(
  players: { x: number; y: number }[],
  view: [number, number],
  hudScale = 100,
  device: HudDevice = NO_HUD_DEVICE,
  extras: HudExtras = {}
) {
  const aspect = view[0] / view[1];
  const xs = players.map((p) => p.x);
  const ys = players.map((p) => p.y);
  const halfWidth = players.length > 1 ? (Math.max(...xs) - Math.min(...xs)) / 2 : 0;
  const halfDepth = players.length > 1 ? (Math.max(...ys) - Math.min(...ys)) / 2 : 0;
  const insets = hudInsets(hudScale, view[0], view[1], device, extras);
  const maxFraming = maxFramingFor(aspect, insets);
  const scale = framingScaleFor(halfWidth, halfDepth, aspect, insets, maxFraming);
  const shift = groupShift(scale, halfWidth, halfDepth, insets);
  const aimX = (Math.max(...xs) + Math.min(...xs)) / 2;
  const aimZ = (Math.max(...ys) + Math.min(...ys)) / 2 + shift;
  return {
    scale,
    insets,
    camera: cameraFor(scale, aimX, aimZ, aspect),
    aim: { x: aimX, z: aimZ, scale },
    aspect,
    xs,
    ys,
  };
}

const LAPTOP_VIEW: [number, number] = [1366, 768];
const LAPTOP = 1366 / 768;
const LAPTOP_INSETS = hudInsets(100, 1366, 768);

describe('shared-screen camera framing', () => {
  const views: [string, [number, number]][] = [
    ['1366x768', [1366, 768]],
    ['1920x1080', [1920, 1080]],
    ['1280x800', [1280, 800]],
    ['2560x1080 ultrawide', [2560, 1080]],
  ];
  it.each(views)('keeps the widest spread (12x8 cells) and margins clear of the HUD at %s', (_, view) => {
    const players = [{ x: 1, y: 1 }, { x: 13, y: 9 }, { x: 1, y: 9 }];
    const {
      camera, insets, xs, ys,
    } = frame(players, view);
    const left = Math.min(...xs) - FRAME_MARGIN.side;
    const right = Math.max(...xs) + FRAME_MARGIN.side;
    const top = Math.min(...ys) - FRAME_MARGIN.top;
    const bottom = Math.max(...ys) + FRAME_MARGIN.bottom;
    [
      toScreen(camera, left, FRAME_MARGIN.head, top),
      toScreen(camera, right, FRAME_MARGIN.head, top),
      toScreen(camera, left, 0, bottom),
      toScreen(camera, right, 0, bottom),
    ].forEach((point) => {
      expect(point.y).toBeGreaterThanOrEqual(insets.top - 0.002);
      expect(point.y).toBeLessThanOrEqual(1 - insets.bottom + 0.002);
      expect(point.x).toBeGreaterThanOrEqual(insets.side - 0.002);
      expect(point.x).toBeLessThanOrEqual(1 - insets.side + 0.002);
    });
  });

  it('stays within 1% of the closest zoom when the compact HUD leaves room for the players', () => {
    // The cards' win-pip line costs two players at spawn 0.5% of zoom.
    const { scale } = frame([{ x: 1, y: 1 }, { x: 13, y: 8 }], LAPTOP_VIEW);
    expect(scale).toBeLessThan(MIN_FRAMING * 1.01);
    expect(framingScaleFor(6, 4, LAPTOP, LAPTOP_INSETS)).toBeLessThan(MIN_FRAMING * 1.01);
  });

  it('zooms in as far as the HUD-safe area allows, not further', () => {
    // At 125% HUD three cards no longer fit beside the strip, and their
    // second row binds the widest spread (12 x 8 cells).
    const insets = hudInsets(125, 1366, 768, NO_HUD_DEVICE, { seats: 3 });
    const scale = framingScaleFor(6, 4, LAPTOP, insets);
    expect(scale).toBeGreaterThan(MIN_FRAMING);
    // A slightly closer camera no longer fits the same players.
    const nearer = scale * 0.95;
    const closer = cameraFor(nearer, 7, 5 + groupShift(nearer, 6, 4, insets), LAPTOP);
    const left = 1 - FRAME_MARGIN.side;
    const topEdge = toScreen(closer, left, FRAME_MARGIN.head, 1 - FRAME_MARGIN.top);
    const bottomEdge = toScreen(closer, left, 0, 9 + FRAME_MARGIN.bottom);
    expect(topEdge.y < insets.top - 0.002 || bottomEdge.y > 1 - insets.bottom + 0.002).toBe(true);
  });

  it('draws two players at their spawns at least 1.4x larger than the old fixed framing', () => {
    // Old rule: max(1, (spread + 3) / 9, (spread + 3) / 6) for 12 x 7 cells.
    const oldScale = Math.max(1, (12 + 3) / 9, (7 + 3) / 6);
    const { scale } = frame([{ x: 1, y: 1 }, { x: 13, y: 8 }], LAPTOP_VIEW);
    expect(oldScale / scale).toBeGreaterThan(1.4);
  });

  it('keeps the desktop framing pinned to the measured HUD', () => {
    // [width, height, HUD %, halfWidth, halfDepth, scale, shift] for the HUD
    // with win pips and the viewport zoom. Against main 54df3d4 the cards
    // grew from 69 to 80 px and scale with the screen, so 1366x768 frames
    // the 18x12 spread 2.5% further out (1.2917) and 1920x1080 6.4% (1.2189).
    // With Pause alone in the corner and two seats' cards beside the strip,
    // the top band drops from 176 to 106 px at 1366x768, which frames the
    // spread 15% closer there (it was 1.3242) and 13% at 1920x1080 (1.2969).
    const pinned: [number, number, number, number, number, number, number][] = [
      [1366, 768, 100, 9, 6, 1.1273, 0.2004],
      [1366, 768, 125, 6, 4, 1, 0],
      [1366, 768, 125, 9, 6, 1.1751, -0.1091],
      [1920, 1080, 100, 9, 6, 1.1278, 0.1969],
      [2560, 1080, 100, 9, 6, 1.1069, 0.3324],
      [1280, 800, 80, 9, 6, 1.231, 0],
      [1366, 768, 100, 30, 30, 1.8, -17.7025],
    ];
    pinned.forEach(([width, height, hud, halfWidth, halfDepth, scale, shift]) => {
      const insets = hudInsets(hud, width, height);
      const maxFraming = maxFramingFor(width / height, insets);
      expect(maxFraming).toBe(MAX_FRAMING);
      const framing = framingScaleFor(halfWidth, halfDepth, width / height, insets, maxFraming);
      expect(framing).toBeCloseTo(scale, 3);
      expect(groupShift(framing, halfWidth, halfDepth, insets)).toBeCloseTo(shift, 3);
    });
  });

  it('leaves a lone player centred at the closest zoom', () => {
    const { scale } = frame([{ x: 5, y: 5 }], LAPTOP_VIEW);
    expect(scale).toBe(MIN_FRAMING);
    expect(groupShift(MIN_FRAMING, 0, 0, LAPTOP_INSETS)).toBe(0);
  });

  it('gives a larger HUD more room and caps the zoom-out', () => {
    const normal = framingScaleFor(9, 6, LAPTOP, LAPTOP_INSETS);
    expect(framingScaleFor(9, 6, LAPTOP, hudInsets(125, 1366, 768))).toBeGreaterThan(normal);
    expect(framingScaleFor(30, 30, LAPTOP, LAPTOP_INSETS)).toBe(MAX_FRAMING);
  });
});

// HUD rectangles measured in Chromium at 100% HUD with three players, best
// of 5 and two CPU slots (left, top, right, bottom in CSS px): the match
// strip, Pause, the union of the P1-P3 cards (beside the strip in the top
// row where they fit: cardsInTopRow), and on phones the one-line bottom
// strip (campaign objective or the sudden-death banner).
type Rect = [number, number, number, number];
type Cell = { x: number; y: number };
const MEASURED_HUD: Record<string, Rect[]> = {
  '390x844': [[12, 12, 74, 74], [338, 8, 382, 52], [12, 84, 378, 202], [12, 789, 378, 832]],
  '360x780': [[12, 12, 74, 74], [308, 8, 352, 52], [12, 84, 348, 202], [12, 725, 348, 768]],
  '844x390': [[272, 12, 572, 74], [792, 8, 836, 52], [12, 298, 832, 378]],
  '768x1024': [[234, 12, 534, 74], [716, 8, 760, 52], [12, 84, 756, 164]],
  '1366x768': [[533, 12, 833, 74], [1314, 8, 1358, 52], [12, 12, 1306, 92]],
  '1920x1080': [[749, 17, 1171, 102], [1868, 8, 1912, 52], [17, 17, 1860, 127]],
};

const SPREADS: [string, Cell[]][] = [
  ['two players at spawn', [{ x: 1, y: 1 }, { x: 13, y: 8 }]],
  ['three players at spawn', [{ x: 1, y: 1 }, { x: 13, y: 8 }, { x: 1, y: 8 }]],
  ['three players 12x8 apart', [{ x: 1, y: 1 }, { x: 13, y: 9 }, { x: 1, y: 9 }]],
  ['two players escaping 18x12 apart', [{ x: 1, y: 1 }, { x: 19, y: 13 }]],
  ['three players escaping 18x12 apart', [{ x: 1, y: 1 }, { x: 19, y: 13 }, { x: 1, y: 13 }]],
];

// A character's on-screen box in CSS px: its cell's width, from its "P1" tag
// (1.75 up) down to the front edge of its cell.
function spriteBox(camera: THREE.Camera, view: [number, number], cell: Cell): Rect {
  const points = [
    toScreen(camera, cell.x - 0.5, FRAME_MARGIN.head, cell.y),
    toScreen(camera, cell.x + 0.5, FRAME_MARGIN.head, cell.y),
    toScreen(camera, cell.x - 0.5, 0, cell.y + 0.5),
    toScreen(camera, cell.x + 0.5, 0, cell.y + 0.5),
  ];
  return [
    Math.min(...points.map((p) => p.x)) * view[0],
    Math.min(...points.map((p) => p.y)) * view[1],
    Math.max(...points.map((p) => p.x)) * view[0],
    Math.max(...points.map((p) => p.y)) * view[1],
  ];
}

function pxPerCell(camera: THREE.Camera, view: [number, number], cell: Cell): number {
  const left = toScreen(camera, cell.x - 0.5, 0, cell.y).x;
  return (toScreen(camera, cell.x + 0.5, 0, cell.y).x - left) * view[0];
}

const overlaps = (a: Rect, b: Rect) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

describe('HUD zoom', () => {
  it('grows the HUD with the screen from the 1366x768 reference, capped at 1.5x', () => {
    expect(hudZoom(100, 1366, 768)).toBe(1);
    expect(hudZoom(100, 1920, 1080)).toBeCloseTo(1920 / 1366, 4);
    expect(hudZoom(100, 3840, 2160)).toBe(1.5);
    // The tighter side decides, and small screens never shrink below 100%.
    expect(hudZoom(100, 2560, 1080)).toBeCloseTo(1080 / 768, 4);
    expect(hudZoom(100, 390, 844)).toBe(1);
    // The HUD Size setting multiplies it.
    expect(hudZoom(125, 1920, 1080)).toBeCloseTo(1.25 * (1920 / 1366), 4);
  });
});

describe('camera framing on compact layouts', () => {
  const cases = Object.keys(MEASURED_HUD).flatMap((name) => SPREADS.map(
    ([label, players]) => [name, label, players] as [string, string, Cell[]]
  ));
  it.each(cases)('at %s keeps %s on screen and clear of the measured HUD', (name, _label, players) => {
    const view = name.split('x').map(Number) as [number, number];
    const { camera } = frame(players, view, 100, NO_HUD_DEVICE, { seats: 3 });
    players.forEach((cell) => {
      const box = spriteBox(camera, view, cell);
      expect(box[0]).toBeGreaterThanOrEqual(0);
      expect(box[1]).toBeGreaterThanOrEqual(0);
      expect(box[2]).toBeLessThanOrEqual(view[0]);
      expect(box[3]).toBeLessThanOrEqual(view[1]);
      MEASURED_HUD[name].forEach((rect) => expect(overlaps(box, rect)).toBe(false));
    });
  });

  it('puts every inset band over the HUD it stands for at 80-125% HUD', () => {
    // [view, HUD %, seats, the top HUD's foot (strip, Pause and the cards,
    // in the top row or under it), bottom band's top (short: cards; phone:
    // the one-line strip) or null], measured in Chromium with two and three
    // players. Three cards leave the top row sooner than two.
    const measured: [[number, number], number, number, number, number | null][] = [
      [[390, 844], 80, 2, 159, 801], [[390, 844], 80, 3, 177, 801],
      [[390, 844], 100, 2, 180, 789], [[390, 844], 100, 3, 202, 789],
      [[390, 844], 125, 2, 242, 777], [[390, 844], 125, 3, 286, 777],
      [[360, 780], 80, 2, 159, 737], [[360, 780], 80, 3, 177, 737],
      [[360, 780], 100, 2, 180, 725], [[360, 780], 100, 3, 202, 725],
      [[360, 780], 125, 2, 259, 713], [[360, 780], 125, 3, 286, 713],
      [[844, 390], 80, 2, 58, 317], [[844, 390], 80, 3, 58, 317],
      [[844, 390], 100, 2, 74, 298], [[844, 390], 100, 3, 74, 298],
      [[844, 390], 125, 2, 92, 277], [[844, 390], 125, 3, 92, 277],
      [[768, 1024], 80, 2, 73, null], [[768, 1024], 80, 3, 147, null],
      [[768, 1024], 100, 2, 164, null], [[768, 1024], 100, 3, 164, null],
      [[768, 1024], 125, 2, 196, null], [[768, 1024], 125, 3, 196, null],
      [[1024, 768], 80, 2, 73, null], [[1024, 768], 80, 3, 147, null],
      [[1024, 768], 100, 2, 92, null], [[1024, 768], 100, 3, 164, null],
      [[1024, 768], 125, 2, 196, null], [[1024, 768], 125, 3, 196, null],
      [[1280, 800], 80, 2, 73, null], [[1280, 800], 80, 3, 73, null],
      [[1280, 800], 100, 2, 92, null], [[1280, 800], 100, 3, 164, null],
      [[1280, 800], 125, 2, 114, null], [[1280, 800], 125, 3, 196, null],
      [[1366, 768], 80, 2, 73, null], [[1366, 768], 80, 3, 73, null],
      [[1366, 768], 100, 2, 92, null], [[1366, 768], 100, 3, 92, null],
      [[1366, 768], 125, 2, 114, null], [[1366, 768], 125, 3, 196, null],
      [[1920, 1080], 80, 2, 103, null], [[1920, 1080], 80, 3, 103, null],
      [[1920, 1080], 100, 2, 127, null], [[1920, 1080], 100, 3, 127, null],
      [[1920, 1080], 125, 2, 159, null], [[1920, 1080], 125, 3, 275, null],
      [[2560, 1080], 80, 2, 103, null], [[2560, 1080], 100, 3, 127, null],
      [[2560, 1080], 125, 2, 159, null], [[2560, 1080], 125, 3, 159, null],
    ];
    measured.forEach(([[width, height], hud, seats, topBandPx, cardsTopPx]) => {
      const insets = hudInsets(hud, width, height, NO_HUD_DEVICE, { seats });
      expect(insets.top * height).toBeGreaterThanOrEqual(topBandPx);
      if (cardsTopPx !== null) expect((1 - insets.bottom) * height).toBeLessThanOrEqual(cardsTopPx);
    });
    // GameHUD.styles breakpoints: max-width 640px; max-height 560px with min-width 641px.
    expect([hudLayout(640, 900), hudLayout(641, 560), hudLayout(641, 561), hudLayout(1366, 768)])
      .toEqual(['phone', 'short', 'row', 'row']);
  });

  it('stands the cards in the top row where Chromium drew them there', () => {
    // [view, HUD %, seats in the top row beside the strip (the rest stood
    // under it)], from the same runs: the camera's bands follow the HUD.
    const drawn: [[number, number], number, number[]][] = [
      [[768, 1024], 80, [2]], [[768, 1024], 100, []], [[768, 1024], 125, []],
      [[1024, 768], 80, [2]], [[1024, 768], 100, [2]], [[1024, 768], 125, []],
      [[1280, 800], 80, [2, 3]], [[1280, 800], 100, [2]], [[1280, 800], 125, [2]],
      [[1366, 768], 80, [2, 3]], [[1366, 768], 100, [2, 3]], [[1366, 768], 125, [2]],
      [[1920, 1080], 80, [2, 3]], [[1920, 1080], 100, [2, 3]], [[1920, 1080], 125, [2]],
      [[2560, 1080], 80, [2, 3]], [[2560, 1080], 100, [2, 3]], [[2560, 1080], 125, [2, 3]],
    ];
    drawn.forEach(([[width, height], hud, topRow]) => [2, 3].forEach((seats) => {
      // Labelled, so a failure names its screen.
      const label = `${width}x${height} ${hud}% ${seats} seats`;
      expect([label, cardsInTopRow(hud, width, height, false, { seats })])
        .toEqual([label, topRow.includes(seats)]);
    }));
    // Phones and short screens keep their own layouts.
    expect(cardsInTopRow(100, 390, 844, false)).toBe(false);
    expect(cardsInTopRow(100, 844, 390, false)).toBe(false);
  });

  it('zooms a portrait phone out only as far as the players need', () => {
    const view: [number, number] = [390, 844];
    const aspect = view[0] / view[1];
    const spawn = [{ x: 1, y: 1 }, { x: 13, y: 8 }];
    const escape = [{ x: 1, y: 1 }, { x: 19, y: 13 }];
    const atSpawn = frame(spawn, view);
    const escaping = frame(escape, view);
    // Before: the 1.8 cap, which drew P2 at spawn past the right edge.
    expect(atSpawn.scale).toBeGreaterThan(MAX_FRAMING);
    const smallest = (cells: Cell[], camera: THREE.Camera) => Math.min(
      ...cells.map((cell) => pxPerCell(camera, view, cell))
    );
    expect(smallest(spawn, atSpawn.camera)).toBeGreaterThan(21);
    expect(smallest(escape, escaping.camera)).toBeGreaterThan(15);
    // 3% closer and P2's side margin is cut off: the zoom is as close as fits.
    const nearer = atSpawn.scale * 0.97;
    const closer = cameraFor(nearer, 7, 4.5 + groupShift(nearer, 6, 3.5, atSpawn.insets), aspect);
    const margin = toScreen(closer, 13 + FRAME_MARGIN.side, 0, 8 + FRAME_MARGIN.bottom);
    expect(margin.x).toBeGreaterThan(1 - atSpawn.insets.side);
  });

  it('fits short landscape screens between the top strip and the bottom cards', () => {
    const view: [number, number] = [844, 390];
    const players = [{ x: 1, y: 1 }, { x: 13, y: 8 }];
    const { scale, insets, camera } = frame(players, view);
    // The group is lifted off the bottom cards and fills the gap: its margin
    // edges sit on both bands (the old rule drew it at 15-17 px a cell).
    expect(groupShift(scale, 6, 3.5, insets)).toBeGreaterThan(0);
    const top = toScreen(camera, 1, FRAME_MARGIN.head, 1 - FRAME_MARGIN.top).y;
    const bottom = toScreen(camera, 13, 0, 8 + FRAME_MARGIN.bottom).y;
    expect(top).toBeCloseTo(insets.top, 2);
    expect(bottom).toBeCloseTo(1 - insets.bottom, 2);
    expect(Math.min(...players.map((cell) => pxPerCell(camera, view, cell)))).toBeGreaterThan(20);
  });

  it('keeps a lone player centred with 5.5 cells in view either side on a phone', () => {
    [[390, 844], [360, 780], [768, 1024], [844, 390]].forEach(([width, height]) => {
      const view: [number, number] = [width, height];
      const { camera, insets, scale } = frame([{ x: 10, y: 10 }], view);
      expect(groupShift(scale, 0, 0, insets)).toBe(0);
      expect(toScreen(camera, 10, 0, 10).x).toBeCloseTo(0.5, 5);
      const leftEdge = toScreen(camera, 10 - 5.5, 0, 10 + FRAME_MARGIN.bottom);
      expect(leftEdge.x).toBeGreaterThanOrEqual(insets.side - 0.002);
    });
  });
});

// The HUD with the touch controls up, measured in Chromium with touch
// emulation at 100% HUD. Phones (GameHUD's compact HUD) draw the match
// status, the pause button, the union of the chips (three players, P2/P3
// CPU, best of 5, and a campaign's one chip) and in portrait the campaign's
// mission line on top of the controls; tablets the match strip, Pause and
// the cards (a campaign's one card stands in the top row on a 1024 px
// tablet held sideways). Then the bomb, ultimate and pad ring as drawn at
// the medium size. A phone on its side keeps everything in one row along
// the top edge; its campaign line is checked with the campaign below.
const MEASURED_TOUCH_HUD: Record<string, Rect[]> = {
  '390x844': [
    [8, 8, 76, 52], [338, 8, 382, 52], [8, 64, 382, 96], [12, 603, 378, 644],
    [278, 732, 374, 828], [194, 744, 266, 816], [24, 688, 156, 820],
  ],
  '360x780': [
    [8, 8, 76, 52], [308, 8, 352, 52], [8, 64, 352, 96], [12, 539, 348, 580],
    [248, 668, 344, 764], [164, 680, 236, 752], [24, 628, 152, 756],
  ],
  '844x390': [
    [336, 14, 404, 46], [792, 8, 836, 52], [8, 14, 298, 46], [589, 14, 732, 46],
    [724, 274, 820, 370], [640, 286, 712, 358], [24, 238, 156, 370],
  ],
  '932x430': [
    [380, 14, 448, 46], [880, 8, 924, 52], [8, 14, 298, 46], [677, 14, 820, 46],
    [812, 314, 908, 410], [728, 326, 800, 398], [24, 278, 156, 410],
  ],
  '768x1024': [
    [234, 12, 534, 74], [716, 8, 760, 52], [12, 84, 756, 164],
    [656, 912, 752, 1008], [572, 924, 644, 996], [24, 868, 156, 1000],
  ],
  '1024x768': [
    [362, 12, 662, 74], [972, 8, 1016, 52], [12, 12, 260, 92], [12, 84, 1012, 164],
    [904, 652, 1000, 748], [820, 664, 892, 736], [24, 616, 156, 748],
  ],
};

// Every control the layout can draw at `size`, detonate and cover included
// (they come and go with pickups), and the pad ring at rest, as squares.
function touchRects(view: [number, number], size: TouchSize, leftHanded = false): Rect[] {
  const layout = touchLayout(view[0], view[1], size, leftHanded);
  return [...Object.values(layout.buttons), {
    x: layout.pad.x, y: layout.pad.y, size: layout.pad.ring,
  }].map((circle) => [
    circle.x - circle.size / 2,
    circle.y - circle.size / 2,
    circle.x + circle.size / 2,
    circle.y + circle.size / 2,
  ]);
}

// Deep boxes as well: on a portrait phone a column of players is what
// reaches down into the bottom band.
const TOUCH_SPREADS: [string, Cell[]][] = [
  ...SPREADS,
  ['two players 8 deep', [{ x: 7, y: 1 }, { x: 7, y: 9 }]],
  ['two players escaping 12 deep', [{ x: 7, y: 1 }, { x: 8, y: 13 }]],
  ['three players in an L, 12x8', [{ x: 1, y: 1 }, { x: 1, y: 9 }, { x: 13, y: 9 }]],
];

describe('camera framing with the touch controls up', () => {
  const sizes: TouchSize[] = ['small', 'medium', 'large'];
  type TouchCase = [string, TouchSize, string, Cell[]];
  const cases = Object.keys(MEASURED_TOUCH_HUD).flatMap((name) => sizes.flatMap(
    (size) => TOUCH_SPREADS.map(([label, players]): TouchCase => [name, size, label, players])
  ));
  const title = 'at %s with %s controls keeps %s clear of them and the HUD';
  it.each(cases)(title, (name, size, _label, players) => {
    const view = name.split('x').map(Number) as [number, number];
    const device: HudDevice = { touch: size, safe: NO_SAFE_AREA };
    [false, true].forEach((leftHanded) => {
      const { camera } = frame(players, view, 100, device);
      // The measured controls are medium and right-handed: draw this size's.
      const hud = MEASURED_TOUCH_HUD[name].slice(0, -3);
      const covered = [...hud, ...touchRects(view, size, leftHanded)];
      players.forEach((cell) => {
        const box = spriteBox(camera, view, cell);
        expect(box[0]).toBeGreaterThanOrEqual(0);
        expect(box[1]).toBeGreaterThanOrEqual(0);
        expect(box[2]).toBeLessThanOrEqual(view[0]);
        expect(box[3]).toBeLessThanOrEqual(view[1]);
        covered.forEach((rect) => expect(overlaps(box, rect)).toBe(false));
      });
    });
  });

  // The same at 125% HUD, where the chips grow.
  const large: Record<string, Rect[]> = {
    '390x844': [
      [8, 8, 93, 52], [338, 8, 382, 52], [8, 64, 382, 104], [15, 591, 375, 641],
      [278, 732, 374, 828], [194, 744, 266, 816], [24, 688, 156, 820],
    ],
    '844x390': [
      [328, 10, 412, 50], [792, 8, 836, 52], [8, 10, 319, 50], [554, 10, 732, 50],
      [724, 274, 820, 370], [640, 286, 712, 358], [24, 238, 156, 370],
    ],
  };
  const largeCases = Object.keys(large).flatMap((name) => TOUCH_SPREADS.map(
    ([label, players]) => [name, label, players] as [string, string, Cell[]]
  ));
  const largeTitle = 'at %s with a 125 percent HUD keeps %s clear of the controls and the HUD';
  it.each(largeCases)(largeTitle, (name, _label, players) => {
    const view = name.split('x').map(Number) as [number, number];
    const { camera } = frame(players, view, 125, { touch: 'medium', safe: NO_SAFE_AREA });
    players.forEach((cell) => {
      const box = spriteBox(camera, view, cell);
      [...large[name], ...touchRects(view, 'medium')].forEach((rect) => {
        expect(overlaps(box, rect)).toBe(false);
      });
    });
  });

  it('draws the controls exactly where the camera keeps players out', () => {
    // The medium layout is what Chromium drew (MEASURED_TOUCH_HUD); a band
    // that ended above the controls would let a player under them.
    [[390, 844], [844, 390]].forEach(([width, height]) => {
      const measured = MEASURED_TOUCH_HUD[`${width}x${height}`].slice(-3);
      const drawn = touchRects([width, height], 'medium');
      [drawn[0], drawn[1], drawn[4]].forEach((rect, index) => {
        rect.forEach((edge, side) => expect(edge).toBeCloseTo(measured[index][side], 0));
      });
    });
  });

  it('gives a lone campaign player the room between the chips and the mission line', () => {
    const view: [number, number] = [390, 844];
    const device: HudDevice = { touch: 'medium', safe: NO_SAFE_AREA };
    const campaign: HudExtras = { sidePanels: true };
    const insets = hudInsets(100, 390, 844, device, campaign);
    // Above the mission line on the controls (603 px), below the chip (96 px).
    expect((1 - insets.bottom) * 844).toBeLessThanOrEqual(603);
    expect(insets.top * 844).toBeGreaterThanOrEqual(96);
    const { camera } = frame([{ x: 10, y: 10 }], view, 100, device, campaign);
    expect(toScreen(camera, 10, 0, 10).x).toBeCloseTo(0.5, 5);
    expect(pxPerCell(camera, view, { x: 10, y: 10 })).toBeGreaterThan(24);
    // On its side the line stands on the bottom edge between the thumbs
    // (from 337 px down at 844x390, 377 px at 932x430), under the one row.
    [[844, 390, 337], [932, 430, 377]].forEach(([width, height, lineTop]) => {
      const sideways = hudInsets(100, width, height, device, campaign);
      expect((1 - sideways.bottom) * height).toBeLessThanOrEqual(lineTop);
      expect(sideways.top * height).toBeGreaterThanOrEqual(52);
    });
  });

  it('adds the notch and the home indicator to the bands', () => {
    const safe = {
      top: 47, right: 0, bottom: 34, left: 0,
    };
    const plain = hudInsets(100, 390, 844, { touch: 'medium', safe: NO_SAFE_AREA });
    const notched = hudInsets(100, 390, 844, { touch: 'medium', safe });
    expect((notched.top - plain.top) * 844).toBeCloseTo(47, 3);
    expect((notched.bottom - plain.bottom) * 844).toBeCloseTo(34, 3);
    // Landscape: the notch side widens both side bands.
    const wide = hudInsets(100, 844, 390, {
      touch: 'medium',
      safe: {
        top: 0, right: 47, bottom: 21, left: 47,
      },
    });
    const flat = hudInsets(100, 844, 390, { touch: 'medium', safe: NO_SAFE_AREA });
    expect((wide.side - flat.side) * 844).toBeCloseTo(47, 3);
    // Without touch controls or a notch the bands are as measured before.
    expect(hudInsets(100, 390, 844, NO_HUD_DEVICE)).toEqual(hudInsets(100, 390, 844));
  });
});

// The online HUD, measured in Chromium (e2e/raidHud.spec.ts, a three-seat
// Shukaku raid at 100% HUD, the round trip readout up; left, top, right,
// bottom in CSS px): the online match bar, the match strip and the cards
// (P1, P3, P2), then the boss and mission panels, with the cards' row
// ending left of them. An arena room draws the same bar. Online rooms have
// no top controls.
type OnlineHud = { device: HudDevice; bar: Rect; hud: Rect[]; panels: Rect[] };
const TOUCH_MEDIUM: HudDevice = { touch: 'medium', safe: NO_SAFE_AREA };
const MEASURED_ONLINE_HUD: Record<string, OnlineHud> = {
  '1366x768': {
    device: NO_HUD_DEVICE,
    bar: [524, 698, 842, 756],
    hud: [[533, 12, 833, 74], [12, 84, 260, 164], [403, 84, 651, 164], [794, 84, 1042, 164]],
    panels: [[1054, 84, 1354, 176], [1054, 184, 1354, 264]],
  },
  '1920x1080': {
    device: NO_HUD_DEVICE,
    bar: [801, 1010, 1119, 1068],
    hud: [[749, 17, 1171, 102], [17, 110, 365, 220], [566, 110, 915, 220], [1116, 110, 1465, 220]],
    panels: [[1481, 84, 1903, 212], [1481, 223, 1903, 362]],
  },
};

// The same raid and a four-seat arena on phones played by touch (GameHUD's
// compact HUD): the match bar in the top-right corner, round trip and Leave
// only, then the match status, the chips (union of both rooms) and the
// raid's one line, on the controls upright and on the bottom edge between
// them on its side.
const MEASURED_ONLINE_TOUCH_HUD: Record<string, { bar: Rect; hud: Rect[] }> = {
  '412x915': {
    bar: [261, 8, 404, 52],
    hud: [[8, 8, 76, 52], [8, 64, 404, 96], [12, 674, 400, 715]],
  },
  '915x412': {
    bar: [764, 8, 907, 52],
    hud: [[298, 14, 366, 46], [8, 14, 274, 46], [421, 14, 655, 46], [268, 359, 648, 400]],
  },
};

// The same raid on phone-sized screens played with keys: the bar stands on
// the bottom edge, the one line over it, and short screens stand the cards
// in the side columns as they do with touch controls, the line between.
const MEASURED_ONLINE_KEYS_HUD: Record<string, Omit<OnlineHud, 'device'>> = {
  '412x915': {
    bar: [51, 845, 361, 903],
    hud: [
      [12, 12, 74, 66], [12, 84, 136, 184], [144, 84, 268, 184], [276, 84, 400, 184],
      [12, 794, 400, 835],
    ],
    panels: [],
  },
  '915x412': {
    bar: [302, 342, 613, 400],
    hud: [
      [265, 12, 625, 74], [12, 84, 260, 164], [655, 84, 903, 162], [12, 172, 260, 250],
      [268, 291, 648, 332],
    ],
    panels: [],
  },
};

/** Whether `rect` lies in a band the camera keeps players out of, or in the panels' column. */
function inBand(rect: Rect, view: [number, number], insets: ScreenInsets): boolean {
  const [width, height] = view;
  return rect[3] <= insets.top * height
    || rect[1] >= (1 - insets.bottom) * height
    || rect[2] <= insets.side * width
    || rect[0] >= (1 - insets.side) * width
    || (insets.panelLeft !== undefined && rect[0] >= insets.panelLeft * width);
}

describe('camera framing in online rooms', () => {
  const online: HudExtras = { matchBar: true, sidePanels: true };
  const views = Object.keys(MEASURED_ONLINE_HUD);
  const viewOf = (name: string) => name.split('x').map(Number) as [number, number];

  it.each(views)('at %s counts the match bar and its round trip in the bottom band', (name) => {
    const view = viewOf(name);
    const { device, bar } = MEASURED_ONLINE_HUD[name];
    expect(inBand(bar, view, hudInsets(100, view[0], view[1], device, online))).toBe(true);
    // Before: the bar stood above the bottom band, over the players' room.
    expect(inBand(bar, view, hudInsets(100, view[0], view[1], device))).toBe(false);
  });

  it.each(views)('at %s puts the raid HUD in a band, the panels right of their column', (name) => {
    const view = viewOf(name);
    const { device, hud, panels } = MEASURED_ONLINE_HUD[name];
    const insets = hudInsets(100, view[0], view[1], device, online);
    hud.forEach((rect) => expect(inBand(rect, view, insets)).toBe(true));
    panels.forEach((rect) => expect(rect[0]).toBeGreaterThanOrEqual(insets.panelLeft ?? Infinity));
  });

  const touchViews = Object.keys(MEASURED_ONLINE_TOUCH_HUD);
  it.each(touchViews)('at %s played by touch keeps the match bar in the top corner', (name) => {
    const view = viewOf(name);
    const { bar, hud } = MEASURED_ONLINE_TOUCH_HUD[name];
    const insets = hudInsets(100, view[0], view[1], TOUCH_MEDIUM, online);
    [bar, ...hud, ...touchRects(view, 'medium')].forEach((rect) => {
      expect(inBand(rect, view, insets)).toBe(true);
    });
    expect(bar[3]).toBeLessThanOrEqual(insets.top * view[1]);
    expect(insets.panelLeft).toBeUndefined();
    // The bar costs the arena nothing: the bands are a campaign's.
    expect(insets).toEqual(hudInsets(100, view[0], view[1], TOUCH_MEDIUM, { sidePanels: true }));
    // Nothing under it, the chase camera's recenter slot included.
    (['small', 'medium', 'large'] as TouchSize[]).forEach((size) => {
      const layout = touchLayout(view[0], view[1], size, false, ONLINE_CORNER_PX);
      const { x, y, size: across } = layout.slots.recenter;
      const slotRect: Rect = [x - across / 2, y - across / 2, x + across / 2, y + across / 2];
      [bar, ...hud].forEach((rect) => expect(overlaps(slotRect, rect)).toBe(false));
    });
    hud.forEach((rect) => expect(overlaps(bar, rect)).toBe(false));
  });

  const keyViews = Object.keys(MEASURED_ONLINE_KEYS_HUD);
  it.each(keyViews)('at %s played with keys puts the raid HUD in a band', (name) => {
    const view = viewOf(name);
    const { bar, hud } = MEASURED_ONLINE_KEYS_HUD[name];
    const insets = hudInsets(100, view[0], view[1], NO_HUD_DEVICE, online);
    [bar, ...hud].forEach((rect) => expect(inBand(rect, view, insets)).toBe(true));
    expect(insets.panelLeft).toBeUndefined();
  });

  it('leaves an online arena room on a short screen the room the raid line takes', () => {
    // No campaign line: the bottom band ends at the match bar.
    const arena = hudInsets(100, 915, 412, NO_HUD_DEVICE, { matchBar: true });
    const raid = hudInsets(100, 915, 412, NO_HUD_DEVICE, online);
    expect(arena.bottom * 412).toBeCloseTo(12 + 58 + 8, 3);
    expect(raid.bottom * 412).toBeCloseTo(80 + 43 + 8, 3);
    // Both stand the cards in the side columns.
    expect(arena.side).toBe(raid.side);
    expect(arena.side * 915).toBeCloseTo(12 + 248 + 8, 3);
  });

  it('keeps a lone player in the middle clear of the panels at every desktop size', () => {
    // The column comes no closer than 68 HUD px to the middle (GameHUD.styles
    // HudRight), so the lone player's framing never has to give way to it.
    const widths = [641, 768, 900, 1024, 1280, 1366, 1600, 1920, 2560];
    const heights = [561, 640, 768, 900, 1080, 1440];
    widths.forEach((width) => heights.forEach((height) => [80, 100, 125].forEach((hud) => {
      [NO_HUD_DEVICE, TOUCH_MEDIUM].forEach((device) => {
        const view: [number, number] = [width, height];
        const cell = { x: 10, y: 10 };
        const {
          aim, aspect, camera, insets,
        } = frame([cell], view, hud, device, online);
        expect(insets.panelLeft).toBeDefined();
        const group = {
          minX: cell.x, maxX: cell.x, minY: cell.y, maxY: cell.y,
        };
        expect(marginInView(aim, group, aspect, insets)).toBe(true);
        expect(spriteBox(camera, view, cell)[2]).toBeLessThan((insets.panelLeft ?? 0) * width);
      });
    })));
  });
});

// Every player card with two to four seats, measured in Chromium at 100% HUD
// (left, top, right, bottom in CSS px), the tallest of an online arena, a
// raid and local versus. On desktops two or three cards stand in the top
// row beside the strip where they fit (`topRow`, cardsInTopRow), and in the
// row under it otherwise (a raid's panels, four seats). Short screens online
// stand the cards in the side columns (MEASURED_ONLINE_KEYS_HUD). Phones
// played with keys put four cards in two rows of two (P1 P3 over P4 P2).
// Phones played by touch draw one chip per player instead (GameHUD's
// compact HUD), in one row: under the clock upright, along the top edge on
// its side.
type MeasuredCards = {
  device: HudDevice;
  cards: Record<number, Rect[]>;
  topRow?: Record<number, Rect[]>;
};
const MEASURED_CARDS: Record<string, MeasuredCards> = {
  '1366x768': {
    device: NO_HUD_DEVICE,
    cards: {
      2: [[12, 84, 260, 164], [1106, 84, 1354, 164]],
      3: [[12, 84, 260, 164], [559, 84, 807, 164], [1106, 84, 1354, 164]],
      4: [[12, 84, 260, 164], [377, 84, 625, 164], [741, 84, 989, 164], [1106, 84, 1354, 164]],
    },
    topRow: {
      2: [[12, 12, 260, 92], [1058, 12, 1306, 92]],
      3: [[12, 12, 260, 92], [268, 12, 516, 92], [1058, 12, 1306, 92]],
    },
  },
  '1920x1080': {
    device: NO_HUD_DEVICE,
    cards: {
      2: [[17, 110, 365, 220], [1555, 110, 1903, 220]],
      3: [[17, 110, 365, 220], [786, 110, 1134, 220], [1555, 110, 1903, 220]],
      4: [
        [17, 110, 365, 220], [529, 110, 878, 220], [1042, 110, 1391, 220],
        [1555, 110, 1903, 220],
      ],
    },
    topRow: {
      2: [[17, 17, 365, 127], [1511, 17, 1860, 127]],
      3: [[17, 17, 365, 127], [377, 17, 725, 127], [1511, 17, 1860, 127]],
    },
  },
  '412x915': {
    device: NO_HUD_DEVICE,
    cards: {
      2: [[12, 84, 202, 180], [210, 84, 400, 180]],
      3: [[12, 84, 136, 202], [144, 84, 268, 202], [276, 84, 400, 202]],
      4: [[12, 84, 202, 180], [210, 84, 400, 180], [12, 188, 202, 284], [210, 188, 400, 284]],
    },
  },
  '412x915 touch': {
    device: TOUCH_MEDIUM,
    cards: {
      2: [[8, 64, 202, 96], [210, 64, 404, 96]],
      3: [[8, 64, 135, 96], [143, 64, 269, 96], [277, 64, 404, 96]],
      4: [[8, 64, 101, 96], [109, 64, 202, 96], [210, 64, 303, 96], [311, 64, 404, 96]],
    },
  },
  '915x412 touch': {
    device: TOUCH_MEDIUM,
    cards: {
      2: [[8, 14, 148, 46], [660, 14, 803, 46]],
      3: [[8, 14, 148, 46], [156, 14, 298, 46], [660, 14, 803, 46]],
      4: [[8, 14, 136, 46], [144, 14, 274, 46], [421, 14, 551, 46], [559, 14, 655, 46]],
    },
  },
};

// Where the cards end on portrait phones played with keys at 80-125% HUD
// (the same runs, at 412x915 and 360x780): [width, height, HUD %, seats,
// lowest card bottom]. Three narrow cards wrap to more lines than two; local
// versus adds a CPU badge. Four end at the foot of their second row.
const MEASURED_PHONE_CARD_BOTTOMS: [number, number, number, number, number][] = [
  [412, 915, 80, 2, 159], [412, 915, 100, 2, 180], [412, 915, 125, 2, 232],
  [360, 780, 80, 2, 159], [360, 780, 100, 2, 180], [360, 780, 125, 2, 259],
  [412, 915, 80, 3, 159], [412, 915, 100, 3, 202], [412, 915, 125, 3, 286],
  [360, 780, 80, 3, 177], [360, 780, 100, 3, 202], [360, 780, 125, 3, 286],
  [412, 915, 80, 4, 241], [412, 915, 100, 4, 284], [412, 915, 125, 4, 342],
  [360, 780, 80, 4, 241], [360, 780, 100, 4, 284], [360, 780, 125, 4, 396],
];

// Four seats, and on a deep board what is left of them: the deeper the
// group, the nearer its top player comes to the top band.
const FOUR_PLAYER_SPREADS: [string, Cell[]][] = [
  ['four players at spawn', [{ x: 1, y: 1 }, { x: 13, y: 1 }, { x: 1, y: 8 }, { x: 13, y: 8 }]],
  ['four players 12x8 apart', [{ x: 1, y: 1 }, { x: 13, y: 1 }, { x: 1, y: 9 }, { x: 13, y: 9 }]],
  ['four players in a column', [{ x: 7, y: 1 }, { x: 7, y: 4 }, { x: 7, y: 7 }, { x: 7, y: 9 }]],
  ['four players 12 deep', [{ x: 7, y: 1 }, { x: 6, y: 5 }, { x: 8, y: 9 }, { x: 7, y: 13 }]],
  ['two players 12 deep', [{ x: 7, y: 1 }, { x: 8, y: 13 }]],
  ['four players escaping 18x12', [
    { x: 1, y: 1 }, { x: 19, y: 1 }, { x: 1, y: 13 }, { x: 19, y: 13 },
  ]],
];

describe('camera framing with one to four player cards', () => {
  const views = Object.keys(MEASURED_CARDS);
  const viewOf = (name: string) => name.split(' ')[0].split('x').map(Number) as [number, number];
  // Four seats are online only (rooms take four, local versus three).
  const modes: [string, HudExtras][] = [
    ['online', { matchBar: true }], ['a raid', { matchBar: true, sidePanels: true }], ['local', {}],
  ];
  const seatCases = views.flatMap((name) => [2, 3, 4].map((seats) => [name, seats] as const));

  it.each(seatCases)('at %s with %d seats puts every card in a band', (name, seats) => {
    const view = viewOf(name);
    const { device, cards, topRow } = MEASURED_CARDS[name];
    modes.forEach(([, extras]) => {
      const all = { ...extras, seats };
      const insets = hudInsets(100, view[0], view[1], device, all);
      const inTopRow = cardsInTopRow(100, view[0], view[1], Boolean(device.touch), all);
      const drawn = inTopRow && topRow ? topRow[seats] : cards[seats];
      drawn.forEach((rect) => expect(inBand(rect, view, insets)).toBe(true));
    });
  });

  it.each(views)('at %s never shrinks the top band as seats join', (name) => {
    const view = viewOf(name);
    const { device } = MEASURED_CARDS[name];
    modes.forEach(([, extras]) => {
      const two = hudInsets(100, view[0], view[1], device, extras);
      expect(hudInsets(100, view[0], view[1], device, { ...extras, seats: 2 })).toEqual(two);
      // Three and four may need a second row of cards. One seat (a Training
      // Dojo room, the daily, a campaign) sizes the band for its goal band
      // or lone card, deeper or shallower, as the cards test checks.
      [1, 3, 4].forEach((seats) => {
        const insets = hudInsets(100, view[0], view[1], device, { ...extras, seats });
        if (seats > 2) expect(insets.top).toBeGreaterThanOrEqual(two.top);
        expect([insets.bottom, insets.side]).toEqual([two.bottom, two.side]);
      });
      // Phones played by touch draw one row of chips for any count.
      if (device.touch) {
        [1, 3, 4].forEach((seats) => {
          expect(hudInsets(100, view[0], view[1], device, { ...extras, seats })).toEqual(two);
        });
      }
    });
  });

  it('reaches below every row of cards on portrait phones at 80-125% HUD', () => {
    MEASURED_PHONE_CARD_BOTTOMS.forEach(([width, height, hud, seats, bottom]) => {
      modes.forEach(([, extras]) => {
        const insets = hudInsets(hud, width, height, NO_HUD_DEVICE, { ...extras, seats });
        expect(insets.top * height).toBeGreaterThanOrEqual(bottom);
      });
    });
    // Before: one band for every seat count, which ended above the foot of
    // three narrow cards (202 px) and of the second row (284 px).
    const oneRow = hudInsets(100, 412, 915, NO_HUD_DEVICE, { matchBar: true }).top * 915;
    expect(oneRow).toBeLessThan(202);
    // Played by touch the chips' one row ends 90, 96 and 104 px down at 80,
    // 100 and 125% HUD (measured at both sizes), for any number of seats.
    [[412, 915], [360, 780]].forEach(([width, height]) => {
      [[80, 90], [100, 96], [125, 104]].forEach(([hud, bottom]) => [2, 3, 4].forEach((seats) => {
        modes.forEach(([, extras]) => {
          const insets = hudInsets(hud, width, height, TOUCH_MEDIUM, { ...extras, seats });
          expect(insets.top * height).toBeGreaterThanOrEqual(bottom);
        });
      }));
    });
  });

  // Played with keys the match bar is on the bottom edge; by touch, in the
  // top-right corner.
  const phoneHud: Record<string, Rect[]> = {
    '412x915': [MEASURED_ONLINE_KEYS_HUD['412x915'].bar],
    '412x915 touch': [MEASURED_ONLINE_TOUCH_HUD['412x915'].bar, ...touchRects([412, 915], 'medium')],
  };
  const phoneCases = Object.keys(phoneHud).flatMap((name) => FOUR_PLAYER_SPREADS.map(
    ([label, players]) => [label, name, players] as const
  ));
  it.each(phoneCases)('frames %s on a %s phone clear of the HUD', (_label, name, players) => {
    const view = viewOf(name);
    const { device, cards } = MEASURED_CARDS[name];
    const covered = [...cards[4], ...phoneHud[name]];
    const {
      camera, aim, aspect, insets,
    } = frame(players, view, 100, device, { matchBar: true, seats: 4 });
    players.forEach((cell) => {
      const box = spriteBox(camera, view, cell);
      expect(box[0]).toBeGreaterThanOrEqual(0);
      expect(box[2]).toBeLessThanOrEqual(view[0]);
      covered.forEach((rect) => expect(overlaps(box, rect)).toBe(false));
    });
    const group = {
      minX: Math.min(...players.map((p) => p.x)),
      maxX: Math.max(...players.map((p) => p.x)),
      minY: Math.min(...players.map((p) => p.y)),
      maxY: Math.max(...players.map((p) => p.y)),
    };
    expect(marginInView(aim, group, aspect, insets)).toBe(true);
  });
});
