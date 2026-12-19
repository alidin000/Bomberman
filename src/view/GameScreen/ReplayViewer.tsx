import React, { useEffect, useMemo, useState } from 'react';
import PauseIcon from '@mui/icons-material/Pause';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ReplayIcon from '@mui/icons-material/Replay';
import FocusTrap from '@mui/material/Unstable_TrapFocus';
import { GameEngineState } from '../../engine';
import { PackedReplay } from '../../network/replay';
import { useEngineSelector } from '../../hooks/engineStore';
import { usePadGameSurface } from '../../input/MenuPad';
import { PAD_START_EVENT } from '../../input/padNavigator';
import { ReplaySpeed, useReplayPlayback } from '../../hooks/useReplayPlayback';
import { MatchAnnouncer, MatchHud, MatchScene } from './MatchLeaves';
import { GamePreferences } from './gamePreferences';
import { useEngineFeedback } from './useGameFeedback';
import {
  isVersus, lastRoundWinnerSlot, matchWinnerSlot, roundOverBanner,
} from './matchCopy';
import { playerSlotColor } from './playerSlots';
import { formatClock } from './matchHighlights';
import {
  GameBackground,
  GameSceneContainer,
  PauseMenuActions,
  PauseMenuButton,
  PauseMenuCard,
  PauseMenuTitle,
  PauseOverlay,
} from './GameScreen.styles';
import {
  ReplayButtons, ReplayControls, ReplayExit, ReplayKey, ReplayStatus, ReplayTrack,
} from './ReplayViewer.styles';

/** The replay's last frame holds this long (the deciding blast) before its end card. */
export const REPLAY_END_HOLD_MS = 1200;

type Banner = { text: string; accent: string };

// The banner over a round's end, as the live match showed it.
function selectBanner(
  state: GameEngineState | null,
  previous: Banner | null | undefined
): Banner | null {
  if (!state || state.phase === 'playing') return null;
  let winner: number | null = null;
  if (isVersus(state)) {
    winner = state.phase === 'game_over' ? matchWinnerSlot(state) : lastRoundWinnerSlot(state);
  }
  const text = roundOverBanner(state);
  const accent = winner !== null ? playerSlotColor(winner) : 'var(--anime-mustard)';
  const same = previous && previous.text === text && previous.accent === accent;
  return same ? previous : { text, accent };
}

const SPEEDS: ReplaySpeed[] = [1, 2];

/**
 * The scene's preferences in a replay. Nobody steers a replay, so a manual
 * chase camera would never turn while the fighter walks off: it follows
 * lazily there instead. Everything else is the player's own choice.
 */
export function replayScenePreferences(preferences: GamePreferences): GamePreferences {
  return preferences.chaseControls === 'manual'
    ? { ...preferences, chaseControls: 'lazy' }
    : preferences;
}

type ReplayViewerProps = {
  replay: PackedReplay;
  preferences: GamePreferences;
  onExit: () => void;
  // eslint-disable-next-line react/require-default-props -- defaulted in the signature
  exitLabel?: string;
};

/**
 * Plays a recorded match back through the reducer in the normal 3D scene,
 * with pause, 1x or 2x speed, and a way back. Esc goes back; Space pauses.
 * A pad moves between the keys and presses them, B goes back, and Start
 * pauses or plays (or watches again from the end card); it never leaves.
 */
