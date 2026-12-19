import styled from '@emotion/styled';
import { ButtonBase } from '@mui/material';
import {
  PRESSED, radius, space, textStyles, transition,
} from '../../theme/tokens';

// The replay's controls take the corner the match's top controls use, in
// the same paper box, so the HUD keeps its clearance under them.
export const ReplayControls = styled.div({
  position: 'absolute',
  top: `calc(${space[200]}px + env(safe-area-inset-top, 0px))`,
  right: `calc(${space[200]}px + env(safe-area-inset-right, 0px))`,
  zIndex: 20,
  display: 'grid',
  gap: space[75],
  width: 'min(340px, calc(100vw - 32px))',
  padding: space[75],
  color: 'var(--anime-ink)',
  background: 'rgba(255,248,231,0.94)',
  border: '2px solid var(--anime-ink)',
  borderRadius: radius.sm,
  boxShadow: '4px 4px 0 var(--anime-ink)',
});

export const ReplayStatus = styled.div({
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  gap: space[100],
  '& strong': {
    ...textStyles.caption3,
    color: 'var(--anime-vermilion)',
    letterSpacing: '0.12em',
    textTransform: 'uppercase',
  },
  '& span': {
    ...textStyles.caption3,
    fontVariantNumeric: 'tabular-nums',
  },
});

// How far the replay has played: a filled bar that only scales, so nothing
// moves layout as it fills.
export const ReplayTrack = styled.div({
  position: 'relative',
  height: 6,
  overflow: 'hidden',
  background: 'var(--anime-paper-light)',
  border: '1px solid var(--anime-ink)',
  '& span': {
    position: 'absolute',
    inset: 0,
    background: 'var(--anime-vermilion)',
    transformOrigin: 'left center',
  },
});

export const ReplayButtons = styled.div({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: space[75],
});

// A square key like the match's icon buttons; pressed shows as filled, and
// aria-pressed says so to a screen reader.
export const ReplayKey = styled(ButtonBase)({
  ...textStyles.buttonSm,
  minWidth: 42,
  height: 42,
  padding: `0 ${space[100]}px`,
  color: 'var(--anime-ink)',
  border: '1px solid var(--anime-ink)',
  borderRadius: radius.none,
  background: 'var(--anime-paper-light)',
  transition: transition(['transform'], ['background-color', 'color', 'border-color']),
  '&:active': PRESSED,
  '&.Mui-focusVisible': {
    outline: 'var(--focus-ring)',
    outlineOffset: 2,
  },
  '&:hover, &[aria-pressed="true"]': {
    color: 'var(--on-action)',
    background: 'var(--action)',
  },
  '& svg': {
    fontSize: 'var(--text-xl)',
  },
});

// Back to where the replay was opened: the one wide key, at the end.
export const ReplayExit = styled(ReplayKey)({
  marginLeft: 'auto',
});
