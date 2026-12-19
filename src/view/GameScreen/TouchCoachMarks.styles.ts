import styled from '@emotion/styled';
import {
  PRESSED, radius, space, textStyles, transition,
} from '../../theme/tokens';

// The first touch match's coach marks: a scrim over the paused arena, a
// numbered ring on each control, and one card that says what each number
// does. Above the touch controls (18), the top controls (20) and the pause
// menu (21), which is not up while they show.
export const TipsScrim = styled.div({
  position: 'absolute',
  inset: 0,
  zIndex: 22,
  background: 'rgba(18,13,11,0.62)',
  pointerEvents: 'auto',
  touchAction: 'none',
  color: 'var(--anime-ink)',
});

// The touch controls' own box (TouchLayer), so the rings land on them.
export const TipsBox = styled.div({
  position: 'absolute',
  top: 'env(safe-area-inset-top, 0px)',
  right: 'env(safe-area-inset-right, 0px)',
  bottom: 'env(safe-area-inset-bottom, 0px)',
  left: 'env(safe-area-inset-left, 0px)',
  pointerEvents: 'none',
});

export const TipRing = styled.div({
  position: 'absolute',
  boxSizing: 'border-box',
  borderRadius: radius.full,
  border: '3px solid var(--anime-mustard)',
  boxShadow: '0 0 0 3px var(--anime-ink)',
  '&[data-square]': {
    borderRadius: radius.sm,
  },
});

export const TipNumber = styled.span({
  ...textStyles.buttonSm,
  position: 'absolute',
  top: -space[75],
  left: -space[75],
  width: 28,
  height: 28,
  display: 'grid',
  placeItems: 'center',
  borderRadius: radius.full,
  border: '2px solid var(--anime-ink)',
  color: 'var(--anime-ink)',
  background: 'var(--anime-mustard)',
});

export const TipsCard = styled.section({
  position: 'absolute',
  left: '50%',
  top: '50%',
  transform: 'translate(-50%, -50%)',
  width: 'min(340px, calc(100% - 32px))',
  display: 'grid',
  gap: space[100],
  padding: space[200],
  borderRadius: radius.sm,
  background: 'rgba(255,248,231,0.97)',
  border: '2px solid var(--anime-ink)',
  boxShadow: '4px 4px 0 var(--anime-orange)',
  '& h2': {
    ...textStyles.buttonMd,
    margin: 0,
    color: 'var(--anime-teal)',
  },
});

export const TipsList = styled.ol({
  ...textStyles.body6,
  display: 'grid',
  gap: space[75],
  margin: 0,
  padding: 0,
  listStyle: 'none',
  '& li': {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    alignItems: 'start',
    gap: space[75],
  },
  '& li > span:first-of-type': {
    ...textStyles.buttonXsm,
    width: 24,
    height: 24,
    display: 'grid',
    placeItems: 'center',
    borderRadius: radius.full,
    border: '2px solid var(--anime-ink)',
    background: 'var(--anime-mustard)',
  },
  '& strong': {
    fontWeight: textStyles.body4.fontWeight,
  },
});

export const TipsDone = styled.button({
  ...textStyles.buttonMd,
  justifySelf: 'end',
  minWidth: 120,
  minHeight: 44,
  padding: `${space[75]}px ${space[200]}px`,
  border: '2px solid var(--anime-ink)',
  borderRadius: radius.none,
  color: 'var(--anime-paper-light)',
  background: 'var(--anime-ink)',
  cursor: 'pointer',
  touchAction: 'manipulation',
  transition: transition(['transform'], ['background-color', 'color']),
  '&:hover': { color: 'var(--anime-ink)', background: 'var(--anime-mustard)' },
  '&:active': PRESSED,
  '&:focus-visible': { outline: 'var(--focus-ring)', outlineOffset: 2 },
});
