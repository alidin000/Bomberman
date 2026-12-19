import { describe, expect, it } from 'vitest';
import { BombState, GameEngineState } from '../../engine';
import { parseMapRows } from '../../engine/mapLoader';
import {
  drawMinimap, minimapFrame, minimapPadColumn, minimapPlace,
} from './ChaseMinimap';
import { FUSE_URGENT_MS } from './scene/bombFuse';
import { arenaFramePx, canvasHudInsets } from './scene/canvasInsets';
import { HudExtras, hudLayout } from './scene/cameraFraming';
import {
  HudDevice, NO_HUD_DEVICE, NO_SAFE_AREA, TouchSize, touchLayout,
} from '../../input/touchLayout';

type Rect = [number, number, number, number];

// Player chips and cards measured in Chromium at 100% HUD (left, top,
// right, bottom in CSS px of the viewport), the same runs as
// cameraFraming.test's MEASURED_CARDS. Phones played by touch draw one row
// of chips along the top (GameHUD's compact HUD), under the pause button in
// portrait.
const TOUCH: HudDevice = { touch: 'medium', safe: NO_SAFE_AREA };
type Screen = {
  name: string;
  view: [number, number];
  device: HudDevice;
  cards: Record<number, Rect[]>;
};
const SCREENS: Screen[] = [
  {
    name: 'a phone on its side',
    view: [915, 412],
    device: TOUCH,
    cards: {
      2: [[8, 14, 148, 46], [660, 14, 803, 46]],
      3: [[8, 14, 148, 46], [156, 14, 298, 46], [660, 14, 803, 46]],
      4: [[8, 14, 136, 46], [144, 14, 274, 46], [421, 14, 551, 46], [559, 14, 655, 46]],
    },
  },
  {
    name: 'a portrait phone',
    view: [412, 915],
    device: TOUCH,
    cards: {
      2: [[8, 64, 202, 96], [210, 64, 404, 96]],
      3: [[8, 64, 135, 96], [143, 64, 269, 96], [277, 64, 404, 96]],
      4: [[8, 64, 101, 96], [109, 64, 202, 96], [210, 64, 303, 96], [311, 64, 404, 96]],
    },
  },
  {
    // Two or three cards beside the strip in the top row, four under it.
    name: 'a laptop',
    view: [1366, 768],
    device: NO_HUD_DEVICE,
    cards: {
      2: [[12, 12, 260, 92], [1058, 12, 1306, 92]],
      3: [[12, 12, 260, 92], [268, 12, 516, 92], [1058, 12, 1306, 92]],
      4: [[12, 84, 260, 164], [377, 84, 625, 164], [741, 84, 989, 164], [1106, 84, 1354, 164]],
    },
  },
];

/** The map's frame on screen (viewport px), as the component sets it. */
function mapRect(
  view: [number, number],
  device: HudDevice,
  extras: HudExtras,
  leftHanded = false
): Rect {
  const frame = arenaFramePx(view[0], view[1], Boolean(device.touch));
  const canvas = { width: view[0] - 2 * frame, height: view[1] - 2 * frame };
  const insets = canvasHudInsets(100, canvas.width, canvas.height, frame, device, extras);
  const padColumn = minimapPadColumn(device, view[0], view[1], leftHanded);
  const layout = hudLayout(view[0], view[1]);
  const place = minimapPlace(canvas, insets, Boolean(device.touch), layout, padColumn);
  const side = place.size + 12;
  // Unset, the frame keeps its CSS right edge: 12 px in from the canvas.
  const right = place.left !== undefined
    ? frame + place.left + side
    : frame + canvas.width - (place.right ?? 12);
  const top = place.top !== undefined
    ? frame + place.top
    : frame + canvas.height - (place.bottom ?? 0) - side;
  return [right - side, top, right, top + side];
}

/** Every control and slot the touch layout draws, as squares. */
function controlRects(view: [number, number], size: TouchSize, leftHanded: boolean): Rect[] {
  const layout = touchLayout(view[0], view[1], size, leftHanded);
  return [
    ...Object.values(layout.buttons),
    layout.slots.recenter,
    { x: layout.pad.x, y: layout.pad.y, size: layout.pad.ring },
  ].map((c) => [c.x - c.size / 2, c.y - c.size / 2, c.x + c.size / 2, c.y + c.size / 2]);
}

const overlaps = (a: Rect, b: Rect) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

