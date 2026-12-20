import { HudDevice, NO_HUD_DEVICE } from '../../../input/touchLayout';
import {
  HudExtras, ScreenInsets, compactHud, hudInsets,
} from './cameraFraming';

/**
 * Width of the paper frame around the arena (GameScreen.styles: the scene
 * container is inset by this much on every side). The frame used to be an
 * 8 px ring drawn over the canvas; the canvas now sits inside it instead.
 */
export const ARENA_FRAME_PX = 8;

/**
 * The frame on a `width` x `height` screen (the viewport the HUD's media
 * queries read): none on a phone (a phone-sized layout, compactHud, with a
 * coarse primary pointer), where the arena runs to the screen's edges and
 * the HUD keeps to the safe areas; ARENA_FRAME_PX elsewhere. It follows the
 * device, not touch mode, so a key pressed mid-match does not resize the
 * arena under the camera. GameScreen.styles draws the same.
 */
export function arenaFramePx(width: number, height: number, coarsePointer: boolean): number {
  return compactHud(width, height, coarsePointer) ? 0 : ARENA_FRAME_PX;
}

/**
 * hudInsets() measures the HUD on the viewport, but the camera frames the
 * canvas, which is ARENA_FRAME_PX smaller on every side. Picks the HUD layout
 * from the viewport size (the HUD's media queries do too) and converts its
 * bands to fractions of the canvas, so players stay where they were on
 * screen, clear of the HUD.
 */
export function canvasHudInsets(
  hudScale: number,
  canvasWidth: number,
  canvasHeight: number,
  framePx: number = ARENA_FRAME_PX,
  device: HudDevice = NO_HUD_DEVICE,
  extras: HudExtras = {}
): ScreenInsets {
  const viewWidth = canvasWidth + 2 * framePx;
  const viewHeight = canvasHeight + 2 * framePx;
  const view = hudInsets(hudScale, viewWidth, viewHeight, device, extras);
  const toCanvas = (fraction: number, viewPx: number, canvasPx: number) => (
    Math.max(0, (fraction * viewPx - framePx) / Math.max(canvasPx, 1))
  );
  const insets: ScreenInsets = {
    top: toCanvas(view.top, viewHeight, canvasHeight),
    bottom: toCanvas(view.bottom, viewHeight, canvasHeight),
    side: toCanvas(view.side, viewWidth, canvasWidth),
  };
  if (view.panelLeft !== undefined) {
    // Measured from the left edge, so the frame comes off it the same way.
    insets.panelLeft = (view.panelLeft * viewWidth - framePx) / Math.max(canvasWidth, 1);
  }
  return insets;
}
