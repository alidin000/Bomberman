import React, {
  useCallback, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  DAILY_PATH, createDailyChallenge, createDailyConfig, dailyDateKey,
} from '../../content/dailyChallenge';
import { PackedReplay } from '../../network/replay';
import {
  loadDailyGhost, loadDailyGhostShown, saveDailyGhost, saveDailyGhostShown,
} from '../../story/dailyGhost';
import { GameScreen, GameScreenMatch } from '../GameScreen/GameScreen';
import { DailyBand } from './DailyBand';
import { DailyDebrief, DailyRunRecord, createDailyRunRecorder } from './DailyDebrief';
import { DailyGhostFigure, DailyGhostSource } from './DailyGhostFigure';
import { useGhostTrack } from './dailyGhostTrack';

type DailyMatchScreenProps = {
  /** The clock that picks "today" (UTC); tests pass a fixed one. */
  // eslint-disable-next-line react/require-default-props -- the real clock by default
  now?: () => Date;
};

/**
 * Today's challenge: the ordinary match screen (pause, settings, pads)
 * running the day's config, with the challenge band over the arena and a
 * debrief that saves the run in place of the round result. Each run is
 * recorded; the day's best is kept and walks the next tries as a ghost.
 */
export const DailyMatchScreen = ({ now = () => new Date() }: DailyMatchScreenProps) => {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // Fixed when the screen opens: a run that crosses midnight UTC still
  // plays, and counts for, the day it started on.
  const [challenge] = useState(() => createDailyChallenge(dailyDateKey(now())));
  const config = useMemo(() => createDailyConfig(challenge), [challenge]);

  // The ghost: the day's best run, played from the day's config.
  const [ghost, setGhost] = useState(() => loadDailyGhost(challenge.dateKey));
  const [ghostShown, setGhostShown] = useState(loadDailyGhostShown);
  const track = useGhostTrack(config, ghost?.stream ?? null);
  const [ghostSource] = useState<DailyGhostSource>(() => ({ track: null, shown: false }));
  useLayoutEffect(() => {
    ghostSource.track = track;
    ghostSource.shown = ghostShown;
  }, [ghostSource, ghostShown, track]);
  const toggleGhost = useCallback(() => {
    setGhostShown((shown) => {
      saveDailyGhostShown(!shown);
      return !shown;
    });
  }, []);

  // The finished run's recording, from the match screen's result.
  const getReplay = useRef<() => PackedReplay | null>(() => null);
  const keepBest = useCallback((record: DailyRunRecord) => {
    if (!record.improved) return;
    const replay = getReplay.current();
    // Only a run of this day's challenge: anything else would walk wrong.
    const ours = replay?.config.mode === 'daily' && replay.config.challenge?.id === challenge.dateKey;
    setGhost(saveDailyGhost(challenge.dateKey, ours ? replay.stream : null));
  }, [challenge.dateKey]);
  const finish = useMemo(
    () => createDailyRunRecorder(challenge.dateKey, keepBest),
    [challenge.dateKey, keepBest]
  );
  const toChallenge = useCallback(() => navigateRef.current(DAILY_PATH), []);
  const leave = useCallback(() => navigateRef.current('/'), []);

  const renderScene = useCallback<NonNullable<GameScreenMatch['renderScene']>>(({ store }) => (
    <DailyGhostFigure source={ghostSource} store={store} characterId={challenge.characterId} />
  ), [challenge.characterId, ghostSource]);
  const ghostOn = ghostShown && track !== null;
  const ghostToggle = useMemo(
    () => (track ? { shown: ghostShown, onToggle: toggleGhost } : undefined),
    [ghostShown, toggleGhost, track]
  );

  const match = useMemo<GameScreenMatch>(() => ({
    config,
    exitTo: DAILY_PATH,
    renderOverlay: ({ store, hudScale, showHud }) => (showHud ? (
      <DailyBand challenge={challenge} store={store} hudScale={hudScale} ghost={ghostOn} />
    ) : null),
    renderScene,
    renderResult: ({
      open, state, restart, getReplay: getFinished,
    }) => {
      getReplay.current = getFinished;
      return (
        <DailyDebrief
          open={open}
          state={state}
          restart={restart}
          onFinished={finish}
          onChallenge={toChallenge}
          onLeave={leave}
          ghost={ghostToggle}
        />
      );
    },
  }), [challenge, config, finish, ghostOn, ghostToggle, leave, renderScene, toChallenge]);

  return <GameScreen match={match} />;
};
