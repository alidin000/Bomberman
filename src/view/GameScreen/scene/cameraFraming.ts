// Shared-screen framing. The camera hangs `scale` times (0, 13.2, 9.6) above
// and behind the point it looks at. The old rule zoomed out by a fixed cells-
// per-scale guess, which at 16:9 left the players' box filling under a third
// of the screen (two players at spawn: ~32 px per cell on a 1366x768 laptop).
// This fits the box the players actually span into the part of the screen
// the HUD leaves free, using the camera's real projection. Every HUD layout
// uses it: compact screens (<= 1260 px wide or under 600 px tall) used to
// keep the old rule, which on a 390x844 phone framed two players at spawn
// off both side edges.

import {
  SHARED_SCREEN_ESCAPE_SCALE,
  SHARED_SCREEN_MAX_DELTA_X,
  SHARED_SCREEN_MAX_DELTA_Y,
} from '../../../engine/players';
import {
  HudDevice, NO_HUD_DEVICE, NO_SAFE_AREA, SafeArea, touchBands, touchOrientation,
} from '../../../input/touchLayout';

export const CAMERA_HEIGHT = 13.2;
export const CAMERA_BACK = 9.6;
export const CAMERA_FOV_DEG = 48;
export const MIN_FRAMING = 1;
/** Zoom-out cap wherever the widest spread fits inside it (desktops, landscape). */
export const MAX_FRAMING = 1.8;

const DISTANCE = Math.hypot(CAMERA_HEIGHT, CAMERA_BACK);
const DOWN = CAMERA_HEIGHT / DISTANCE;
const BACK = CAMERA_BACK / DISTANCE;
const TAN_HALF_FOV = Math.tan((CAMERA_FOV_DEG * Math.PI) / 360);

/**
 * Cells kept in view past the outermost players, so the next cell's danger
 * is on screen, and the height above its cell that must clear the HUD: a
 * character with its "P1" tag on top.
 */
export const FRAME_MARGIN = {
  side: 1.5, top: 1, bottom: 1.5, head: 1.75,
};

/**
 * Hard cap for narrow screens (maxFramingFor). Phones need up to 3.7 for the
 * widest spread; this only binds below a 0.41 aspect (narrower than 9:22).
 */
export const FAR_FRAMING = 4;

/**
 * Half the widest spread the engine allows: players.ts keeps players within
 * 12x8 cells, stretched 1.5x while one is escaping danger (18x12).
 */
export const WIDEST_SPREAD = {
  halfWidth: (SHARED_SCREEN_MAX_DELTA_X * SHARED_SCREEN_ESCAPE_SCALE) / 2,
  halfDepth: (SHARED_SCREEN_MAX_DELTA_Y * SHARED_SCREEN_ESCAPE_SCALE) / 2,
};

/**
 * Narrowest box the camera frames, in cells from its centre. With the side
 * margin a lone player keeps 5.5 cells in view either side, which is what
 * the old cap showed on a portrait phone. Wide screens fit it at the closest
 * zoom, so it only matters on narrow ones.
 */
export const MIN_HALF_WIDTH = 4;

/**
 * Where GameHUD.styles puts the HUD. `row`: cards in a row along the top,
 * beside the match strip where they fit (cardsInTopRow), else under it.
 * `phone` (max-width: 640px): mini cards in one row at the top.
 * `short` (max-height: 560px, min-width: 641px): cards on the bottom edge.
 */
export type HudLayout = 'row' | 'phone' | 'short';

export function hudLayout(width: number, height: number): HudLayout {
  if (width <= 640) return 'phone';
  if (height <= 560 && width >= 641) return 'short';
  return 'row';
}

/**
 * Phones played by touch get their own HUD (GameHUD CompactHud): a pause
 * button, a clock and one small chip per player along the top edge, so the
 * arena keeps the middle and the sides belong to the thumbs. `landscape`
 * puts everything on one row; `portrait` puts the chips on a second row.
 * Null everywhere else (desktops, tablets, phones played with keys).
 */
export type CompactHud = 'landscape' | 'portrait' | null;