export const ReplayViewer = ({
  replay, preferences, onExit, exitLabel = 'Back to results',
}: ReplayViewerProps) => {
  const playback = useReplayPlayback(replay);
  const {
    store, paused, togglePause, speed, setSpeed, progress, totalSeconds, restart,
  } = playback;
  const feedback = useEngineFeedback(store, preferences);
  const banner = useEngineSelector(store, selectBanner);
  const scenePreferences = useMemo(() => replayScenePreferences(preferences), [preferences]);
  // A game screen for the pads: they steer only the controls below (a pad
  // layer), never the page or menu behind, and Start comes here.
  usePadGameSurface(true);

  const [ended, setEnded] = useState(false);
  useEffect(() => {
    if (!progress.finished) {
      setEnded(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setEnded(true), REPLAY_END_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [progress.finished]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onExit();
      } else if (event.key === ' ' && !ended) {
        // Space on a focused key presses that key instead.
        if (event.target instanceof HTMLButtonElement) return;
        event.preventDefault();
        togglePause();
      }
    };
    // Taken, so the pad does not fall back to Escape (which goes back).
    const handlePadStart = (event: Event) => {
      event.preventDefault();
      if (ended) restart();
      else togglePause();
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener(PAD_START_EVENT, handlePadStart);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener(PAD_START_EVENT, handlePadStart);
    };
  }, [ended, onExit, restart, togglePause]);

  const fraction = totalSeconds > 0 ? Math.min(1, progress.seconds / totalSeconds) : 0;
  const time = `${formatClock(progress.seconds * 1000)} / ${formatClock(totalSeconds * 1000)}`;

  return (
    <GameBackground>
      <MatchHud store={store} scale={preferences.hudScale} />
      <GameSceneContainer>
        <MatchScene
          store={store}
          preferences={scenePreferences}
          impact={feedback.impact}
          motion={playback.motion}
          advanceFrame={playback.advanceFrame}
          liveState={playback.getState}
          idle={paused || ended}
        />
      </GameSceneContainer>
      <MatchAnnouncer
        store={store}
        caption={feedback.caption}
        eventId={feedback.eventId}
        roundOver={banner}
        held={paused || banner !== null}
        hudScale={preferences.hudScale}
        campaign={false}
      />
      <ReplayControls role="toolbar" aria-label="replay controls" data-pad-layer="">
        <ReplayStatus>
          <strong>Replay</strong>
          <span>{time}</span>
        </ReplayStatus>
        <ReplayTrack
          role="progressbar"
          aria-label="replay progress"
          aria-valuemin={0}
          aria-valuemax={totalSeconds}
          aria-valuenow={Math.min(progress.seconds, totalSeconds)}
          aria-valuetext={time}
        >
          <span style={{ transform: `scaleX(${fraction})` }} />
        </ReplayTrack>
        <ReplayButtons>
          <ReplayKey
            aria-label={paused ? 'play replay' : 'pause replay'}
            onClick={togglePause}
            disabled={ended}
          >
            {paused ? <PlayArrowIcon /> : <PauseIcon />}
          </ReplayKey>
          {SPEEDS.map((value) => (
            <ReplayKey
              key={value}
              aria-label={`${value}x speed`}
              aria-pressed={speed === value}
              onClick={() => setSpeed(value)}
            >
              {`${value}x`}
            </ReplayKey>
          ))}
          <ReplayKey aria-label="watch again" onClick={restart}>
            <ReplayIcon />
          </ReplayKey>
          <ReplayExit onClick={onExit}>{exitLabel}</ReplayExit>
        </ReplayButtons>
      </ReplayControls>
      {ended && (
        <FocusTrap open disableRestoreFocus>
          <PauseOverlay
            role="dialog"
            aria-modal="true"
            aria-labelledby="replay-end-title"
            tabIndex={-1}
            data-pad-layer=""
          >
            <PauseMenuCard>
              <PauseMenuTitle id="replay-end-title">
                <strong>Replay over</strong>
                <span>{banner?.text ?? ''}</span>
              </PauseMenuTitle>
              <PauseMenuActions>
                <PauseMenuButton autoFocus variant="contained" startIcon={<ReplayIcon />} onClick={restart}>
                  Watch again
                </PauseMenuButton>
                <PauseMenuButton variant="outlined" onClick={onExit}>{exitLabel}</PauseMenuButton>
              </PauseMenuActions>
            </PauseMenuCard>
          </PauseOverlay>
        </FocusTrap>
      )}
    </GameBackground>
  );
};
