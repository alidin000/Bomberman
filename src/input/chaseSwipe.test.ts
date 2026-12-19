import { SWIPE_MAX_MS, SWIPE_MIN_PX, swipeTurn } from './chaseSwipe';

describe('turning the chase camera with a swipe', () => {
  it('looks the way a quick sideways swipe goes', () => {
    expect(swipeTurn(SWIPE_MIN_PX + 10, 8, 200)).toBe(1);
    expect(swipeTurn(-(SWIPE_MIN_PX + 10), -8, 200)).toBe(-1);
  });

  it('ignores a tap, a slow drag and an upright swipe', () => {
    expect(swipeTurn(SWIPE_MIN_PX - 1, 0, 100)).toBe(0);
    expect(swipeTurn(200, 0, SWIPE_MAX_MS + 1)).toBe(0);
    expect(swipeTurn(80, 70, 200)).toBe(0);
  });
});