export function compactHud(width: number, height: number, touch: boolean): CompactHud {
  if (!touch || hudLayout(width, height) === 'row') return null;
  return width > height ? 'landscape' : 'portrait';
}

/**
 * The HUD's CSS zoom: the HUD Size setting times a viewport factor, so the
 * HUD that reads at 100% on a 1366x768 laptop grows on bigger screens
 * instead of shrinking to a corner (1.41x at 1920x1080, capped at 1.5x).
 * The factor follows the tighter of width and height, so a wide but short
 * window does not give the HUD more of its height.
 */
export const HUD_REFERENCE_VIEW = { width: 1366, height: 768 };
export const MAX_VIEWPORT_HUD_ZOOM = 1.5;

export function hudZoom(hudScale: number, width: number, height: number): number {
  const fit = Math.min(width / HUD_REFERENCE_VIEW.width, height / HUD_REFERENCE_VIEW.height);
  return (hudScale / 100) * Math.min(MAX_VIEWPORT_HUD_ZOOM, Math.max(1, fit));
}

/**
 * Screen fractions the players must stay out of: the HUD bands. With the
 * boss and mission panels up (campaign and raids, row layout), `panelLeft`
 * is where their right-hand column starts: a framed player's figure stays
 * left of it. It is not a band: only a lone player is framed then, in the
 * middle, which the column never reaches (GameHUD.styles HudRight).
 */
export type ScreenInsets = { top: number; bottom: number; side: number; panelLeft?: number };

/** HUD that only some matches draw. */
export type HudExtras = {
  /**
   * Online: the match bar (room, seat, link, round trip, Leave) on the
   * bottom edge. The one-line strip stands over it, and short screens stand
   * the cards in the side columns, as with touch controls.
   */
  matchBar?: boolean;
  /**
   * Campaign and raids: the boss and mission panels in the right-hand
   * column, or on phones and short screens their one-line strip.
   */
  sidePanels?: boolean;
  /**
   * How many player cards the HUD shows, one per player. Phones fit one or
   * two in one row; three in one row of narrow cards, which wrap to more
   * lines; four in two rows (GameHUD.styles PlayerCards). Unset: one row.
   */
  seats?: number;
};

/**
 * The HUD bands as screen fractions, from the rectangles measured in
 * Chromium at 80, 100 and 125% HUD (z = hudZoom, which also carries the
 * viewport factor). Card heights are in HUD px, so they scale with z:
 * - row: cards 80z tall with win pips. In the top row (cardsInTopRow) from
 *   12z, beside the strip: 12-92 px at 1366x768; a lone card's Dojo room
 *   or daily goal band beside it ends at 104z. Otherwise in a second row
 *   from max(78z, 84) px: 84-164 px at 1366x768, 110-220 px at 1920x1080.
 * - phone: mini cards from the same top, 99z tall; a CPU badge or the
 *   numbers wrap at a HUD size over 100%, up to 134z. Three or four
 *   players take more (PHONE_THREE_CARD_PX below).
 *   The bottom edge keeps a 43z one-line strip (the campaign objective, or
 *   the sudden-death banner) 12z above the edge.
 * - short: match bar (12z + 57z) and Pause (8-52 px) on top; cards 80z
 *   tall, 12z from the bottom: 298-378 px on an 844x390 screen.
 *
 * With touch controls up (`device.touch`, input/touchLayout) the bands make
 * room for them as well:
 * - portrait: a bottom band as tall as the controls; on phones the one-line
 *   strip moves up onto it (GameHUD.styles), so it stacks on top.
 * - landscape: the controls fill both bottom corners, so the side bands
 *   take their width. Short screens move the cards up beside the match bar,
 *   P1 (and P3, or the mission line) over the pad and P2 over the bomb
 *   cluster, so the side bands take the wider of a card and the controls,
 *   and the top band shrinks to the match bar.
 * The safe-area insets (notches, the home indicator) add to every band:
 * the HUD and the controls are inset by them.
 */
