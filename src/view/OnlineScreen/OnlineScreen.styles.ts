import { Box, Button, styled } from '@mui/material';
import {
  PRESSED, space, textStyles, transition,
} from '../../theme/tokens';
import { ONLINE_CORNER_PX } from '../../input/touchLayout';

const NARROW = '@media (max-width: 700px)';
const PHONE = '@media (max-width: 520px)';
// Phones (scene/cameraFraming hudLayout 'phone' or 'short').
const COMPACT = '@media (max-width: 640px), (max-height: 560px)';

// The house backdrop: flat ink night under static speed lines, with the
// lobby itself on an unrolled scroll like every other menu. Buttons on the
// scroll take the theme's ink type; only disabled ones need a paper look.
export const OnlinePage = styled(Box)({
  position: 'relative',
  isolation: 'isolate',
  minHeight: '100dvh',
  color: 'var(--anime-ink)',
  backgroundColor: 'var(--anime-night)',
  padding: `${space[600]}px max(${space[200]}px, env(safe-area-inset-right)) `
    + `${space[600]}px max(${space[200]}px, env(safe-area-inset-left))`,
  [NARROW]: {
    paddingTop: space[300],
    paddingBottom: space[300],
  },
  // Fixed, so the lines hold still while a long lobby scrolls over them.
  '&::before': {
    content: "''",
    position: 'fixed',
    inset: 0,
    zIndex: -1,
    pointerEvents: 'none',
    backgroundImage: 'var(--speed-lines)',
    WebkitMaskImage: 'var(--speed-lines-mask)',
    maskImage: 'var(--speed-lines-mask)',
  },
  // Disabled reads as disabled on paper: a flat tan fill, or a dashed
  // keyline with dim type.
  '& .MuiButton-contained.Mui-disabled': {
    color: 'var(--ink-2)',
    background: '#c9a27a',
    boxShadow: 'none',
  },
  '& .MuiButton-outlined.Mui-disabled': {
    color: 'var(--ink-2)',
    borderColor: 'var(--ink-2)',
    borderStyle: 'dashed',
  },
  // Loading placeholders breathe in ink on paper (index.css draws them for night).
  '& .skeleton': {
    background: 'var(--ink-1)',
  },
});

// The scroll: wooden rods across the top and bottom, paper between, an ink
// keyline and the orange offset frame.
export const OnlineShell = styled(Box)({
  width: 'min(920px, 100%)',
  margin: '0 auto',
  display: 'grid',
  gap: space[300],
  padding: `${space[400]}px ${space[300]}px`,
  color: 'var(--anime-ink)',
  backgroundColor: 'var(--anime-paper-light)',
  backgroundImage: 'var(--scroll-rod), var(--scroll-rod), var(--scroll-paper)',
  backgroundSize: '100% 11px, 100% 11px, auto, 100% 100%',
  backgroundPosition: 'top, bottom, 0 0, 0 0',
  backgroundRepeat: 'no-repeat, no-repeat, repeat, no-repeat',
  border: '3px solid var(--anime-ink)',
  borderRadius: 'var(--radius)',
  boxShadow: 'var(--shadow-frame)',
  [NARROW]: {
    gap: space[200],
    padding: `${space[400]}px ${space[200]}px`,
  },
});

// The screen's Heading 3 on a ragged brush stroke of ink (as every scroll's
// title), its one line, and the way back.
export const OnlineHeader = styled('header')({
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  alignItems: 'flex-start',
  gap: space[200],
  paddingBottom: space[200],
  // design-system: allow a divider under the lobby header
  borderBottom: '1px solid var(--anime-ink)',
  '& h1': {
    ...textStyles.heading3,
    position: 'relative',
    isolation: 'isolate',
    width: 'fit-content',
    margin: 0,
    padding: `${space[75]}px ${space[500]}px`,
    color: 'var(--anime-paper-light)',
    textTransform: 'uppercase',
    letterSpacing: '0.07em',
    textShadow: '2px 2px 0 var(--accent)',
    '&::before': {
      content: "''",
      position: 'absolute',
      inset: 0,
      zIndex: -1,
      background: 'var(--anime-ink)',
      WebkitMaskImage: 'var(--brush-swash)',
      maskImage: 'var(--brush-swash)',
      WebkitMaskSize: '100% 100%',
      maskSize: '100% 100%',
    },
  },
  '& p': {
    ...textStyles.body3,
    margin: `${space[100]}px 0 0`,
    color: 'var(--ink-2)',
    maxWidth: 560,
  },
  [NARROW]: {
    '& h1': {
      fontSize: 'var(--text-3xl)',
      lineHeight: 'var(--leading-3xl)',
      padding: `${space[50]}px ${space[300]}px`,
    },
  },
});

