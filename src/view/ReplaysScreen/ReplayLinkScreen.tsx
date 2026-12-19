import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@mui/material';
import { PackedReplay } from '../../network/replay';
import { BROKEN_REPLAY_LINK_MESSAGE, readReplayFragment } from '../../network/replayLink';
import { ReplayViewer } from '../GameScreen/ReplayViewer';
import { applyDocumentPreferences, loadGamePreferences } from '../GameScreen/gamePreferences';
import { MAIN_MENU_LABEL } from '../ConfigScreen/menuCopy';
import {
  InstructionsBackground,
  StyledDialog,
  StyledDialogContent,
  StyledDialogTitle,
  DialogActions,
} from '../InstructionsScreen/InstructionsScreen.styles';
import { ReplaysActions, ReplaysIntro } from './ReplaysScreen.styles';

type Opened =
  | { hash: string; replay: PackedReplay }
  | { hash: string; replay: null };

/**
 * A shared replay link (replayLink.ts): the match from the URL's fragment,
 * in the replay viewer. A link that does not read, or that another version
 * made, says so instead; nothing from it ever runs but the replay itself.
 */
export const ReplayLinkScreen = () => {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [preferences] = useState(loadGamePreferences);
  useEffect(() => applyDocumentPreferences(preferences), [preferences]);

  useEffect(() => {
    let current = true;
    readReplayFragment(hash).then(
      (replay) => { if (current) setOpened({ hash, replay }); },
      () => { if (current) setOpened({ hash, replay: null }); }
    );
    return () => { current = false; };
  }, [hash]);

  const leave = () => navigate('/');
  // A link pasted over this one opens fresh.
  const ready = opened?.hash === hash ? opened : null;

  if (ready?.replay) {
    return (
      <ReplayViewer
        key={hash}
        replay={ready.replay}
        preferences={preferences}
        onExit={leave}
        exitLabel={MAIN_MENU_LABEL}
      />
    );
  }

  return (
    <InstructionsBackground>
      <StyledDialog
        open
        onClose={leave}
        maxWidth="sm"
        aria-labelledby="replay-link-title"
        aria-describedby="replay-link-text"
      >
        <StyledDialogTitle id="replay-link-title" component="h1">Shared replay</StyledDialogTitle>
        <StyledDialogContent dividers>
          <ReplaysIntro id="replay-link-text" role="status">
            {ready ? BROKEN_REPLAY_LINK_MESSAGE : 'Opening the replay…'}
          </ReplaysIntro>
        </StyledDialogContent>
        <DialogActions>
          <ReplaysActions>
            {ready && (
              <Button variant="outlined" size="large" onClick={() => navigate('/replays')}>
                Your replays
              </Button>
            )}
            <Button
              variant="outlined"
              size="large"
              onClick={leave}
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
            >
              {MAIN_MENU_LABEL}
            </Button>
          </ReplaysActions>
        </DialogActions>
      </StyledDialog>
    </InstructionsBackground>
  );
};