const ROW_CARD_PX = 80;
const PHONE_CARD_PX = 99;
const PHONE_WRAPPED_CARD_PX = 134;
/**
 * More players on a phone, measured the same way on 412x915 and 360x780.
 * Three narrow cards share the row and their text wraps to more lines: they
 * end 202 px down at 100% (118 HUD px tall) and 286 px at 125% (151, with a
 * CPU badge). Four stand in two rows of two, 8 HUD px apart: 96 HUD px each
 * at 100% (to 284 px; the band keeps the one-row 99), and at 125% up to 115
 * (to 396 px on 360 px wide). Four seats are online only, so no CPU badge
 * widens them. Two rows may take more of the height than one: 0.51 of a
 * 360x780 phone at 125%.
 */
const PHONE_THREE_CARD_PX = 118;
const PHONE_THREE_WRAPPED_CARD_PX = 151;
const PHONE_TWO_ROWS_WRAPPED_CARD_PX = 116;
const PHONE_ROW_GAP_PX = 8;
const PHONE_TWO_ROWS_CAP = 0.6;
const PHONE_LINE_PX = 43;
const SHORT_STRIP_PX = 69;
const EDGE_PX = 12;
const AIR_PX = 8;
/**
 * The compact touch HUD (compactHud; GameHUD.styles Compact*): 8 px from
 * the top, the pause button 44 px and unzoomed, chips 32 HUD px tall. On
 * portrait phones the chips' row starts 64 px down, under the pause button.
 */
const EDGE_TOP_PX = 8;
const PAUSE_PX = 44;
const CHIP_PX = 32;
const CHIP_ROW_TOP_PX = 64;

/** Player card width at 100% HUD (GameHUD.styles PlayerCardPaper): narrower up to 900 px. */
const CARD_WIDTH_PX = 248;
const NARROW_CARD_WIDTH_PX = 206;
/** The furthest a band may reach into the screen with touch controls up. */
const TOUCH_BAND_CAP = 0.45;

/**
 * The online match bar (OnlineScreen.styles MatchNetworkBar), measured in
 * Chromium with its round trip readout: not zoomed with the HUD, 58 px tall
 * round its 40 px Leave button, 62 px with touch (44 px buttons), 12 px up
 * from the bottom edge. With touch controls in portrait it stands 8 px above
 * them and the safe area. A band across the whole width: it is centred and
 * up to 312 px wide, wider than the middle a phone leaves free.
 */
const MATCH_BAR_PX = 58;
const TOUCH_MATCH_BAR_PX = 62;
/**
 * Online, the one-line strip (GameHUD.styles BOTTOM_LINE) stands this far up
 * from the safe area and the touch band, over the match bar: on phones, and
 * on short screens in campaigns and raids, where the cards leave it the
 * middle of the bottom edge.
 */
const LINE_OVER_BAR_PX = 80;

/**
 * The boss and mission panels' column (GameHUD.styles HudRight): 12 HUD px
 * from the right edge, min(300 px, half the HUD less 80 px) wide in HUD px.
 */
const PANEL_WIDTH_PX = 300;
const PANEL_CLEAR_OF_MIDDLE_PX = 80;

/**
 * The top row of the desktop HUD, in HUD px: the match strip (GameHUD.styles
 * MissionStrip) centred, 300 wide, or a Dojo room's or the daily's goal
 * band (DojoGoalBand.styles), 460 wide and 92 tall from 12; the cards 8
 * apart. Pause stands in the corner, not zoomed: 8 + 44 + 8 px. With touch
 * controls up the row also keeps the chase camera's Behind button's slot
 * left of it (input/touchLayout slots.recenter): another 44 + 8.
 */
const STRIP_WIDTH_PX = 300;
const GOAL_BAND_WIDTH_PX = 460;
const GOAL_BAND_BOTTOM_PX = 104;
const CARD_GAP_PX = 8;
const CORNER_PX = 60;
const TOUCH_CORNER_PX = 112;

/**
 * Whether the row layout stands every player card in the top row, beside
 * the strip, so the arena gets the second row's height back: P1 (and P3)
 * left of the strip, P2 (and P4) right of it, clear of Pause, or of the
 * boss and mission panels' column in campaigns and raids. Otherwise the
 * cards stand in a row under the strip and Pause. GameHUD and hudBands both
 * ask this, so the HUD and the camera agree. One seat may be a Training
 * Dojo room or the daily, whose wider goal band takes the strip's place.
 */