export const SetupGrid = styled(Box)({
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: space[200],
  [NARROW]: { gridTemplateColumns: '1fr' },
});

export const ExperienceGrid = styled(Box)({
  display: 'grid',
  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
  gap: space[100],
  [NARROW]: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
  // Phones: four compact tiles in a row, so Create room stays on screen.
  [PHONE]: { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: space[75] },
});

// A big choice tile: an icon, then its name over one line of help. On
// phones the icon sits over the name and the help is read aloud only. The
// chosen one is the theme's orange fill with its hard ink shadow.
export const ExperienceChoice = styled(Button)({
  minHeight: 78,
  justifyContent: 'flex-start',
  alignItems: 'flex-start',
  padding: `${space[100]}px ${space[200]}px`,
  textAlign: 'left',
  '&.MuiButton-outlined': {
    background: 'var(--anime-paper-light)',
  },
  '&.MuiButton-outlined:hover': {
    background: 'color-mix(in srgb, var(--anime-orange) 16%, var(--anime-paper-light))',
  },
  '& .MuiButton-startIcon': { marginTop: space[25] },
  [PHONE]: {
    minHeight: 64,
    flexDirection: 'column',
    gap: space[50],
    padding: space[75],
    '& .MuiButton-startIcon': { margin: 0 },
  },
});

export const ChoiceCopy = styled('span')({
  display: 'grid',
  gap: space[25],
  minWidth: 0,
});

export const ChoiceHint = styled('span')({
  ...textStyles.caption4,
  letterSpacing: 0,
  textTransform: 'none',
  [PHONE]: {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    clipPath: 'inset(50%)',
    whiteSpace: 'nowrap',
  },
});

// A card on the scroll: paper, an ink keyline and a hard ink offset. Its
// heading sits on an orange brush stroke, as the Mission Deck's sections do.
const paperCard = {
  display: 'grid',
  alignContent: 'start',
  gap: space[200],
  padding: space[300],
  background: 'var(--anime-paper)',
  border: '2px solid var(--anime-ink)',
  boxShadow: 'var(--shadow-2)',
  '& h2': {
    ...textStyles.heading5,
    position: 'relative',
    zIndex: 0,
    width: 'fit-content',
    margin: 0,
    color: 'var(--anime-ink)',
    textTransform: 'uppercase',
    '&::after': {
      content: "''",
      position: 'absolute',
      zIndex: -1,
      left: -space[75],
      right: -space[75],
      bottom: space[25],
      height: '0.5em',
      background: 'var(--anime-orange)',
      WebkitMaskImage: 'var(--brush-swash)',
      maskImage: 'var(--brush-swash)',
      WebkitMaskSize: '100% 100%',
      maskSize: '100% 100%',
      opacity: 0.85,
    },
  },
  '& p': {
    ...textStyles.body6,
    margin: 0,
    color: 'var(--ink-2)',
  },
  [NARROW]: { padding: space[200] },
} as const;

export const OnlinePanel = styled('section')(paperCard);

// A label over its control: Caption 3 in capitals with a little tracking.
// Fields are paper-light wells with an ink keyline.
export const Field = styled('label')({
  ...textStyles.caption3,
  display: 'grid',
  gap: space[75],
  textTransform: 'uppercase',
  letterSpacing: '0.08em',
  color: 'var(--ink-3)',
  '& input': {
    ...textStyles.body3,
    minHeight: 46,
    padding: `${space[75]}px ${space[100]}px`,
    color: 'var(--anime-ink)',
    background: 'var(--anime-paper-light)',
    border: '2px solid var(--anime-ink)',
    borderRadius: 'var(--radius-sm)',
    letterSpacing: '0.06em',
    transition: transition([], ['border-color']),
  },
  '& input:hover': {
    borderColor: 'var(--accent)',
  },
  '& input:focus-visible': {
    outline: 'var(--focus-ring)',
    outlineOffset: 2,
  },
  '& .MuiInputBase-root': {
    ...textStyles.body3,
    minHeight: 46,
    color: 'var(--anime-ink)',
    background: 'var(--anime-paper-light)',
    borderRadius: 'var(--radius-sm)',
    letterSpacing: 0,
  },
  '& .MuiOutlinedInput-root .MuiSelect-select': {
    padding: `${space[75]}px ${space[400]}px ${space[75]}px ${space[100]}px`,
  },
  '& .MuiOutlinedInput-notchedOutline': {
    borderWidth: 2,
    borderColor: 'var(--anime-ink)',
  },
  '& .MuiOutlinedInput-root:hover .MuiOutlinedInput-notchedOutline': {
    borderColor: 'var(--accent)',
  },
  '& .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline': {
    borderWidth: 2,
    borderColor: 'var(--chakra-deep)',
  },
  '& .MuiSvgIcon-root': { color: 'var(--anime-ink)' },
});

