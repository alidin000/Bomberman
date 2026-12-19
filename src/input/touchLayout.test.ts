import {
  ONLINE_CORNER_PX, TOP_ROW_PX, TOUCH_BOMB_PX, TouchCircle, TouchSize, touchBands, touchLayout,
} from './touchLayout';

const VIEWS: [number, number][] = [
  [390, 844], [360, 780], [844, 390], [667, 375], [768, 1024], [1024, 768],
];
const SIZES: TouchSize[] = ['small', 'medium', 'large'];

function circles(width: number, height: number, size: TouchSize, leftHanded = false) {
  const layout = touchLayout(width, height, size, leftHanded);
  const ring: TouchCircle = { x: layout.pad.x, y: layout.pad.y, size: layout.pad.ring };
  return [...Object.values(layout.buttons), ring];
}

describe('touch control layout', () => {
  it.each(SIZES)('keeps every %s control at least 44 px, apart, and on screen', (size) => {
    // A 320 px phone fits the small and medium sizes.
    const views: [number, number][] = size === 'large' ? VIEWS : [...VIEWS, [320, 568]];
    views.forEach(([width, height]) => {
      [false, true].forEach((leftHanded) => {
        const all = circles(width, height, size, leftHanded);
        all.forEach((circle, index) => {
          expect(circle.size).toBeGreaterThanOrEqual(44);
          expect(circle.x - circle.size / 2).toBeGreaterThanOrEqual(0);
          expect(circle.x + circle.size / 2).toBeLessThanOrEqual(width);
          expect(circle.y + circle.size / 2).toBeLessThanOrEqual(height);
          // Inactive space between targets (XAG 107): 8 px or more.
          all.slice(index + 1).forEach((other) => {
            const gap = Math.hypot(circle.x - other.x, circle.y - other.y)
              - circle.size / 2 - other.size / 2;
            expect(gap).toBeGreaterThanOrEqual(8);
          });
        });
      });
    });
  });

  it('makes the bomb the biggest target, 96 px at the medium size', () => {
    const { buttons } = touchLayout(390, 844, 'medium');
    expect(buttons.bomb.size).toBe(96);
    expect(Math.max(...Object.values(buttons).map((button) => button.size))).toBe(96);
    expect(touchLayout(390, 844, 'large').buttons.bomb.size).toBe(TOUCH_BOMB_PX.large);
  });

  it('keeps every control inside the bands the camera keeps players out of', () => {
    VIEWS.forEach(([width, height]) => {
      SIZES.forEach((size) => {
        const layout = touchLayout(width, height, size);
        const bands = touchBands(size, layout.orientation);
        circles(width, height, size).forEach((circle) => {
          if (layout.orientation === 'portrait') {
            expect(circle.y - circle.size / 2).toBeGreaterThanOrEqual(height - bands.bottom - 0.5);
          } else {
            const fromEdge = Math.min(
              circle.x - circle.size / 2,
              width - circle.x - circle.size / 2
            );
            expect(fromEdge + circle.size).toBeLessThanOrEqual(bands.side + 0.5);
          }
        });
      });
    });
  });

  it('keeps the recenter slot clear of every control and of the arena', () => {
    // Pause: 44 px, 8 px in from the top-right safe corner (GameScreen).
    const pause = (width: number): TouchCircle => ({ x: width - 30, y: 30, size: 44 });
    [...VIEWS, [740, 320], [844, 319]].forEach(([width, height]) => {
      SIZES.forEach((size) => [false, true].forEach((leftHanded) => {
        const layout = touchLayout(width, height, size, leftHanded);
        const slot = layout.slots.recenter;
        expect(slot.size).toBeGreaterThanOrEqual(44);
        [...circles(width, height, size, leftHanded), pause(width)].forEach((other) => {
          const apart = Math.hypot(slot.x - other.x, slot.y - other.y);
          expect(apart - slot.size / 2 - other.size / 2).toBeGreaterThanOrEqual(8);
        });
        // In the top row, or below it inside a thumb's column.
        const inTopRow = slot.y + slot.size / 2 <= TOP_ROW_PX;
        const fromEdge = Math.min(slot.x - slot.size / 2, width - slot.x - slot.size / 2);
        const inColumn = layout.orientation === 'landscape'
          && slot.y - slot.size / 2 >= TOP_ROW_PX
          && fromEdge + slot.size <= layout.bands.side + 0.5;
        expect(inTopRow || inColumn).toBe(true);
      }));
    });
    // Medium controls on a landscape phone: under the right thumb.
    const phone = touchLayout(844, 319, 'medium');
    expect(phone.slots.recenter.x).toBe(phone.buttons.detonate.x);
    // Online the match bar holds the corner: the top-row slot keeps left of it.
    [[360, 780], [412, 915], [844, 319]].forEach(([width, height]) => {
      const slot = touchLayout(width, height, 'large', false, ONLINE_CORNER_PX).slots.recenter;
      expect(slot.x + slot.size / 2).toBeLessThanOrEqual(width - 8 - ONLINE_CORNER_PX - 8);
    });
  });

  it('mirrors the whole layout for left-handed players', () => {
    const right = touchLayout(390, 844, 'medium');
    const left = touchLayout(390, 844, 'medium', true);
    expect(left.buttons.bomb.x).toBeCloseTo(390 - right.buttons.bomb.x, 6);
    expect(left.pad.x).toBeCloseTo(390 - right.pad.x, 6);
    expect(left.zone.left + left.zone.width).toBeCloseTo(390, 6);
    // The pad zone never reaches the bomb cluster.
    const zoneEdge = right.zone.left + right.zone.width;
    const clusterEdge = right.buttons.ultimate.x - right.buttons.ultimate.size / 2;
    expect(zoneEdge).toBeLessThan(clusterEdge);
  });
});
