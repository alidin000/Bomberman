import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, DialogActions as MuiDialogActions } from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import { getArenaMap } from '../../content/arenaMaps';
import { getControllerLabel, getSlotController } from '../../ai/controllers';
import {
  ListedReplay,
  MAX_SAVED_REPLAYS,
  deleteSavedReplay,
  listSavedReplays,
} from '../../network/replayStorage';
import { ReplayViewer } from '../GameScreen/ReplayViewer';
import { applyDocumentPreferences, loadGamePreferences } from '../GameScreen/gamePreferences';
import { formatClock } from '../GameScreen/matchHighlights';
import { moveFocusWithArrows } from '../ConfigScreen/menuNavigation';
import { MAIN_MENU_LABEL } from '../ConfigScreen/menuCopy';
import {
  InstructionsBackground,
  StyledDialog,
  StyledDialogContent,
  StyledDialogTitle,
  DialogActions,
} from '../InstructionsScreen/InstructionsScreen.styles';
import {
  ConfirmText,
  SettingsButton,
  SettingsTitle,
  StyledSettingsDialog,
} from '../GameScreen/SettingsScreen/SettingsScreen.styles';
import {
  ReplayCard,
  ReplayCardActions,
  ReplayList,
  ReplayProblem,
  ReplayResult,
  ReplayWhen,
  ReplaysActions,
  ReplaysEmpty,
  ReplaysIntro,
} from './ReplaysScreen.styles';
import { CopyReplayLinkButton } from './ReplayLinkCopy';

const PROBLEM_LABELS = {
  'old-version': 'Unplayable: an older version recorded it',
  unreadable: 'Unplayable: the recording is damaged',
} as const;

function mapName(entry: ListedReplay): string {
  if (!entry.summary) return 'Unreadable replay';
  return getArenaMap(entry.summary.selectedMap)?.name ?? entry.summary.selectedMap;
}

function savedWhen(entry: ListedReplay): string | null {
  if (entry.savedAt === null) return null;
  return new Date(entry.savedAt).toLocaleString(undefined, {
    dateStyle: 'medium', timeStyle: 'short',
  });
}

/** "P1 Naruto · P2 Sasuke (CPU Hard)": CPU seats from the recorded setup. */
function fighters(entry: ListedReplay): string {
  if (!entry.summary) return '';
  const config = entry.replay?.config;
  return entry.summary.players.map((name, slot) => {
    const controller = config ? getSlotController(config, slot) : 'human';
    return controller === 'human' ? name : `${name} (${getControllerLabel(controller)})`;
  }).join(' · ');
}

/** "3 rounds · 2:05": how long the match ran. */
function matchLength(entry: ListedReplay): string {
  if (!entry.summary) return '';
  const { rounds, durationMs } = entry.summary;
  return ` · ${rounds === 1 ? '1 round' : `${rounds} rounds`} · ${formatClock(durationMs)}`;
}

/** "Hidden Leaf, 19 Dec 2026, 14:05": which replay a button acts on. */
function describe(entry: ListedReplay): string {
  const when = savedWhen(entry);
  return when ? `${mapName(entry)}, ${when}` : mapName(entry);
}

/**
 * The replays kept from the last few Local Arena matches (replayStorage):
 * watch one in the arena, copy a link that plays it anywhere, or delete it
 * after a confirmation. One an older version recorded, or one storage
 * damaged, stays listed as unplayable so it can still be deleted.
 */
