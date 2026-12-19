import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import {
  DAILY_PLAY_PATH,
  createDailyChallenge,
  dailyDateKey,
  dailyObjectiveTitle,
  describeDailyObjective,
  formatChallengeClock,
  formatDailyDate,
} from '../../content/dailyChallenge';
import { getArenaModifier } from '../../content/arenaModifiers';
import { getCharacterDefinition } from '../../content';
import { loadDailyResults, recentDailyResults } from '../../story/dailyProgress';
import { loadDailyGhost, loadDailyGhostShown, saveDailyGhostShown } from '../../story/dailyGhost';
import {
  InstructionsBackground,
  StyledDialog,
  StyledDialogContent,
  StyledDialogTitle,
  DialogActions,
} from '../InstructionsScreen/InstructionsScreen.styles';
import { moveFocusWithArrows } from '../ConfigScreen/menuNavigation';
import { MAIN_MENU_LABEL } from '../ConfigScreen/menuCopy';
import {
  DAILY_LOCAL_NOTE, DAILY_TITLE, describeDailyBest, formatDailyScore,
} from './dailyCopy';
import { DailyGhostButton } from './DailyGhostButton';
import {
  DailyActions,
  DailyBestLine,
  DailyBrief,
  DailyFacts,
  DailyHistory,
  DailyIntro,
  DailyNote,
} from './DailyScreen.styles';

// Earlier days shown under today's challenge.
const HISTORY_DAYS = 6;

type DailyScreenProps = {
  /** The clock that picks "today" (UTC); tests pass a fixed one. */
  // eslint-disable-next-line react/require-default-props -- the real clock by default
  now?: () => Date;
};

/**
 * Today's challenge before it starts: the arena, the shinobi, the rule and
 * the objective, this device's best for today and its last few days.
 */
export const DailyScreen = ({ now = () => new Date() }: DailyScreenProps) => {
  const navigate = useNavigate();
  const [dateKey] = useState(() => dailyDateKey(now()));
  const challenge = useMemo(() => createDailyChallenge(dateKey), [dateKey]);
  const [results] = useState(loadDailyResults);
  const best = results[dateKey] ?? null;
  // Today's best run walks the next try as a ghost, unless turned off here.
  const [hasGhost] = useState(() => loadDailyGhost(dateKey) !== null);
  const [ghostShown, setGhostShown] = useState(loadDailyGhostShown);
  const toggleGhost = () => {
    saveDailyGhostShown(!ghostShown);
    setGhostShown(!ghostShown);
  };
  const history = recentDailyResults(results)
    .filter(([day]) => day !== dateKey)
    .slice(0, HISTORY_DAYS);
  const rule = getArenaModifier(challenge.modifier);
  const { setup } = challenge;
  const leave = () => navigate('/');

  return (
    <InstructionsBackground>
      <StyledDialog
        open
        onClose={leave}
        maxWidth={false}
        aria-labelledby="daily-title"
        PaperProps={{ onKeyDown: moveFocusWithArrows }}
      >
        <StyledDialogTitle id="daily-title">{DAILY_TITLE}</StyledDialogTitle>
        <StyledDialogContent dividers>
          <DailyIntro>
            One challenge a day, the same for every player. A new one starts
            at midnight UTC. Retry as often as you like; your best run counts.
          </DailyIntro>
          <DailyBrief aria-labelledby="daily-brief-title">
            <span>{formatDailyDate(dateKey)}</span>
            <h3 id="daily-brief-title">
              {`${dailyObjectiveTitle(setup.objective.kind)} in ${challenge.arena.name}`}
            </h3>
            <DailyFacts>
              <dt>Objective</dt>
              <dd>{describeDailyObjective(setup)}</dd>
              <dt>Shinobi</dt>
              <dd>{getCharacterDefinition(challenge.characterId).name}</dd>
              <dt>Arena rule</dt>
              <dd>{`${rule.name}: ${rule.description}`}</dd>
              <dt>Enemies</dt>
              <dd>{String(setup.enemies.length)}</dd>
              <dt>Time limit</dt>
              <dd>{formatChallengeClock(setup.timeLimitMs)}</dd>
              {setup.bombLimit !== undefined && (
                <>
                  <dt>Bombs</dt>
                  <dd>{`${setup.bombLimit} in all`}</dd>
                </>
              )}
            </DailyFacts>
            <DailyBestLine>{`Today's best: ${describeDailyBest(best)}`}</DailyBestLine>
          </DailyBrief>
          {history.length > 0 && (
            <DailyHistory aria-labelledby="daily-history-title">
              <h3 id="daily-history-title">Earlier days</h3>
              <ol>
                {history.map(([day, dayBest]) => (
                  <li key={day}>
                    <span>{formatDailyDate(day)}</span>
                    <span>
                      <strong>{formatDailyScore(dayBest.score)}</strong>
                      {dayBest.cleared ? ' · cleared' : ' · not cleared'}
                    </span>
                  </li>
                ))}
              </ol>
            </DailyHistory>
          )}
          <DailyNote>{DAILY_LOCAL_NOTE}</DailyNote>
        </StyledDialogContent>
        <DialogActions>
          <DailyActions>
            <Button
              variant="contained"
              size="large"
              startIcon={<PlayArrowIcon />}
              onClick={() => navigate(DAILY_PLAY_PATH)}
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
            >
              {best ? 'Try again' : 'Start challenge'}
            </Button>
            {hasGhost && <DailyGhostButton shown={ghostShown} onToggle={toggleGhost} />}
            <Button variant="outlined" size="large" onClick={() => navigate('/config')}>
              Mission Deck
            </Button>
            <Button variant="outlined" size="large" onClick={leave}>
              {MAIN_MENU_LABEL}
            </Button>
          </DailyActions>
        </DialogActions>
      </StyledDialog>
    </InstructionsBackground>
  );
};