export function cardsInTopRow(
  hudScale: number,
  width: number,
  height: number,
  touch: boolean,
  extras: HudExtras = {},
  safe: SafeArea = NO_SAFE_AREA
): boolean {
  if (hudLayout(width, height) !== 'row') return false;
  const zoom = hudZoom(hudScale, width, height);
  const hud = Math.max(width - safe.left - safe.right, 1) / zoom;
  const card = width <= 900 ? NARROW_CARD_WIDTH_PX : CARD_WIDTH_PX;
  const seats = extras.seats ?? 2;
  const leftCards = seats >= 3 ? 2 : 1;
  const rightCards = Math.max(0, seats - leftCards);
  const span = (cards: number) => cards * card + (cards - 1) * CARD_GAP_PX;
  const middle = (seats <= 1 ? GOAL_BAND_WIDTH_PX : STRIP_WIDTH_PX) / 2;
  let end = hud - (touch ? TOUCH_CORNER_PX : CORNER_PX) / zoom;
  if (extras.sidePanels) {
    const panel = Math.min(PANEL_WIDTH_PX, hud / 2 - PANEL_CLEAR_OF_MIDDLE_PX);
    end = Math.min(end, hud - 2 * EDGE_PX - panel);
  }
  const leftFits = EDGE_PX + span(leftCards) + CARD_GAP_PX <= hud / 2 - middle;
  const rightFits = rightCards === 0
    || end - span(rightCards) - CARD_GAP_PX >= hud / 2 + middle;
  return leftFits && rightFits;
}

function belowControls(zoom: number): number {
  return Math.max(78 * zoom, 84);
}

