import React, { useMemo, useRef } from 'react';
import styled from '@emotion/styled';
import { recenterChase } from '../../input/chaseSteering';
import { ONLINE_CORNER_PX, TOP_BUTTON_PX, touchLayout } from '../../input/touchLayout';
import { useSafeArea } from '../../input/touchMode';
import { useTouchPreferences } from '../../input/touchPreferences';
import { playHaptic } from '../../input/haptics';
import { ActionButton } from './TouchControls.styles';
import { useViewportSize } from './useViewportSize';

/** Below this the button shows its glyph only: the word would not fit. */
const LABEL_MIN_PX = 56;

// The touch controls' box: inside the safe area, over the HUD, under the
// top controls and the pause menu. It takes no input itself.
const Layer = styled.div({
  position: 'fixed',
  top: 'env(safe-area-inset-top, 0px)',
  right: 'env(safe-area-inset-right, 0px)',
  bottom: 'env(safe-area-inset-bottom, 0px)',
  left: 'env(safe-area-inset-left, 0px)',
  zIndex: 18,
  pointerEvents: 'none',
});

// The touch layout's small action button, as a real button (a screen reader
// or a switch can press it too).
const Button = styled(ActionButton.withComponent('button'))({
  margin: 0,
  padding: 0,
  font: 'inherit',
  appearance: 'none',
  '&:focus-visible': {
    outline: 'var(--focus-ring)',
    outlineOffset: 3,
  },
  '&[data-compact] span': { display: 'none' },
  '&[data-compact] svg': { width: '60%', height: '60%' },
});

const Glyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {/* A fighter seen from behind, the camera's arc swinging round to them. */}
    <circle cx="12" cy="8" r="3" />
    <path d="M7 20c0-3.3 2.2-6 5-6s5 2.7 5 6z" />
    <path d="M3.2 12.5a9 9 0 0 1 15.3-6.9l1.3-1.4.6 5.3-5.3-.6 1.6-1.6A6.6 6.6 0 0 0 5.6 12.8z" />
  </svg>
);

/**
 * The touch screen's "camera behind me" button, shown only in free look
 * (input/chaseSteering.ts): a tap swings the chase camera back behind the
 * fighter and it tracks them again. It stands in the touch layout's recenter
 * slot (input/touchLayout.ts slots.recenter), which the HUD keeps clear:
 * on a phone on its side above detonate, under the right thumb; otherwise in
 * the top row, left of Pause or, `online`, of the match bar.
 */
export function ChaseRecenterButton({ online }: { online: boolean }) {
  const preferences = useTouchPreferences();
  const safe = useSafeArea();
  const viewport = useViewportSize();
  const width = Math.max(1, viewport.width - safe.left - safe.right);
  const height = Math.max(1, viewport.height - safe.top - safe.bottom);
  const place = useMemo(
    () => touchLayout(
      width,
      height,
      preferences.size,
      preferences.leftHanded,
      online ? ONLINE_CORNER_PX : TOP_BUTTON_PX
    ).slots.recenter,
    [width, height, preferences.size, preferences.leftHanded, online]
  );
  const buttonRef = useRef<HTMLButtonElement>(null);
  const letGo = () => buttonRef.current?.removeAttribute('data-pressed');
  return (
    <Layer style={{ '--touch-rest': String(preferences.opacity / 100) } as React.CSSProperties}>
      <Button
        ref={buttonRef}
        type="button"
        aria-label="camera behind you"
        data-chase-recenter=""
        data-compact={place.size < LABEL_MIN_PX ? '' : undefined}
        style={{
          left: place.x - place.size / 2,
          top: place.y - place.size / 2,
          width: place.size,
          height: place.size,
        }}
        // At the press, not the release: the thumb is on its way back to
        // the bomb.
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setAttribute('data-pressed', '');
          if (recenterChase() && preferences.vibration) playHaptic('press');
        }}
        onPointerUp={letGo}
        onPointerCancel={letGo}
        onPointerLeave={letGo}
        // A keyboard or a switch press.
        onClick={(event) => {
          if (event.detail === 0) recenterChase();
        }}
      >
        <Glyph />
        <span>Behind</span>
      </Button>
    </Layer>
  );
}