// Round counts and raid difficulty: ink on paper; the chosen one filled
// orange inside a heavier ink ring, so it does not rest on colour alone.
export const RoundToggles = styled(Box)({
  '& .MuiToggleButton-root': {
    ...textStyles.buttonSm,
    minHeight: 44,
    padding: `${space[75]}px ${space[100]}px`,
    color: 'var(--anime-ink)',
    borderColor: 'var(--anime-ink)',
    background: 'var(--anime-paper-light)',
    transition: transition(['transform'], ['background-color', 'color', 'box-shadow']),
  },
  '& .MuiToggleButton-root:hover': {
    background: 'color-mix(in srgb, var(--anime-orange) 16%, var(--anime-paper-light))',
  },
  '& .MuiToggleButton-root:active': PRESSED,
  '& .MuiToggleButton-root.Mui-selected': {
    color: 'var(--on-action)',
    background: 'var(--action)',
    boxShadow: 'inset 0 0 0 2px var(--anime-ink)',
  },
  '& .MuiToggleButton-root.Mui-selected:hover': {
    background: 'var(--action-deep)',
  },
  '& .MuiToggleButton-root.Mui-focusVisible': {
    zIndex: 1,
    outline: 'var(--focus-ring)',
    outlineOffset: 2,
  },
});

export const CharacterGrid = styled(Box)({
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  gap: space[75],
});

// The chosen fighter stands out as the theme's contained buttons do: an
// orange fill and a hard ink shadow.
export const CharacterButton = styled(Button, {
  shouldForwardProp: (prop) => prop !== 'chosen',
})<{ chosen: boolean }>(({ chosen }) => ({
  minHeight: 44,
  background: chosen ? 'var(--action)' : 'var(--anime-paper-light)',
  boxShadow: chosen ? 'var(--shadow-1)' : 'none',
  '&&:hover': {
    background: chosen
      ? 'var(--action-deep)'
      : 'color-mix(in srgb, var(--anime-orange) 16%, var(--anime-paper-light))',
  },
}));

// The code, stamped in mustard on an ink plate with the accent's offset.
export const RoomCode = styled('strong')({
  justifySelf: 'start',
  padding: `${space[100]}px ${space[200]}px`,
  fontFamily: 'var(--anime-mono)',
  fontWeight: 600,
  fontSize: 'var(--text-5xl)',
  lineHeight: 1,
  letterSpacing: '.14em',
  color: 'var(--anime-mustard)',
  background: 'var(--anime-ink)',
  boxShadow: '4px 4px 0 var(--accent)',
  [NARROW]: {
    fontSize: 'var(--text-4xl)',
    lineHeight: 'var(--leading-4xl)',
  },
});

// The invite link, shown when it could not be copied: select and copy it.
export const InviteLink = styled('code')({
  ...textStyles.caption2,
  display: 'block',
  padding: `${space[75]}px ${space[100]}px`,
  color: 'var(--anime-ink)',
  background: 'var(--anime-paper-light)',
  border: '2px solid var(--anime-ink)',
  overflowWrap: 'anywhere',
  userSelect: 'all',
});

// Seats, each led by a diamond: filled when taken, an outline when open; an
// open seat's keyline is dashed, like an empty slot in the Mission Deck.
export const PlayerList = styled('ol')({
  listStyle: 'none',
  padding: 0,
  margin: 0,
  display: 'grid',
  gap: space[75],
  '& li': {
    ...textStyles.title4,
    minHeight: 48,
    display: 'flex',
    alignItems: 'center',
    gap: space[100],
    padding: `${space[75]}px ${space[100]}px`,
    color: 'var(--anime-ink)',
    background: 'var(--anime-paper-light)',
    border: '2px solid var(--anime-ink)',
  },
  '& li::before': {
    content: "''",
    flex: '0 0 auto',
    width: 8,
    height: 8,
    background: 'var(--accent)',
    border: '1px solid var(--accent)',
    transform: 'rotate(45deg)',
  },
  '& li[data-open="true"]': {
    color: 'var(--ink-2)',
    background: 'transparent',
    borderStyle: 'dashed',
  },
  '& li[data-open="true"]::before': { background: 'transparent' },
  '& li > span:last-of-type': {
    ...textStyles.caption1,
    marginLeft: 'auto',
    color: 'var(--ink-2)',
  },
});