function hudBands(
  hudScale: number,
  width: number,
  height: number,
  device: HudDevice,
  extras: HudExtras
): ScreenInsets {
  const zoom = hudZoom(hudScale, width, height);
  const h = Math.max(height, 1);
  const w = Math.max(width, 1);
  const layout = hudLayout(width, height);
  const { safe } = device;
  const touch = device.touch ? touchBands(device.touch, touchOrientation(width, height)) : null;
  // The notch side: the HUD is inset by the wider of the two.
  const safeSidePx = Math.max(safe.left, safe.right);
  // Touch side bands (landscape): the controls plus air, from the safe edge.
  const touchSidePx = touch && touch.side > 0 ? touch.side + AIR_PX : 0;
  const side = Math.min(TOUCH_BAND_CAP, Math.max(0.03, (safeSidePx + touchSidePx) / w));
  const compact = compactHud(width, height, Boolean(touch));
  if (compact) {
    // The pause button (44 px, never zoomed) sets the first row's height
    // until a chip zoomed past it is taller.
    const rowPx = EDGE_TOP_PX + Math.max(PAUSE_PX, CHIP_PX * zoom);
    const chipsPx = compact === 'portrait' ? CHIP_ROW_TOP_PX + CHIP_PX * zoom : rowPx;
    const top = Math.min(0.3, (safe.top + chipsPx + AIR_PX) / h);
    if (compact === 'portrait') {
      // The one-line strip (campaign objective, sudden death) on top of the controls.
      const linePx = safe.bottom + (touch?.bottom ?? 0) + (EDGE_PX + PHONE_LINE_PX) * zoom + AIR_PX;
      return { top, bottom: Math.min(TOUCH_BAND_CAP, linePx / h), side };
    }
    // Landscape: the thumbs own both side columns; a campaign's or raid's
    // line stands on the bottom edge between them.
    const linePx = extras.sidePanels ? (EDGE_PX + PHONE_LINE_PX) * zoom + AIR_PX : EDGE_PX;
    return { top, bottom: Math.max(0.03, (safe.bottom + linePx) / h), side };
  }
  if (layout === 'phone') {
    // Cards wrap only above 100%; interpolate to the measured 125% worst case.
    const wrap = Math.max(0, Math.min(1, (zoom - 1) / 0.25));
    const seats = extras.seats ?? 0;
    const cardPx = PHONE_CARD_PX + wrap * (PHONE_WRAPPED_CARD_PX - PHONE_CARD_PX);
    let cardsPx = cardPx;
    if (seats === 3) {
      cardsPx = PHONE_THREE_CARD_PX + wrap * (PHONE_THREE_WRAPPED_CARD_PX - PHONE_THREE_CARD_PX);
    } else if (seats >= 4) {
      const rowPx = PHONE_CARD_PX + wrap * (PHONE_TWO_ROWS_WRAPPED_CARD_PX - PHONE_CARD_PX);
      cardsPx = 2 * rowPx + PHONE_ROW_GAP_PX;
    }
    const cardsBottomPx = safe.top + belowControls(zoom) + cardsPx * zoom + AIR_PX;
    // The one-line strip sits on top of a touch bottom band.
    const linePx = safe.bottom + (touch?.bottom ?? 0) + (EDGE_PX + PHONE_LINE_PX) * zoom + AIR_PX;
    return {
      top: Math.min(seats >= 4 ? PHONE_TWO_ROWS_CAP : 0.45, cardsBottomPx / h),
      bottom: Math.min(touch ? TOUCH_BAND_CAP : 0.2, linePx / h),
      side,
    };
  }
  if (layout === 'short') {
    const topPx = safe.top + Math.max(SHORT_STRIP_PX * zoom, EDGE_TOP_PX + PAUSE_PX) + AIR_PX;
    if (touch || extras.matchBar) {
      // The cards stand in the side columns, over the controls, and online
      // beside the match bar.
      const cardPx = (width <= 900 ? NARROW_CARD_WIDTH_PX : CARD_WIDTH_PX) * zoom;
      const columnPx = safeSidePx + Math.max(EDGE_PX + cardPx, touch?.side ?? 0) + AIR_PX;
      return {
        top: Math.min(0.3, topPx / h),
        bottom: Math.max(0.03, (safe.bottom + EDGE_PX) / h),
        side: Math.min(TOUCH_BAND_CAP, columnPx / w),
      };
    }
    const cardsTopPx = safe.bottom + (EDGE_PX + ROW_CARD_PX) * zoom + AIR_PX;
    return { top: Math.min(0.3, topPx / h), bottom: Math.min(0.3, cardsTopPx / h), side };
  }
  const touchBottomPx = touch && touch.bottom > 0 ? touch.bottom + AIR_PX : 0;
  if (cardsInTopRow(hudScale, width, height, Boolean(touch), extras, safe)) {
    const rowPx = (extras.seats ?? 2) <= 1
      ? Math.max(EDGE_PX + ROW_CARD_PX, GOAL_BAND_BOTTOM_PX)
      : EDGE_PX + ROW_CARD_PX;
    return {
      top: Math.min(0.45, (safe.top + rowPx * zoom + AIR_PX) / h),
      bottom: Math.min(TOUCH_BAND_CAP, Math.max(0.03, (safe.bottom + touchBottomPx) / h)),
      side,
    };
  }
  const cardsBottomPx = safe.top + belowControls(zoom) + ROW_CARD_PX * zoom + AIR_PX;
  return {
    top: Math.min(0.45, Math.max(0.18, cardsBottomPx / h)),
    bottom: Math.min(TOUCH_BAND_CAP, Math.max(0.03, (safe.bottom + touchBottomPx) / h)),
    side,
  };
}

/**
 * The HUD bands, plus what only some matches draw (`extras`): the online
 * match bar widens the bottom band, and the side panels set `panelLeft`.
 */
