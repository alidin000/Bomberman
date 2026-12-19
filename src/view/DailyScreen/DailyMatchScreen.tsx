import React, {
  useCallback, useMemo, useRef, useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  DAILY_PATH, createDailyChallenge, createDailyConfig, dailyDateKey,
} from '../../content/dailyChallenge';
import { GameScreen, GameScreenMatch } from '../GameScreen/GameScreen';
import { DailyBand } from './DailyBand';
import { DailyDebrief, createDailyRunRecorder } from './DailyDebrief';

type DailyMatchScreenProps = {
  /** The clock that picks "today" (UTC); tests pass a fixed one. */
  // eslint-disable-next-line react/require-default-props -- the real clock by default
  now?: () => Date;
};

/**
 * Today's challenge: the ordinary match screen (pause, settings, pads)
 * running the day's config, with the challenge band over the arena and a
 * debrief that saves the run in place of the round result.
 */
export const DailyMatchScreen = ({ now = () => new Date() }: DailyMatchScreenProps) => {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // Fixed when the screen opens: a run that crosses midnight UTC still
  // plays, and counts for, the day it started on.
  const [challenge] = useState(() => createDailyChallenge(dailyDateKey(now())));
  const config = useMemo(() => createDailyConfig(challenge), [challenge]);

  const finish = useMemo(() => createDailyRunRecorder(challenge.dateKey), [challenge.dateKey]);
  const toChallenge = useCallback(() => navigateRef.current(DAILY_PATH), []);
  const leave = useCallback(() => navigateRef.current('/'), []);

  const match = useMemo<GameScreenMatch>(() => ({
    config,
    exitTo: DAILY_PATH,
    renderOverlay: ({ store, hudScale, showHud }) => (showHud ? (
      <DailyBand challenge={challenge} store={store} hudScale={hudScale} />
    ) : null),
    renderResult: ({ open, state, restart }) => (
      <DailyDebrief
        open={open}
        state={state}
        restart={restart}
        onFinished={finish}
        onChallenge={toChallenge}
        onLeave={leave}
      />
    ),
  }), [challenge, config, finish, leave, toChallenge]);

  return <GameScreen match={match} />;
};
