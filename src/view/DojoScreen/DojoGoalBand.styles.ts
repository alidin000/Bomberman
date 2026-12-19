import styled from '@emotion/styled';
import { space, textStyles } from '../../theme/tokens';

// The goal line sits where the HUD already keeps players out (hudInsets in
// scene/cameraFraming), so it needs no band of its own:
// - row: the match strip's place, top centre, inside the top band;
// - phone: the one-line strip on the bottom edge;
// - short: one line at the bottom right beside the player card, like the
//   campaign line, inside the bottom band the cards hold.
// Positions are in HUD units: the root is zoomed like HudRoot. The corner
// clearance is Pause and, with touch controls up, the chase camera's Behind
// slot left of it (8 + 44 + 8 + 44 + 8 px, not zoomed).
const CONTROLS_CLEARANCE = '112px / var(--hud-zoom, 1)';
const PHONE = '@media (max-width: 640px)';
const SHORT = '@media (max-height: 560px) and (min-width: 641px)';
// Both small layouts show the goal as one line.
const ONE_LINE = '@media (max-width: 640px), (max-height: 560px)';
// A phone played by touch (scene/cameraFraming compactHud): the thumbs own
// the bottom edge, so the line moves into the HUD's top row, which the
// camera already keeps players out of. Upright it takes the clock's place
// left of the pause button and the recenter slot (8 + 44 + 8 + 44 + 8 px);
// on its side, the middle of the row between P1's chip and those buttons.
const TOUCH = 'html[data-touch="on"] &';
const COMPACT_UPRIGHT = '@media (max-width: 640px) and (orientation: portrait)';
const COMPACT_SIDEWAYS = '@media (max-width: 640px) and (orientation: landscape), '
  + '(max-height: 560px) and (orientation: landscape)';
const IN_SCREEN = (px: number, inset: string) => (
  `calc((${px}px + env(safe-area-inset-${inset}, 0px)) / var(--hud-zoom, 1))`
);
// design-system: allow keeps the centred line clear of P1's chip and the buttons
const SIDEWAYS_WIDTH = 'min(380px, 100% - 352px)';

export const DojoBandRoot = styled('div', {
  shouldForwardProp: (prop) => prop !== 'hudZoom',
})<{ hudZoom: number }>(({ hudZoom }) => ({
  position: 'absolute',
  inset: 0,
  zIndex: 10,
  pointerEvents: 'none',
  zoom: hudZoom,
  '--hud-zoom': String(hudZoom),
  '& .visually-hidden': {
    position: 'absolute',
    width: 1,
    height: 1,
    margin: 0,
    overflow: 'hidden',
    clip: 'rect(0 0 0 0)',
    whiteSpace: 'nowrap',
  },
}));

export const DojoBand = styled('section')({
  position: 'absolute',
  top: 12,
  // design-system: allow centres the 460 px band clear of Pause
  left: `max(12px, min(50% - 230px, 100% - 460px - ${CONTROLS_CLEARANCE}))`,
  width: `min(460px, 100% - 24px - ${CONTROLS_CLEARANCE})`,
  boxSizing: 'border-box',
  display: 'grid',
  gap: 4,
  padding: '8px 12px',
  color: 'var(--anime-ink)',
  background: 'rgba(255, 248, 231, 0.96)',
  // Framed all round; the ink room tag leads it in mustard.
  border: '2px solid var(--anime-ink)',
  boxShadow: '3px 3px 0 var(--anime-ink)',
  [PHONE]: {
    top: 'auto',
    bottom: 12,
    left: 12,
    right: 12,
    width: 'auto',
    minHeight: 40,
    padding: '4px 8px',
    gap: 0,
    alignContent: 'center',
  },
  [SHORT]: {
    top: 'auto',
    bottom: 12,
    left: 'auto',
    right: 12,
    width: 'min(380px, 100% - 260px)',
    minHeight: 40,
    padding: '4px 8px',
    gap: 0,
    alignContent: 'center',
  },
  // As wide as the goal's one line, up to the room the row leaves it: a
  // short goal leaves the rest of the row to the arena.
  [COMPACT_UPRIGHT]: {
    [TOUCH]: {
      top: IN_SCREEN(space[75], 'top'),
      bottom: 'auto',
      left: IN_SCREEN(space[75], 'left'),
      right: 'auto',
      width: 'max-content',
      // The row left of Pause and the recenter slot, as the band stood.
      maxWidth: `calc(100% - ${IN_SCREEN(space[75], 'left')} - ${IN_SCREEN(space[700] + space[600], 'right')})`,
      height: 'calc(44px / var(--hud-zoom, 1))',
      minHeight: 0,
    },
  },
  [COMPACT_SIDEWAYS]: {
    [TOUCH]: {
      top: IN_SCREEN(space[75], 'top'),
      bottom: 'auto',
      left: '50%',
      right: 'auto',
      width: 'max-content',
      maxWidth: SIDEWAYS_WIDTH,
      height: 'calc(44px / var(--hud-zoom, 1))',
      minHeight: 0,
      transform: 'translateX(-50%)',
    },
  },
});

export const DojoBandHeader = styled('div')({
  display: 'flex',
  alignItems: 'baseline',
  gap: 8,
  minWidth: 0,
  '& strong': {
    ...textStyles.caption3,
    padding: '2px 8px',
    color: 'var(--anime-mustard)',
    background: 'var(--anime-ink)',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    whiteSpace: 'nowrap',
  },
  '& span': {
    ...textStyles.caption3,
    overflow: 'hidden',
    color: 'var(--ink-3)',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  [ONE_LINE]: { display: 'none' },
});

export const DojoGoalText = styled('p')({
  ...textStyles.body1,
  margin: 0,
  [ONE_LINE]: { display: 'none' },
});

// Phones: the short goal and its first control in one line.
export const DojoGoalLine = styled('p')({
  ...textStyles.body4,
  display: 'none',
  margin: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  '& kbd': {
    marginLeft: 4,
  },
  [ONE_LINE]: {
    display: 'block',
    // The touch controls have no keys to name; the goal reads alone.
    [TOUCH]: { '& kbd': { display: 'none' } },
  },
});

export const DojoControlRow = styled('ul')({
  display: 'flex',
  flexWrap: 'wrap',
  gap: '4px 12px',
  margin: 0,
  padding: 0,
  listStyle: 'none',
  ...textStyles.caption3,
  '& li': {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
  },
  [ONE_LINE]: { display: 'none' },
});

export const DojoKey = styled('kbd')({
  display: 'inline-block',
  ...textStyles.caption3,
  minWidth: 18,
  padding: '2px 4px',
  color: 'var(--anime-paper-light)',
  background: 'var(--anime-ink)',
  // Square: the band it sits in has square corners.
  borderRadius: 0,
  textAlign: 'center',
  whiteSpace: 'nowrap',
});
