import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@mui/material';
import { ChallengeState, GameEngineState } from '../../engine/types';
import { ChallengeScore, getChallengeScore } from '../../engine/challenge';
import { formatChallengeClock } from '../../content/dailyChallenge';
import { DailyBest, recordDailyAttempt } from '../../story/dailyProgress';
import { PAD_START_EVENT } from '../../input/padNavigator';
import { MAIN_MENU_LABEL } from '../ConfigScreen/menuCopy';
import { RESULT_INPUT_LOCK_MS } from '../GameScreen/RoundResultDialog';
import {
  ResultActions,
  ResultBanner,
  ResultMessage,
  RESULT_TONE_ACCENTS,
  RESULT_TONE_TEXT,
  StyledResultDialog,
} from '../GameScreen/RoundResultDialog.styles';
import { describeDailyBest, formatDailyScore } from './dailyCopy';
import { DailyGhostButton } from './DailyGhostButton';
import { DailyScoreLines } from './DailyScreen.styles';

export interface DailyRunRecord {
  run: ChallengeScore;
  best: DailyBest;
  improved: boolean;
}

/**
 * Saves each finished run of one day's challenge once. The run's challenge
 * state is its identity (a restart makes a new one), so a re-render, a
 * remount or React's doubled effects never count a run twice.
 * `onRecorded` hears each run once, as it is saved (the ghost keeps a new
 * best).
 */
export function createDailyRunRecorder(
  dateKey: string,
  onRecorded?: (record: DailyRunRecord, state: GameEngineState) => void
): (state: GameEngineState) => DailyRunRecord {
  let saved: { run: ChallengeState | null | undefined; record: DailyRunRecord } | null = null;
  return (state) => {
    if (saved && saved.run === state.challenge) return saved.record;
    const run = getChallengeScore(state);
    const record = { run, ...recordDailyAttempt(dateKey, run) };
    saved = { run: state.challenge, record };
    onRecorded?.(record, state);
    return record;
  };
}

/** The ghost's on/off key, where the debrief offers it. */
export type DailyGhostToggle = {
  shown: boolean;
  onToggle: () => void;
};

type DailyDebriefProps = {
  open: boolean;
  state: GameEngineState;
  restart: () => void;
  /**
   * Saves the finished run and says how it ranks. The caller makes it
   * idempotent per run, so a re-render or remount never counts it twice.
   */
  onFinished: (state: GameEngineState) => DailyRunRecord;
  onChallenge: () => void;
  onLeave: () => void;
  /** Present while a ghost of the day's best exists for the next try. */
  // eslint-disable-next-line react/require-default-props -- absent without a ghost
  ghost?: DailyGhostToggle;
};

/**
 * The daily's end: cleared or failed, the run's score and time, and the
 * day's best on this device. Like the round result, it ignores input for
 * its first RESULT_INPUT_LOCK_MS, and pad Start presses Try again.
 */
export function DailyDebrief({
  open, state, restart, onFinished, onChallenge, onLeave, ghost,
}: DailyDebriefProps) {
  const result = state.challenge?.result;
  const ended = result === 'cleared' || result === 'failed';

  // Saved the moment the run ends, not when the debrief opens, so leaving
  // during the hold keeps it.
  const [record, setRecord] = useState<DailyRunRecord | null>(null);
  useEffect(() => {
    if (ended) setRecord(onFinished(state));
  }, [ended, onFinished, state]);

  const openedAt = useRef<number | null>(null);
  if (!open) openedAt.current = null;
  else if (openedAt.current === null) openedAt.current = Date.now();
  const locked = () => (
    openedAt.current === null || Date.now() - openedAt.current < RESULT_INPUT_LOCK_MS
  );
  const blockEarlyInput = (event: React.SyntheticEvent) => {
    if (locked()) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  useEffect(() => {
    if (!open) return undefined;
    const handlePadStart = (event: Event) => {
      event.preventDefault();
      if (!locked()) restart();
    };
    window.addEventListener(PAD_START_EVENT, handlePadStart);
    return () => window.removeEventListener(PAD_START_EVENT, handlePadStart);
  });

  if (!ended) return null;
  const cleared = result === 'cleared';
  const tone = cleared ? 'victory' : 'defeat';
  const run = record?.run ?? getChallengeScore(state);

  return (
    <StyledResultDialog
      open={open}
      onClose={(_event, reason) => {
        if (reason !== 'backdropClick' && reason !== 'escapeKeyDown') onLeave();
      }}
      onClickCapture={blockEarlyInput}
      aria-labelledby="daily-debrief-title"
      aria-describedby="daily-debrief-text"
      betweenRounds={false}
    >
      <ResultBanner
        id="daily-debrief-title"
        accent={RESULT_TONE_ACCENTS[tone]}
        textColor={RESULT_TONE_TEXT[tone]}
      >
        {cleared ? 'Challenge cleared' : 'Challenge failed'}
      </ResultBanner>
      <ResultMessage id="daily-debrief-text">{state.resultMessage}</ResultMessage>
      <DailyScoreLines>
        <strong>{`${formatDailyScore(run.score)} points`}</strong>
        <span>{`Time ${formatChallengeClock(run.timeMs)}`}</span>
        {record && (
          <span>
            {record.improved ? 'New best for today!' : `Today's best: ${describeDailyBest(record.best)}`}
          </span>
        )}
      </DailyScoreLines>
      <ResultActions>
        <Button autoFocus onClick={restart} variant="contained" size="large">Try again</Button>
        {ghost && <DailyGhostButton shown={ghost.shown} onToggle={ghost.onToggle} />}
        <Button onClick={onChallenge} variant="outlined">Daily challenge</Button>
        <Button onClick={onLeave} variant="outlined">{MAIN_MENU_LABEL}</Button>
      </ResultActions>
    </StyledResultDialog>
  );
}
