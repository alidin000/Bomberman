import styled from '@emotion/styled';
import { radius, space, textStyles } from '../../theme/tokens';

// A small card at the foot of the menus. Above MUI's dialogs (1300) like its
// snackbars, so a menu open in a dialog still shows it.
export const UpdateNote = styled.aside({
  ...textStyles.title4,
  position: 'fixed',
  zIndex: 1400,
  left: '50%',
  bottom: `calc(env(safe-area-inset-bottom, 0px) + ${space[200]}px)`,
  transform: 'translateX(-50%)',
  display: 'flex',
  alignItems: 'center',
  gap: space[75],
  maxWidth: `calc(100% - ${space[400]}px)`,
  padding: `${space[75]}px ${space[75]}px ${space[75]}px ${space[200]}px`,
  borderRadius: radius.sm,
  color: 'var(--anime-ink)',
  background: 'rgba(255,248,231,0.97)',
  border: '2px solid var(--anime-ink)',
  boxShadow: '4px 4px 0 var(--anime-orange)',
  '& > span': {
    marginRight: space[75],
  },
});
