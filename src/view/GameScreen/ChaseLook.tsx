import React, {
  useEffect, useRef, useState, useSyncExternalStore,
} from 'react';
import styled from '@emotion/styled';
import { getChaseSteering, subscribeChaseSteering } from '../../input/chaseSteering';
import { useChaseLook } from '../../input/chaseLook';
import { useTouchMode } from '../../input/touchMode';
import { radius, space, textStyles } from '../../theme/tokens';
import { ChaseRecenterButton } from './ChaseRecenterButton';
import { PHONE_OR_SHORT, compactLine } from './GameScreen.styles';
import { GO_BEAT_TICKS } from './matchView';
import { TICK_MS } from '../../engine/constants';

/** The one-line hints over the arena (one at a time). */
export const CHASE_LOOK_PROMPTS = {
  mouse: 'Click the arena to look around with the mouse',
  touch: 'Drag the arena to look around',
  free: 'Free look · R or middle click puts the camera behind you',
} as const;

/** How long the how-to hint stays each time it comes up. */
export const LOOK_HINT_MS = 6000;

type ViewState = 'off' | 'track' | 'free';
const viewState = (): ViewState => {
  const steering = getChaseSteering();
  if (!steering) return 'off';
  return steering.free ? 'free' : 'track';
};

// Bottom centre, over the touch controls' band where they have one; it never
// takes a press, so it can never steal a click, a tap or a drag. On a phone
// played by touch the chase view stands the fighter low, just over that
// band: there the hint is one short line under the top row instead, the
// line under the caption's (GameScreen.styles compactLine).
const COMPACT_PROMPT = 'html[data-touch="on"] &';
const Prompt = styled('p', {
  shouldForwardProp: (prop) => prop !== 'hudScale',
})<{ hudScale: number }>(({ hudScale }) => ({
  position: 'fixed',
  zIndex: 17,
  bottom: `calc(var(--touch-bottom, 0px) + env(safe-area-inset-bottom, 0px) + ${space[300]}px)`,
  left: '50%',
  transform: 'translateX(-50%)',
  maxWidth: `calc(100% - ${space[400]}px)`,
  margin: 0,
  padding: `${space[50]}px ${space[100]}px`,
  color: 'var(--anime-ink)',
  background: 'var(--anime-paper-light)',
  border: '2px solid var(--anime-ink)',
  borderRadius: radius.base,
  boxShadow: '3px 3px 0 color-mix(in srgb, var(--anime-ink) 72%, transparent)',
  ...textStyles.caption1,
  textAlign: 'center',
  pointerEvents: 'none',
  [PHONE_OR_SHORT]: {
    [COMPACT_PROMPT]: {
      ...textStyles.caption3,
      bottom: 'auto',
      padding: `${space[25]}px ${space[100]}px`,
      border: '1px solid var(--anime-ink)',
      boxShadow: 'none',
      overflow: 'hidden',
      whiteSpace: 'nowrap',
      textOverflow: 'ellipsis',
    },
  },
  ...compactLine(hudScale, 1, COMPACT_PROMPT),
}));

type ChaseLookProps = {
  enabled: boolean;
  /** The HUD's size in percent (Preferences.hudScale): the top row's height. */
  hudScale: number;
  /** The round's countdown is on: no hints over it. */
  counting: boolean;
  /** Look speed, 1 is 100%. */
  speed: number;
  /** The mouse lock went while play went on (input/chaseLook.ts). */
  // eslint-disable-next-line react/require-default-props -- absent where play cannot pause
  onLockLost?: () => void;
  /** An online seat: the match bar holds the top-right corner. */
  // eslint-disable-next-line react/require-default-props -- defaulted to false in the signature
  online?: boolean;
};

/**
 * The chase camera's free look on this screen (input/chaseLook.ts), its
 * hints and, on a touch screen, the Behind button. `enabled` is whether
 * play takes input now (no menu, dialog or round end up).
 *
 * On a desktop the how-to hint stays until the player first clicks the
 * arena, and comes back for a few seconds whenever the mouse is let go. On
 * a touch screen it shows for a few seconds, once a match. In free look a
 * desktop shows how to get back behind; a touch screen shows the Behind
 * button.
 */
export function ChaseLook({
  enabled, hudScale, counting, speed, onLockLost, online = false,
}: ChaseLookProps) {
  const locked = useChaseLook({ enabled, speed, onLockLost });
  const touch = useTouchMode();
  const view = useSyncExternalStore(subscribeChaseSteering, viewState, viewState);
  const live = enabled && !counting && view !== 'off';
  // The how-to hint comes up when play starts (GO, a resume) and when the
  // mouse is let go; on a touch screen only the first time.
  const [hint, setHint] = useState(false);
  const [hintCalls, setHintCalls] = useState(0);
  const [captured, setCaptured] = useState(false);
  const before = useRef({ live: false, locked: false });
  useEffect(() => {
    const cameIn = live && !before.current.live;
    const letGo = live && before.current.locked && !locked;
    before.current = { live, locked };
    if (locked) setCaptured(true);
    if (cameIn || letGo) setHintCalls((calls) => calls + 1);
  }, [live, locked]);
  useEffect(() => {
    if (hintCalls === 0 || (touch && hintCalls > 1)) return undefined;
    if (!touch) {
      setHint(true);
      const timer = window.setTimeout(() => setHint(false), LOOK_HINT_MS);
      return () => window.clearTimeout(timer);
    }
    // On a touch screen the hint stands under the top row, where "GO!"
    // stands for the first moments of play (matchView GO_BEAT_TICKS): it
    // waits that out.
    const start = window.setTimeout(() => setHint(true), GO_BEAT_TICKS * TICK_MS);
    const end = window.setTimeout(() => setHint(false), GO_BEAT_TICKS * TICK_MS + LOOK_HINT_MS);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(end);
    };
  }, [hintCalls, touch]);

  let prompt: string | null = null;
  const free = enabled && view === 'free';
  if (free && !touch) prompt = CHASE_LOOK_PROMPTS.free;
  else if (live && view === 'track' && !locked && (hint || (!touch && !captured))) {
    prompt = touch ? CHASE_LOOK_PROMPTS.touch : CHASE_LOOK_PROMPTS.mouse;
  }
  return (
    <>
      {touch && free && <ChaseRecenterButton online={online} />}
      <Prompt role="status" data-chase-prompt="" hidden={prompt === null} hudScale={hudScale}>
        {prompt}
      </Prompt>
    </>
  );
}
