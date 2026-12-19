import { describe, expect, it } from 'vitest';
import { minimapPlace } from './ChaseMinimap';
import { ARENA_FRAME_PX, canvasHudInsets } from './scene/canvasInsets';
import { HudExtras, hudLayout } from './scene/cameraFraming';
import { HudDevice, NO_HUD_DEVICE, NO_SAFE_AREA } from '../../input/touchLayout';

type Rect = [number, number, number, number];

// Player cards measured in Chromium at 100% HUD (left, top, right, bottom in
// CSS px of the viewport), the same runs as cameraFraming.test's
// MEASURED_CARDS. On a short landscape phone P2 and P4 stand in the right
// column, under the top controls.
const TOUCH: HudDevice = { touch: 'medium', safe: NO_SAFE_AREA };
type Screen = {
  name: string;
  view: [number, number];
  device: HudDevice;
  cards: Record<number, Rect[]>;
};
const SCREENS: Screen[] = [
  {
    name: 'a short landscape phone',
    view: [915, 412],
    device: TOUCH,
    cards: {
      2: [[12, 84, 260, 164], [655, 84, 903, 164]],
      3: [[12, 84, 260, 164], [655, 84, 903, 164], [12, 172, 260, 252]],
      4: [[12, 84, 260, 164], [655, 84, 903, 164], [12, 172, 260, 252], [655, 172, 903, 252]],
    },
  },
  {
    name: 'a portrait phone',
    view: [412, 915],
    device: TOUCH,
    cards: {
      2: [[12, 84, 202, 180], [210, 84, 400, 180]],
      3: [[12, 84, 136, 202], [144, 84, 268, 202], [276, 84, 400, 202]],
      4: [[12, 84, 202, 180], [210, 84, 400, 180], [12, 188, 202, 284], [210, 188, 400, 284]],
    },
  },
  {
    name: 'a laptop',
    view: [1366, 768],
    device: NO_HUD_DEVICE,
    cards: {
      2: [[12, 84, 260, 164], [1106, 84, 1354, 164]],
      3: [[12, 84, 260, 164], [559, 84, 807, 164], [1106, 84, 1354, 164]],
      4: [[12, 84, 260, 164], [377, 84, 625, 164], [741, 84, 989, 164], [1106, 84, 1354, 164]],
    },
  },
];

/** The map's frame on screen (viewport px), as the component sets it. */
function mapRect(view: [number, number], device: HudDevice, extras: HudExtras): Rect {
  const canvas = { width: view[0] - 2 * ARENA_FRAME_PX, height: view[1] - 2 * ARENA_FRAME_PX };
  const insets = canvasHudInsets(100, canvas.width, canvas.height, ARENA_FRAME_PX, device, extras);
  const place = minimapPlace(canvas, insets, Boolean(device.touch), hudLayout(view[0], view[1]));
  const side = place.size + 12;
  // Unset, the frame keeps its CSS right edge: 12 px in from the canvas.
  const right = ARENA_FRAME_PX + canvas.width - (place.right ?? 12);
  const top = place.top !== undefined
    ? ARENA_FRAME_PX + place.top
    : ARENA_FRAME_PX + canvas.height - (place.bottom ?? 0) - side;
  return [right - side, top, right, top + side];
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
});