export function hudInsets(
  hudScale: number,
  width: number,
  height: number,
  device: HudDevice = NO_HUD_DEVICE,
  extras: HudExtras = {}
): ScreenInsets {
  const bands = hudBands(hudScale, width, height, device, extras);
  const h = Math.max(height, 1);
  const w = Math.max(width, 1);
  const { safe } = device;
  const insets: ScreenInsets = { ...bands };
  // A phone played by touch stands the match bar in the top-right corner
  // (OnlineScreen.styles MatchNetworkBar), inside the top band; a raid's
  // line keeps its place, as a campaign's does (hudBands).
  if (extras.matchBar && !compactHud(width, height, Boolean(device.touch))) {
    const touch = device.touch ? touchBands(device.touch, touchOrientation(width, height)) : null;
    const barBottomPx = touch && touch.bottom > 0 ? safe.bottom + touch.bottom + AIR_PX : EDGE_PX;
    const barTopPx = barBottomPx + (touch ? TOUCH_MATCH_BAR_PX : MATCH_BAR_PX);
    let clearPx = barTopPx + AIR_PX;
    const layout = hudLayout(width, height);
    // The one-line strip over the bar: on phones, and in campaigns and raids
    // on short screens.
    if (layout === 'phone' || (layout === 'short' && extras.sidePanels)) {
      const zoom = hudZoom(hudScale, width, height);
      const lineBottomPx = safe.bottom + (touch?.bottom ?? 0) + LINE_OVER_BAR_PX;
      clearPx = Math.max(clearPx, lineBottomPx + PHONE_LINE_PX * zoom + AIR_PX);
    }
    insets.bottom = Math.max(bands.bottom, Math.min(TOUCH_BAND_CAP, clearPx / h));
  }
  if (extras.sidePanels && hudLayout(width, height) === 'row') {
    const zoom = hudZoom(hudScale, width, height);
    const panelPx = Math.min(
      PANEL_WIDTH_PX * zoom,
      (w - safe.left - safe.right) / 2 - PANEL_CLEAR_OF_MIDDLE_PX * zoom
    );
    insets.panelLeft = (w - safe.right - EDGE_PX * zoom - panelPx - AIR_PX) / w;
  }
  return insets;
}

/** Screen y (0 top, 1 bottom) of a point `dz` cells toward the camera, `h` up from the aim. */
export function screenY(scale: number, dz: number, h: number): number {
  const up = BACK * h - DOWN * dz;
  const depth = DISTANCE * scale - DOWN * h - BACK * dz;
  return 0.5 * (1 - up / (depth * TAN_HALF_FOV));
}

/** Screen x (0 left, 1 right) of a point `dx` cells right and `dz` toward the camera. */
export function screenX(scale: number, dx: number, dz: number, h: number, aspect: number): number {
  const depth = DISTANCE * scale - DOWN * h - BACK * dz;
  return 0.5 * (1 + dx / (depth * TAN_HALF_FOV * aspect));
}

/**
 * How far (cells, negative = up the map) to move the aim point off the box
 * centre so the box clears the HUD bands. Zero when it already does: a lone
 * player stays centred. Under the top band it moves the box down; under a
 * bottom band only (short screens) it moves the box up, never past the top.
 */
export function groupShift(
  scale: number,
  halfWidth: number,
  halfDepth: number,
  insets: ScreenInsets
): number {
  const topDz = -halfDepth - FRAME_MARGIN.top;
  const bottomDz = halfDepth + FRAME_MARGIN.bottom;
  if (screenY(scale, topDz, FRAME_MARGIN.head) < insets.top) {
    // screenY grows with dz, so bisect the shift that puts the top edge on the inset.
    let low = -halfDepth - 12;
    let high = 0;
    for (let step = 0; step < 24; step += 1) {
      const mid = (low + high) / 2;
      if (screenY(scale, topDz - mid, FRAME_MARGIN.head) < insets.top) high = mid;
      else low = mid;
    }
    return low;
  }
  if (screenY(scale, bottomDz, 0) <= 1 - insets.bottom) return 0;
  // The shift that lifts the bottom edge onto the bottom inset...
  let low = 0;
  let high = bottomDz;
  for (let step = 0; step < 24; step += 1) {
    const mid = (low + high) / 2;
    if (screenY(scale, bottomDz - mid, 0) > 1 - insets.bottom) low = mid;
    else high = mid;
  }
  const lift = high;
  if (screenY(scale, topDz - lift, FRAME_MARGIN.head) >= insets.top) return lift;
  // ...or as far as the top edge allows, when the box is taller than the gap.
  low = 0;
  high = lift;
  for (let step = 0; step < 24; step += 1) {
    const mid = (low + high) / 2;
    if (screenY(scale, topDz - mid, FRAME_MARGIN.head) < insets.top) high = mid;
    else low = mid;
  }
  return low;
}

