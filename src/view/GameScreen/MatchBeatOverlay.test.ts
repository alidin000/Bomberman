import { bottomPlateOffset } from './MatchBeatOverlay';
import { compactHud, hudInsets, hudLayout } from './scene/cameraFraming';
import {
  HudDevice, NO_HUD_DEVICE, NO_SAFE_AREA, touchBands, touchOrientation,
} from '../../input/touchLayout';

// Online (data-match-bar) the feedback caption stands over the match bar,
// and on phones over the one-line boss strip over that (GameScreen.styles
// FeedbackCaption): this far up from the touch band, and at most this tall.
// Phones played by touch have the bar in a top corner: the caption stands
// over the strip, as in a local match.
const ONLINE_CAPTION = {
  row: { bottom: 80, height: 44 },
  phone: { bottom: 128, height: 64 },
  compact: { bottom: 64, height: 64 },
};
const TOUCH: HudDevice = { touch: 'medium', safe: NO_SAFE_AREA };

const VIEWS = [
  ['1366x768', 1366, 768, NO_HUD_DEVICE],
  ['1366x768 with touch', 1366, 768, TOUCH],
  ['412x915', 412, 915, NO_HUD_DEVICE],
  ['412x915 with touch', 412, 915, TOUCH],
] as const;

describe('the countdown, GO and result plates of an online raid', () => {
  it.each(VIEWS)('at %s stand over the caption, the boss line and the match bar', (
    _name,
    width,
    height,
    device
  ) => {
    const insets = hudInsets(100, width, height, device, { matchBar: true, sidePanels: true });
    const plate = bottomPlateOffset(width, height, insets.bottom, true);
    const touchBottom = device.touch
      ? touchBands(device.touch, touchOrientation(width, height)).bottom
      : 0;
    let caption = ONLINE_CAPTION[hudLayout(width, height) === 'phone' ? 'phone' : 'row'];
    if (compactHud(width, height, Boolean(device.touch))) caption = ONLINE_CAPTION.compact;
    expect(plate).toBeGreaterThanOrEqual(touchBottom + caption.bottom + caption.height + 8);
    expect(plate).toBeGreaterThan(insets.bottom * height);
  });
});