describe('the chase minimap keeps clear of the player cards', () => {
  const modes: [string, HudExtras][] = [['local', {}], ['online', { matchBar: true }]];
  const cases = SCREENS.flatMap(
    (screen) => [2, 3, 4].map((seats) => [screen.name, seats] as const)
  );

  it.each(cases)('on %s with %d seats', (name, seats) => {
    const { view, device, cards } = SCREENS.find((screen) => screen.name === name)!;
    modes.forEach(([mode, extras]) => {
      const map = mapRect(view, device, { ...extras, seats });
      cards[seats].forEach((card) => {
        expect(overlaps(map, card), `${mode}: map ${map} covers card ${card}`).toBe(false);
      });
      // Whole, on screen.
      expect(map[0]).toBeGreaterThanOrEqual(0);
      expect(map[3]).toBeLessThanOrEqual(view[1]);
    });
  });

  // On its side the thumbs own both columns: the map stands in the pad's,
  // above the ring, for either hand and every control size.
  const sizes: TouchSize[] = ['small', 'medium', 'large'];
  it.each([[844, 390], [915, 412], [740, 320]])('at %dx%d stays clear of every control', (width, height) => {
    const view: [number, number] = [width, height];
    sizes.forEach((size) => [false, true].forEach((leftHanded) => {
      const device: HudDevice = { touch: size, safe: NO_SAFE_AREA };
      const map = mapRect(view, device, {}, leftHanded);
      controlRects(view, size, leftHanded).forEach((control) => {
        expect(overlaps(map, control), `${size} ${leftHanded}: map ${map} on ${control}`).toBe(false);
      });
      expect(map[2] - map[0]).toBeGreaterThanOrEqual(64 + 12);
      expect(map[1]).toBeGreaterThanOrEqual(52);
    }));
  });
});

// 9 x 5 room with a pillar at (4, 1); one cell per pixel.
const MAP = parseMapRows([
  'WWWWWWWWW',
  'W   W   W',
  'W       W',
  'W       W',
  'WWWWWWWWW',
].map((row) => row.split('')));

function bomb(x: number, y: number, ticksRemaining: number): BombState {
  return {
    id: `bomb-${x}-${y}`,
    ownerId: 'player2',
    x,
    y,
    range: 3,
    ticksRemaining,
    manualDetonation: false,
    kind: 'standard',
  };
}

function versus(bombs: BombState[]): GameEngineState {
  return {
    map: MAP,
    config: { mode: 'versus' },
    fogOfWar: { visible: [], explored: [] },
    explosions: [],
    bombs,
    monsters: [],
    boss: null,
    players: [
      {
        id: 'player1', alive: true, x: 1, y: 3,
      },
      {
        id: 'player2', alive: true, x: 7, y: 3,
      },
    ],
  } as unknown as GameEngineState;
}

/** The fill each cell got last, from a recording 2D context. */
function paint(state: GameEngineState): Map<string, string> {
  const cells = new Map<string, string>();
  const context = {
    fillStyle: '',
    clearRect: () => {},
    fillRect(x: number, y: number, w: number) {
      if (w === 1) cells.set(`${x},${y}`, String(this.fillStyle));
    },
    beginPath: () => {},
    arc: () => {},
    fill: () => {},
  };
  drawMinimap(context as unknown as CanvasRenderingContext2D, state, 'player1', 1);
  return cells;
}

const LANE = 'rgba(255, 77, 61, 0.34)';
const URGENT = 'rgba(255, 77, 61, 0.68)';

describe('the chase minimap', () => {
  it('marks how far a lit bomb reaches, stopping at the first wall', () => {
    const cells = paint(versus([bomb(4, 2, 2500)]));
    // Its row, out to range 3 each way (the room's walls end it at x 1 and 7).
    [1, 2, 3, 4, 5, 6, 7].forEach((x) => expect(cells.get(`${x},2`)).toBe(LANE));
    // Down one cell to the floor edge; up, the pillar at (4, 1) takes the blast.
    expect(cells.get('4,3')).toBe(LANE);
    expect(cells.get('4,1')).not.toBe(LANE);
    // A cell no lane reaches keeps the board's colour.
    expect(cells.get('2,3')).not.toBe(LANE);
  });

  it('marks the lanes as urgent in the last stretch of the fuse', () => {
    const cells = paint(versus([bomb(4, 2, FUSE_URGENT_MS)]));
    expect(cells.get('6,2')).toBe(URGENT);
  });

  it('fills its frame to the keyline, and a long board only as deep as it needs', () => {
    // A village's 35x35 board in a phone's 103 px place: it was drawn 70 px
    // across (2 whole px a cell) in a 115 px frame.
    expect(minimapFrame(103, 35, 35, false)).toEqual({
      width: 115, height: 115, mapWidth: 113, mapHeight: 113,
    });
    // A Training Dojo room, 11x5: the frame keeps to the board's shape.
    expect(minimapFrame(103, 11, 5, false)).toEqual({
      width: 115, height: 53, mapWidth: 113, mapHeight: 51,
    });
    // Turned a quarter, its sides swap.
    expect(minimapFrame(103, 11, 5, true)).toMatchObject({ width: 53, height: 115 });
  });
});