export const ReplaysScreen = () => {
  const navigate = useNavigate();
  const [entries, setEntries] = useState(() => listSavedReplays());
  const [watching, setWatching] = useState<ListedReplay | null>(null);
  // The replay last watched: its Watch key takes focus on the way back.
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<ListedReplay | null>(null);
  const confirmShown = useRef<ListedReplay | null>(null);
  if (confirming) confirmShown.current = confirming;
  const mainMenuRef = useRef<HTMLButtonElement>(null);
  const [preferences] = useState(loadGamePreferences);
  useEffect(() => applyDocumentPreferences(preferences), [preferences]);
  const leave = () => navigate('/');

  if (watching?.replay) {
    const back = () => {
      setReturnTo(watching.key);
      setWatching(null);
    };
    return (
      <ReplayViewer
        key={watching.key}
        replay={watching.replay}
        preferences={preferences}
        onExit={back}
        exitLabel="Back to replays"
      />
    );
  }

  const deleteConfirmed = () => {
    if (!confirming) return;
    setEntries(deleteSavedReplay(confirming));
    setConfirming(null);
    // The card is gone, and with it the key that opened the question.
    window.setTimeout(() => mainMenuRef.current?.focus(), 0);
  };

  const firstPlayable = entries.find((entry) => entry.replay !== null)?.key ?? null;
  const focusKey = entries.some((entry) => entry.key === returnTo) ? returnTo : firstPlayable;
  const shown = confirmShown.current;

  return (
    <InstructionsBackground>
      <StyledDialog
        open
        onClose={leave}
        maxWidth={false}
        aria-labelledby="replays-title"
        PaperProps={{ onKeyDown: moveFocusWithArrows }}
      >
        <StyledDialogTitle id="replays-title" component="h1">Replays</StyledDialogTitle>
        <StyledDialogContent dividers>
          <ReplaysIntro>
            {`The last ${MAX_SAVED_REPLAYS} Local Arena matches are kept on this device, newest first.`}
          </ReplaysIntro>
          {entries.length === 0 ? (
            <ReplaysEmpty>
              No replays yet. Finish a Local Arena match and it is kept here.
            </ReplaysEmpty>
          ) : (
            <ReplayList aria-label="saved replays">
              {entries.map((entry) => {
                const when = savedWhen(entry);
                const label = describe(entry);
                return (
                  <ReplayCard key={entry.key} playable={entry.replay !== null} aria-label={label}>
                    <h3>{mapName(entry)}</h3>
                    {when && (
                      <ReplayWhen>
                        <time dateTime={new Date(entry.savedAt as number).toISOString()}>
                          {when}
                        </time>
                        {matchLength(entry)}
                      </ReplayWhen>
                    )}
                    {entry.summary && <p>{fighters(entry)}</p>}
                    {entry.summary && <ReplayResult>{entry.summary.result}</ReplayResult>}
                    {entry.problem && (
                      <ReplayProblem>{PROBLEM_LABELS[entry.problem]}</ReplayProblem>
                    )}
                    <ReplayCardActions>
                      {entry.replay && (
                        <Button
                          variant="contained"
                          startIcon={<PlayArrowIcon />}
                          onClick={() => setWatching(entry)}
                          aria-label={`Watch replay: ${label}`}
                          // Arrival (or the way back from a replay) lands here.
                          // eslint-disable-next-line jsx-a11y/no-autofocus
                          autoFocus={entry.key === focusKey}
                        >
                          Watch
                        </Button>
                      )}
                      {entry.replay && (
                        <CopyReplayLinkButton
                          replay={entry.replay}
                          label="Copy link"
                          ariaLabel={`Copy link: ${label}`}
                        />
                      )}
                      <Button
                        variant="outlined"
                        startIcon={<DeleteOutlineIcon />}
                        onClick={() => setConfirming(entry)}
                        aria-label={`Delete replay: ${label}`}
                      >
                        Delete
                      </Button>
                    </ReplayCardActions>
                  </ReplayCard>
                );
              })}
            </ReplayList>
          )}
        </StyledDialogContent>
        <DialogActions>
          <ReplaysActions>
            <Button
              ref={mainMenuRef}
              variant="outlined"
              size="large"
              onClick={leave}
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus={focusKey === null}
            >
              {MAIN_MENU_LABEL}
            </Button>
          </ReplaysActions>
        </DialogActions>
      </StyledDialog>
      {/* "Keep" takes focus first, so a stray Enter or pad A keeps it. */}
      <StyledSettingsDialog
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        aria-labelledby="delete-replay-title"
        aria-describedby="delete-replay-text"
      >
        <SettingsTitle id="delete-replay-title">Delete This Replay?</SettingsTitle>
        <ConfirmText id="delete-replay-text">
          {shown ? `${describe(shown)}. A deleted replay cannot be brought back.` : ''}
        </ConfirmText>
        <MuiDialogActions>
          <SettingsButton autoFocus variant="outlined" onClick={() => setConfirming(null)}>
            Keep
          </SettingsButton>
          <SettingsButton variant="outlined" color="warning" onClick={deleteConfirmed}>
            Delete Replay
          </SettingsButton>
        </MuiDialogActions>
      </StyledSettingsDialog>
    </InstructionsBackground>
  );
};
