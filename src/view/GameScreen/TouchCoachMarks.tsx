import React, { useLayoutEffect, useRef, useState } from 'react';
import type { TouchCircle, TouchLayout } from '../../input/touchLayout';
import {
  TipNumber, TipRing, TipsBox, TipsCard, TipsDone, TipsList, TipsScrim,
} from './TouchCoachMarks.styles';

/** The match's pause button (GameScreen's top controls), which the fourth ring circles. */
export const PAUSE_CONTROL_SELECTOR = '[data-match-controls] [data-control="pause"]';

type Box = { left: number; top: number; width: number; height: number };

const circleBox = (circle: TouchCircle, grow: number): Box => ({
  left: circle.x - circle.size / 2 - grow,
  top: circle.y - circle.size / 2 - grow,
  width: circle.size + grow * 2,
  height: circle.size + grow * 2,
});

/** Where the pause button sits inside `box`, or null when there is none. */
function pauseBox(box: HTMLElement | null): Box | null {
  const pause = box?.ownerDocument.querySelector(PAUSE_CONTROL_SELECTOR);
  if (!box || !pause) return null;
  const outer = box.getBoundingClientRect();
  const inner = pause.getBoundingClientRect();
  return {
    left: inner.left - outer.left - 4,
    top: inner.top - outer.top - 4,
    width: inner.width + 8,
    height: inner.height + 8,
  };
}

type TouchCoachMarksProps = {
  layout: TouchLayout;
  leftHanded: boolean;
  onDismiss: () => void;
};

/**
 * The first touch match's coach marks: a numbered ring on the stick, the
 * bomb, the ultimate and the pause button, and a card that says in a line
 * each what they do. One "Got it" puts them away for good (TouchSettings
 * can bring them back). The match is paused under them (GameScreen).
 */
export const TouchCoachMarks = ({ layout, leftHanded, onDismiss }: TouchCoachMarksProps) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [pause, setPause] = useState<Box | null>(null);
  // The pause button is GameScreen's; it is read once the rings are laid out
  // and again whenever the layout (the viewport) changes.
  useLayoutEffect(() => {
    setPause(pauseBox(boxRef.current));
  }, [layout]);

  const padSide = leftHanded ? 'right' : 'left';
  const { pad, buttons } = layout;
  const rings: { id: string; box: Box; square?: boolean }[] = [
    { id: 'stick', box: circleBox({ x: pad.x, y: pad.y, size: pad.ring }, 4) },
    { id: 'bomb', box: circleBox(buttons.bomb, 4) },
    { id: 'ultimate', box: circleBox(buttons.ultimate, 4) },
  ];
  if (pause) rings.push({ id: 'pause', box: pause, square: true });

  return (
    <TipsScrim
      role="dialog"
      aria-modal="true"
      aria-labelledby="touch-tips-title"
      data-touch-tips=""
      data-pad-layer=""
    >
      <TipsBox ref={boxRef} aria-hidden="true">
        {rings.map((ring, index) => (
          <TipRing
            key={ring.id}
            data-tip={ring.id}
            data-square={ring.square ? '' : undefined}
            style={{
              left: ring.box.left,
              top: ring.box.top,
              width: ring.box.width,
              height: ring.box.height,
            }}
          >
            <TipNumber>{index + 1}</TipNumber>
          </TipRing>
        ))}
      </TipsBox>
      <TipsCard>
        <h2 id="touch-tips-title">Touch controls</h2>
        <TipsList>
          <li>
            <span aria-hidden="true">1</span>
            <span>
              <strong>Move:</strong>
              {` put a thumb down low on the ${padSide} and slide it.`}
            </span>
          </li>
          <li>
            <span aria-hidden="true">2</span>
            <span>
              <strong>Bomb:</strong>
              {' tap to drop one, then get clear of its blast.'}
            </span>
          </li>
          <li>
            <span aria-hidden="true">3</span>
            <span>
              <strong>Ult:</strong>
              {' its ring fills as you fight; tap it when it is full.'}
            </span>
          </li>
          <li>
            <span aria-hidden="true">4</span>
            <span>
              <strong>Pause:</strong>
              {' top right, with Settings for size and side.'}
            </span>
          </li>
        </TipsList>
        {/* The match waits for this one press. */}
        {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
        <TipsDone type="button" autoFocus onClick={onDismiss}>Got it</TipsDone>
      </TipsCard>
    </TipsScrim>
  );
};