export function groupFits(
  scale: number,
  halfWidth: number,
  halfDepth: number,
  aspect: number,
  insets: ScreenInsets
): boolean {
  const shift = groupShift(scale, halfWidth, halfDepth, insets);
  const topDz = -halfDepth - FRAME_MARGIN.top - shift;
  const bottomDz = halfDepth + FRAME_MARGIN.bottom - shift;
  const side = Math.max(halfWidth, MIN_HALF_WIDTH) + FRAME_MARGIN.side;
  // Rows nearer the camera spread wider, so the bottom corners bound the width.
  return screenY(scale, topDz, FRAME_MARGIN.head) >= insets.top - 1e-4
    && screenY(scale, bottomDz, 0) <= 1 - insets.bottom
    && screenX(scale, -side, bottomDz, 0, aspect) >= insets.side
    && screenX(scale, -side, topDz, FRAME_MARGIN.head, aspect) >= insets.side;
}

/**
 * The smallest camera scale in [MIN_FRAMING, maxFraming] that fits a box of
 * players `halfWidth` x `halfDepth` cells (from its centre) into the screen
 * outside the HUD insets. `maxFraming` when nothing in range fits.
 */
export function framingScaleFor(
  halfWidth: number,
  halfDepth: number,
  aspect: number,
  insets: ScreenInsets,
  maxFraming = MAX_FRAMING
): number {
  if (groupFits(MIN_FRAMING, halfWidth, halfDepth, aspect, insets)) return MIN_FRAMING;
  if (!groupFits(maxFraming, halfWidth, halfDepth, aspect, insets)) return maxFraming;
  let low = MIN_FRAMING;
  let high = maxFraming;
  for (let step = 0; step < 16; step += 1) {
    const mid = (low + high) / 2;
    if (groupFits(mid, halfWidth, halfDepth, aspect, insets)) high = mid;
    else low = mid;
  }
  return high;
}

/**
 * How far this screen may zoom out: far enough for the widest spread the
 * engine allows, so nobody is ever framed off screen, and never less than
 * the desktop cap. A portrait phone needs about twice the desktop's reach.
 */
export function maxFramingFor(aspect: number, insets: ScreenInsets): number {
  const widest = framingScaleFor(
    WIDEST_SPREAD.halfWidth,
    WIDEST_SPREAD.halfDepth,
    aspect,
    insets,
    FAR_FRAMING
  );
  return Math.max(MAX_FRAMING, widest);
}

/** The cells a framed group spans, from its left/top player to its right/bottom one. */
export type GroupBounds = { minX: number; maxX: number; minY: number; maxY: number };

/** Where the camera aims (x across, z down the map, in cells or world units) and its zoom. */
export type CameraAim = { x: number; z: number; scale: number };

/** A player's figure: their cell, and FRAME_MARGIN.head up for the "P1" tag. */
export const FIGURE_HALF_WIDTH = 0.5;

/** Whether every player in `group` stands left of the side panels' column. */
function clearOfPanels(aim: CameraAim, group: GroupBounds, aspect: number, panelLeft: number) {
  const right = group.maxX - aim.x + FIGURE_HALF_WIDTH;
  return [group.minY - FIGURE_HALF_WIDTH, group.maxY + FIGURE_HALF_WIDTH].every((y) => (
    [0, FRAME_MARGIN.head].every((h) => (
      screenX(aim.scale, right, y - aim.z, h, aspect) <= panelLeft + 1e-4
    ))
  ));
}

/**
 * Every player in `group`, with FRAME_MARGIN round them, is clear of the HUD
 * bands, and their figures are clear of the side panels.
 */
