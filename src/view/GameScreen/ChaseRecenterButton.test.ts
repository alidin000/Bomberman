import { TOUCH_BOMB_PX, TouchSize, touchLayout } from '../../input/touchLayout';
import { recenterPlace } from './ChaseRecenterButton';

// Phones either way up: Pixel 7, a small Android, an iPhone 14, an iPhone SE.
const SCREENS = [[412, 839], [360, 740], [390, 844], [320, 568]].flatMap(
  ([width, height]) => [[width, height], [height, width]]
);

describe('the Behind button\'s place', () => {
  it('keeps clear of the stick\'s zone and every action button, on screen, each way up, either hand', () => {
    const problems: string[] = [];
    SCREENS.forEach(([width, height]) => {
      (Object.keys(TOUCH_BOMB_PX) as TouchSize[]).forEach((size) => {
        [false, true].forEach((leftHanded) => {
          const layout = touchLayout(width, height, size, leftHanded);
          const place = recenterPlace(layout);
          const r = place.size / 2;
          const where = `${width}x${height} ${size}${leftHanded ? ' left-handed' : ''}`;
          if (place.size < 60) problems.push(`${where}: ${place.size} px across`);
          if (place.x - r < 0 || place.x + r > width || place.y - r < 0) {
            problems.push(`${where}: off screen`);
          }
          // The layout's own 12 px between controls.
          Object.entries(layout.buttons).forEach(([id, button]) => {
            const apart = Math.hypot(button.x - place.x, button.y - place.y) - button.size / 2 - r;
            if (apart < 11.5) problems.push(`${where}: ${Math.round(apart)} px from ${id}`);
          });
          // Never on the stick: a thumb landing there starts the pad.
          const { zone } = layout;
          const nearX = Math.min(Math.max(place.x, zone.left), zone.left + zone.width);
          const nearY = Math.min(Math.max(place.y, zone.top), zone.top + zone.height);
          if (Math.hypot(place.x - nearX, place.y - nearY) <= r) problems.push(`${where}: on the stick`);
        });
      });
    });
    expect(problems).toEqual([]);
  });
});