// What failed and what to do next, inline under the header: a vermilion
// keyline on a faint vermilion wash of the paper.
export const OnlineError = styled('section')({
  display: 'grid',
  gap: space[75],
  justifyItems: 'start',
  padding: space[200],
  color: 'var(--anime-ink)',
  background: 'color-mix(in srgb, var(--anime-vermilion) 10%, var(--anime-paper-light))',
  border: '2px solid var(--anime-vermilion)',
  '& h1, & h2': {
    ...textStyles.heading6,
    margin: 0,
  },
  '& p': {
    ...textStyles.body6,
    margin: 0,
    color: 'var(--ink-3)',
  },
});

export const ErrorActions = styled(Box)({
  display: 'flex',
  flexWrap: 'wrap',
  gap: space[75],
  marginTop: space[50],
});

// While a socket opens: the room's two panels, drawn as skeletons.
export const RoomSkeleton = styled(Box)({
  display: 'grid',
  gap: space[200],
  '& > span': {
    ...textStyles.caption1,
    color: 'var(--ink-3)',
  },
});

export const MatchNetworkBar = styled(Box)({
  ...textStyles.caption4,
  position: 'fixed',
  zIndex: 40,
  bottom: space[100],
  left: '50%',
  transform: 'translateX(-50%)',
  display: 'flex',
  alignItems: 'center',
  gap: space[100],
  maxWidth: 'calc(100vw - 24px)',
  padding: `${space[75]}px ${space[100]}px`,
  borderRadius: 'var(--radius-base)',
  background: 'color-mix(in srgb, var(--anime-ink) 88%, transparent)',
  border: '1px solid color-mix(in srgb, var(--anime-paper-light) 22%, transparent)',
  color: 'var(--anime-paper-light)',
  whiteSpace: 'nowrap',
  '& strong': { fontWeight: 600 },
  'html[data-touch="on"] &': {
    '@media (orientation: portrait)': {
      bottom: 'calc(var(--touch-bottom, 0px) + env(safe-area-inset-bottom, 0px) + 8px)',
    },
    // A phone played by touch (scene/cameraFraming compactHud): the thumbs
    // hold the bottom, so the bar takes the top-right corner, a local
    // match's pause button's place, with the round trip and Leave only
    // (input/touchLayout ONLINE_CORNER_PX wide at most).
    [COMPACT]: {
      top: `calc(${space[75]}px + env(safe-area-inset-top, 0px))`,
      right: `calc(${space[75]}px + env(safe-area-inset-right, 0px))`,
      bottom: 'auto',
      left: 'auto',
      transform: 'none',
      boxSizing: 'border-box',
      height: 44,
      maxWidth: ONLINE_CORNER_PX,
      padding: `0 ${space[75]}px`,
      gap: space[75],
      '& [data-room-detail]': { display: 'none' },
    },
  },
});

export const ConnectionCurtain = styled(Box)({
  position: 'fixed',
  zIndex: 70,
  inset: 0,
  display: 'grid',
  placeItems: 'center',
  padding: space[200],
  textAlign: 'center',
  background: 'color-mix(in srgb, var(--anime-night) 76%, transparent)',
  color: 'var(--anime-paper-light)',
});

// The online result over the arena: a night panel, not the lobby's paper.
export const ResultPanel = styled('section')({
  width: 'min(420px, 100%)',
  display: 'grid',
  alignContent: 'start',
  gap: space[200],
  padding: space[300],
  textAlign: 'center',
  border: '1px solid color-mix(in srgb, var(--anime-paper-light) 22%, transparent)',
  background: 'color-mix(in srgb, var(--anime-night) 88%, var(--anime-paper-light))',
  borderRadius: 'var(--radius-md)',
  '& h2': {
    ...textStyles.heading5,
    margin: 0,
  },
  '& p': {
    ...textStyles.body6,
    margin: 0,
    color: 'var(--anime-paper-muted)',
  },
  '& strong': { ...textStyles.heading6 },
  [NARROW]: { padding: space[200] },
});

export const CompactButton = styled(Button)({
  flexShrink: 0,
  minHeight: 40,
  borderRadius: 'var(--radius-base)',
  whiteSpace: 'nowrap',
});
