import { act, renderHook } from '@testing-library/react';
import { vi } from 'vitest';
import { ARENA_ATTRIBUTE, touchLookRadians, useChaseLook } from './chaseLook';
import { setChaseLookEnabled, setChaseSteering, takeChaseLook } from './chaseSteering';

/** jsdom has no PointerEvent: a mouse event with the pointer's fields. */
function pointer(
  type: string,
  target: EventTarget,
  init: { pointerType: string; pointerId?: number; clientX?: number; button?: number }
) {
  const event = new MouseEvent(type, {
    bubbles: true, cancelable: true, clientX: init.clientX ?? 0, button: init.button ?? 0,
  });
  Object.defineProperties(event, {
    pointerType: { value: init.pointerType },
    pointerId: { value: init.pointerId ?? 1 },
  });
  act(() => { target.dispatchEvent(event); });
}

describe('free look input', () => {
  let arena: HTMLCanvasElement;
  let bomb: HTMLButtonElement;
  let lockElement: Element | null = null;

  beforeEach(() => {
    const holder = document.createElement('div');
    holder.setAttribute(ARENA_ATTRIBUTE, '');
    arena = document.createElement('canvas');
    holder.appendChild(arena);
    bomb = document.createElement('button');
    document.body.append(holder, bomb);
    setChaseSteering({ playerId: 'player1', forward: 'down' });
    // jsdom has no pointer lock: a lock that answers as a browser does.
    lockElement = null;
    const changed = () => document.dispatchEvent(new Event('pointerlockchange'));
    Object.defineProperty(document, 'pointerLockElement', {
      configurable: true,
      get: () => lockElement,
    });
    arena.requestPointerLock = () => {
      lockElement = arena;
      changed();
    };
    document.exitPointerLock = () => {
      lockElement = null;
      changed();
    };
  });

  afterEach(() => {
    setChaseSteering(null);
    setChaseLookEnabled(false);
    document.body.innerHTML = '';
  });

  it('turns with a finger dragged from the open arena, never one that landed on a button or the HUD', () => {
    renderHook(() => useChaseLook({ enabled: true, speed: 1 }));
    pointer('pointerdown', bomb, { pointerType: 'touch', pointerId: 2, clientX: 300 });
    pointer('pointermove', bomb, { pointerType: 'touch', pointerId: 2, clientX: 100 });
    expect(takeChaseLook()).toBe(0);
    pointer('pointerup', bomb, { pointerType: 'touch', pointerId: 2 });

    // The minimap takes no touches: the canvas under it gets them.
    const minimap = document.createElement('div');
    minimap.setAttribute('aria-label', 'minimap');
    minimap.getBoundingClientRect = () => ({
      left: 500, top: 0, right: 620, bottom: 120, width: 120, height: 120, x: 500, y: 0,
    }) as DOMRect;
    document.body.appendChild(minimap);
    pointer('pointerdown', arena, { pointerType: 'touch', pointerId: 5, clientX: 560 });
    pointer('pointermove', arena, { pointerType: 'touch', pointerId: 5, clientX: 400 });
    expect(takeChaseLook()).toBe(0);
    pointer('pointerup', arena, { pointerType: 'touch', pointerId: 5 });

    pointer('pointerdown', arena, { pointerType: 'touch', pointerId: 3, clientX: 100 });
    // A second finger on the arena while the first drags is not a look.
    pointer('pointerdown', arena, { pointerType: 'touch', pointerId: 4, clientX: 100 });
    pointer('pointermove', arena, { pointerType: 'touch', pointerId: 4, clientX: 400 });
    pointer('pointermove', arena, { pointerType: 'touch', pointerId: 3, clientX: 160 });
    const side = Math.min(window.innerWidth, window.innerHeight);
    expect(takeChaseLook()).toBeCloseTo(touchLookRadians(60, side));
    pointer('pointerup', arena, { pointerType: 'touch', pointerId: 3 });
    pointer('pointermove', arena, { pointerType: 'touch', pointerId: 3, clientX: 300 });
    expect(takeChaseLook()).toBe(0);
  });

  it('pauses when the browser takes the mouse back, never when a menu lets it go', () => {
    const onLockLost = vi.fn();
    const { result, rerender } = renderHook(
      ({ enabled }) => useChaseLook({ enabled, speed: 1, onLockLost }),
      { initialProps: { enabled: true } }
    );
    pointer('pointerdown', arena, { pointerType: 'mouse' });
    expect(result.current).toBe(true);

    // Esc, or another window: the cursor is back and play must stop.
    act(() => { document.exitPointerLock(); });
    expect(result.current).toBe(false);
    expect(onLockLost).toHaveBeenCalledTimes(1);

    // A menu opens over a captured mouse: the cursor comes back, no pause.
    pointer('pointerdown', arena, { pointerType: 'mouse' });
    expect(result.current).toBe(true);
    rerender({ enabled: false });
    expect(lockElement).toBeNull();
    expect(result.current).toBe(false);
    expect(onLockLost).toHaveBeenCalledTimes(1);
    // And no click captures it while the menu is up.
    pointer('pointerdown', arena, { pointerType: 'mouse' });
    expect(lockElement).toBeNull();
  });
});