export function marginInView(
  aim: CameraAim,
  group: GroupBounds,
  aspect: number,
  insets: ScreenInsets
): boolean {
  const { scale } = aim;
  const topDz = group.minY - aim.z - FRAME_MARGIN.top;
  const bottomDz = group.maxY - aim.z + FRAME_MARGIN.bottom;
  const left = group.minX - aim.x - FRAME_MARGIN.side;
  const right = group.maxX - aim.x + FRAME_MARGIN.side;
  const slack = 1e-4;
  if (insets.panelLeft !== undefined && !clearOfPanels(aim, group, aspect, insets.panelLeft)) {
    return false;
  }
  return screenY(scale, topDz, FRAME_MARGIN.head) >= insets.top - slack
    && screenY(scale, bottomDz, 0) <= 1 - insets.bottom + slack
    && screenX(scale, left, bottomDz, 0, aspect) >= insets.side - slack
    && screenX(scale, left, topDz, FRAME_MARGIN.head, aspect) >= insets.side - slack
    && screenX(scale, right, bottomDz, 0, aspect) <= 1 - insets.side + slack
    && screenX(scale, right, topDz, FRAME_MARGIN.head, aspect) <= 1 - insets.side + slack;
}

/**
 * The camera eases toward its target, so players running apart at full
 * speed outrun it by about speed / follow rate: 0.6-1.1 cells, most of
 * FRAME_MARGIN, and on phones enough to slide a character under the HUD or
 * the touch controls. This keeps every player in `group` and their margin
 * on screen every frame, clear of the bands and the side panels
 * (marginInView). It zooms the eased `pose` out as far as needed, up to
 * `maxFraming`; only when even that is not enough does it move the aim
 * toward `target` (which fits at its own zoom), as little as needed. A
 * group wider than this screen can ever show is centred at `maxFraming`.
 */
export function keepInView(
  pose: CameraAim,
  target: CameraAim,
  group: GroupBounds,
  aspect: number,
  insets: ScreenInsets,
  maxFraming: number
): CameraAim {
  const fits = (aim: CameraAim) => marginInView(aim, group, aspect, insets);
  if (fits(pose)) return pose;
  const widest = Math.max(pose.scale, maxFraming);
  let low = 0;
  let high = 1;
  if (fits({ ...pose, scale: widest })) {
    low = pose.scale;
    high = widest;
    for (let step = 0; step < 20; step += 1) {
      const mid = (low + high) / 2;
      if (fits({ ...pose, scale: mid })) high = mid;
      else low = mid;
    }
    return { ...pose, scale: high };
  }
  const toward = (t: number): CameraAim => ({
    x: pose.x + (target.x - pose.x) * t,
    z: pose.z + (target.z - pose.z) * t,
    scale: widest,
  });
  if (!fits(toward(1))) return toward(1);
  for (let step = 0; step < 20; step += 1) {
    const mid = (low + high) / 2;
    if (fits(toward(mid))) high = mid;
    else low = mid;
  }
  return toward(high);
}

/** A player as the camera sees them: where they are drawn, and whether they are in play. */
export type FramedPlayer = { x: number; y: number; alive: boolean };

export function groupBounds(players: readonly FramedPlayer[]): GroupBounds {
  const bounds = {
    minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity,
  };
  players.forEach((player) => {
    bounds.minX = Math.min(bounds.minX, player.x);
    bounds.maxX = Math.max(bounds.maxX, player.x);
    bounds.minY = Math.min(bounds.minY, player.y);
    bounds.maxY = Math.max(bounds.maxY, player.y);
  });
  return bounds;
}

/**
 * Who the camera frames. On a shared screen (`ownSeat` null): every player
 * still in play, or everyone once nobody is. Online each browser has its own
 * screen and the engine no longer keeps players together, so it follows its
 * own seat; while that player is down it watches the others if `fits` says
 * this screen can hold them, else the one nearest to where it fell.
 */
export function framedPlayers<T extends FramedPlayer>(
  players: readonly T[],
  ownSeat: number | null,
  fits: (group: readonly T[]) => boolean
): readonly T[] {
  const inPlay = players.filter((player) => player.alive);
  const own = ownSeat === null ? undefined : players[ownSeat];
  if (!own) return inPlay.length > 0 ? inPlay : players;
  if (own.alive || inPlay.length === 0) return [own];
  if (fits(inPlay)) return inPlay;
  const distance = (player: T) => Math.hypot(player.x - own.x, player.y - own.y);
  return [inPlay.reduce((nearest, player) => (
    distance(player) < distance(nearest) ? player : nearest
  ))];
}
