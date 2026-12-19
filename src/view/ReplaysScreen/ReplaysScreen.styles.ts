import styled from '@emotion/styled';
import { space, textStyles } from '../../theme/tokens';
import { DOJO_BUTTON_RULES } from '../DojoScreen/DojoScreen.styles';

const PHONE = '@media (max-width: 640px)';

export const ReplaysIntro = styled('p')({
  ...textStyles.body2,
  margin: `0 0 ${space[200]}px`,
  color: 'var(--ink-3)',
});

// One card per kept match, newest first, as the dojo lists its rooms.
export const ReplayList = styled('ol')({
  ...DOJO_BUTTON_RULES,
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  gap: space[100],
  margin: 0,
  padding: 0,
  listStyle: 'none',
  '@media (max-width: 900px)': {
    gridTemplateColumns: 'minmax(0, 1fr)',
  },
});

export const ReplayCard = styled('li', {
  shouldForwardProp: (prop) => prop !== 'playable',
})<{ playable: boolean }>(({ playable }) => ({
  display: 'flex',
  flexDirection: 'column',
  gap: space[75],
  minWidth: 0,
  padding: space[100],
  // One that cannot play is washed out, and its badge says why in words.
  background: playable ? 'var(--anime-paper)' : 'var(--anime-paper-light)',
  border: '2px solid var(--anime-ink)',
  boxShadow: playable ? 'var(--shadow-1)' : 'none',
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
  [PHONE]: {
    padding: `${space[75]}px ${space[100]}px`,
  },
}));

export const ReplayWhen = styled('p')({
  '&&': {
    ...textStyles.caption3,
    color: 'var(--ink-3)',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
  },
});

export const ReplayResult = styled('p')({
  '&&': {
    ...textStyles.body4,
    color: 'var(--anime-ink)',
  },
});

export const ReplayProblem = styled('span')({
  ...textStyles.caption3,
  alignSelf: 'flex-start',
  padding: `${space[25]}px ${space[75]}px`,
  color: 'var(--anime-paper-light)',
  background: 'var(--anime-vermilion)',
  border: '2px solid var(--anime-ink)',
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
});

// At the foot of the card, level across a row of cards.
export const ReplayCardActions = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  gap: space[75],
  marginTop: 'auto',
});

export const ReplaysEmpty = styled('p')({
  ...textStyles.body2,
  margin: 0,
  padding: `${space[100]}px ${space[200]}px`,
  color: 'var(--ink-3)',
  background: 'var(--anime-paper)',
  border: '2px solid var(--anime-ink)',
});

export const ReplaysActions = styled('div')({
  ...DOJO_BUTTON_RULES,
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'center',
  gap: space[100],
  width: '100%',
});

// What "Copy link" did, under the buttons that copy one (ReplayLinkCopy).
export const ReplayLinkNote = styled('p')({
  // In a row of buttons, a line of its own.
  flexBasis: '100%',
  '&&': {
    ...textStyles.body5,
    margin: 0,
    color: 'inherit',
  },
  '& input': {
    ...textStyles.body5,
    display: 'block',
    width: '100%',
    marginTop: space[50],
    padding: `${space[25]}px ${space[50]}px`,
    color: 'var(--anime-ink)',
    background: 'var(--anime-paper-light)',
    border: '2px solid var(--anime-ink)',
  },
});
