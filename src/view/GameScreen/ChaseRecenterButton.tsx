import React, { useMemo, useRef } from 'react';
import styled from '@emotion/styled';
import { recenterChase } from '../../input/chaseSteering';
import { TouchCircle, TouchLayout, touchLayout } from '../../input/touchLayout';
import { useSafeArea } from '../../input/touchMode';
import { useTouchPreferences } from '../../input/touchPreferences';
import { playHaptic } from '../../input/haptics';
import { ActionButton } from './TouchControls.styles';
import { useViewportSize } from './useViewportSize';

/** Never smaller than a touch target may be (input/touchLayout.ts). */
const MIN_SIZE = 60;
/** The gap the touch layout keeps between controls. */
const GAP = 12;

/**
 * Where the Behind button sits, in the touch layout's px. It belongs to the
 * bomb cluster's thumb but keeps clear of every control in it, and of the
 * stick's zone: in portrait straight above the detonate slot (the stick's
 * zone fills the bottom left), turned sideways out past cover along the
 * diagonal, where the right thumb reaches from the bomb. Detonate and cover
 * count even while hidden, so the button never jumps when one comes in.
 */
export function recenterPlace(layout: TouchLayout): TouchCircle {
  const { bomb, detonate, cover } = layout.buttons;
  const size = Math.max(MIN_SIZE, detonate.size);
  if (layout.orientation === 'portrait') {
    return { x: detonate.x, y: detonate.y - detonate.size / 2 - GAP - size / 2, size };
  }
  const dx = cover.x - bomb.x;
  const dy = cover.y - bomb.y;
  const reach = Math.hypot(dx, dy);
  const out = reach + cover.size / 2 + GAP + size / 2;
  return { x: bomb.x + (dx / reach) * out, y: bomb.y + (dy / reach) * out, size };
}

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
 * fighter and it tracks them again. Its own small layer, so moving it never
 * touches the rest of the touch controls.
 */
export function ChaseRecenterButton() {
  const preferences = useTouchPreferences();
  const safe = useSafeArea();
  const viewport = useViewportSize();
  const width = Math.max(1, viewport.width - safe.left - safe.right);
  const height = Math.max(1, viewport.height - safe.top - safe.bottom);
  const place = useMemo(
    () => recenterPlace(touchLayout(width, height, preferences.size, preferences.leftHanded)),
    [width, height, preferences.size, preferences.leftHanded]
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
