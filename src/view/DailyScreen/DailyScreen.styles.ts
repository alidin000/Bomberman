import styled from '@emotion/styled';
import { textStyles } from '../../theme/tokens';
import { DOJO_BUTTON_RULES } from '../DojoScreen/DojoScreen.styles';

const PHONE = '@media (max-width: 640px)';

// The day's tag: ink with mustard type, like the dojo band's room tag.
const DAY_TAG = {
  ...textStyles.caption3,
  justifySelf: 'start',
  padding: '2px 8px',
  color: 'var(--anime-mustard)',
  background: 'var(--anime-ink)',
  textTransform: 'uppercase' as const,
  letterSpacing: '0.06em',
  whiteSpace: 'nowrap' as const,
};

/** The Mission Deck's card for today's challenge, under the mode's picks. */
export const DailyCard = styled('section')({
  ...DOJO_BUTTON_RULES,
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  alignItems: 'center',
  gap: '4px 16px',
  marginTop: 16,
  padding: '12px 16px',
  background: 'var(--anime-paper)',
  border: '2px solid var(--anime-ink)',
  boxShadow: '4px 4px 0 var(--anime-orange)',
  '& > span': DAY_TAG,
  '& h3': {
    margin: 0,
    fontFamily: 'var(--font-display)',
    fontSize: 'var(--text-xl)',
    lineHeight: 'var(--leading-xl)',
    fontWeight: 400,
    letterSpacing: '0.05em',
  },
  '& p': {
    ...textStyles.body5,
    margin: 0,
    color: 'var(--ink-2)',
  },
  '& > :not(button)': { gridColumn: 1 },
  '& > button': { gridColumn: 2, gridRow: '1 / span 4' },
  [PHONE]: {
    gridTemplateColumns: 'minmax(0, 1fr)',
    '& > button': { gridColumn: 1, gridRow: 'auto', justifySelf: 'start' },
  },
});

export const DailyIntro = styled('p')({
  ...textStyles.body2,
  margin: '0 0 16px',
  padding: '12px 16px',
  color: 'var(--ink-3)',
  background: 'var(--anime-paper)',
  border: '2px solid var(--anime-ink)',
});

export const DailyBrief = styled('section')({
  display: 'grid',
  gap: 8,
  padding: 16,
  background: 'var(--anime-paper)',
  border: '2px solid var(--anime-ink)',
  boxShadow: 'var(--shadow-1)',
  '& > span': DAY_TAG,
  '& h3': {
    margin: 0,
    fontFamily: 'var(--font-display)',
    fontSize: 'var(--text-2xl)',
    lineHeight: 'var(--leading-2xl)',
    fontWeight: 400,
    letterSpacing: '0.05em',
  },
});

// The challenge's facts as term and value pairs, two columns where they fit.
export const DailyFacts = styled('dl')({
  display: 'grid',
  gridTemplateColumns: 'max-content minmax(0, 1fr)',
  gap: '4px 16px',
  margin: 0,
  '& dt': {
    ...textStyles.caption3,
    color: 'var(--ink-3)',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    alignSelf: 'baseline',
  },
  '& dd': {
    ...textStyles.body5,
    margin: 0,
    color: 'var(--anime-ink)',
  },
});

export const DailyBestLine = styled('p')({
  ...textStyles.body4,
  margin: '8px 0 0',
  padding: '8px 12px',
  color: 'var(--anime-ink)',
  background: 'rgba(245,130,31,0.12)',
  border: '2px solid var(--anime-orange)',
});

export const DailyHistory = styled('section')({
  marginTop: 16,
  '& h3': {
    ...textStyles.title4,
    margin: '0 0 8px',
    color: 'var(--anime-ink)',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
  },
  '& ol': {
    display: 'grid',
    gap: 4,
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
  '& li': {
    ...textStyles.body6,
    display: 'flex',
    justifyContent: 'space-between',
    gap: 12,
    padding: '4px 0',
    color: 'var(--ink-2)',
    // design-system: allow a divider between the days' rows
    borderBottom: '1px solid rgba(33, 29, 26, 0.16)',
  },
  '& li strong': {
    ...textStyles.body4,
    color: 'var(--anime-ink)',
  },
});

export const DailyNote = styled('p')({
  ...textStyles.caption2,
  margin: '12px 0 0',
  color: 'var(--ink-3)',
});

export const DailyActions = styled('div')({
  ...DOJO_BUTTON_RULES,
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'center',
  gap: 12,
  width: '100%',
});

// The debrief's run and best, under its message.
export const DailyScoreLines = styled('div')({
  display: 'grid',
  gap: 4,
  margin: '0 0 8px',
  textAlign: 'center',
  '& strong': {
    ...textStyles.heading5,
    color: 'var(--anime-ink)',
  },
  '& span': {
    ...textStyles.body5,
    color: 'var(--ink-2)',
  },
});
