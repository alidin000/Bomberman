import * as THREE from 'three';
import { FIGURE_HALF_WIDTH, FRAME_MARGIN, ScreenInsets } from './cameraFraming';

/**
 * What the `?perf` probe (PerfProbe) publishes about the camera, so browser
 * tests can check the framing the renderer really draws.
 */
export type BombermanCameraProbe = {
  /** Ids of the players the camera frames now. */
  framed: string[];
  /** Live-play frames checked (no shake, no boss or board overview)... */
  liveFrames: number;
  /** ...and those where a framed player or their margin left the view, or a panel covered them. */
  marginMisses: number;
  /** The HUD the camera keeps players clear of, as canvas fractions. */
  insets: ScreenInsets | null;
};

declare global {
  interface Window {
    __bombermanCamera?: BombermanCameraProbe;
  }
}

/** A framed player in world space (x across, z down the map). */
export type ProbedPlayer = { id: string; x: number; z: number };

const point = new THREE.Vector3();

function clearOfHud(
  camera: THREE.Camera,
  insets: ScreenInsets,
  x: number,
  h: number,
  z: number
): boolean {
  point.set(x, h, z).project(camera);
  const screenX = (point.x + 1) / 2;
  const screenY = (1 - point.y) / 2;
  // Half a percent: the rig fits the margin to the inset exactly.
  const slack = 0.005;
  return screenX >= insets.side - slack && screenX <= 1 - insets.side + slack
    && screenY >= insets.top - slack && screenY <= 1 - insets.bottom + slack;
}

/** Whether a figure (its cell, FRAME_MARGIN.head up) stands left of the side panels. */
function clearOfPanels(camera: THREE.Camera, panelLeft: number, x: number, z: number): boolean {
  return [z - FIGURE_HALF_WIDTH, z + FIGURE_HALF_WIDTH].every((pz) => (
    [0, FRAME_MARGIN.head].every((h) => {
      point.set(x + FIGURE_HALF_WIDTH, h, pz).project(camera);
      return (point.x + 1) / 2 <= panelLeft + 0.005;
    })
  ));
}

/** Records this frame for the probe; `checked` frames also test every framed player. */
export function probeCamera(
  camera: THREE.Camera,
  insets: ScreenInsets,
  framed: readonly ProbedPlayer[],
  checked: boolean
): void {
  /* eslint-disable no-underscore-dangle */
  const probe = window.__bombermanCamera ?? {
    framed: [], liveFrames: 0, marginMisses: 0, insets: null,
  };
  window.__bombermanCamera = probe;
  /* eslint-enable no-underscore-dangle */
  probe.framed = framed.map((player) => player.id);
  probe.insets = insets;
  if (!checked) return;
  camera.updateMatrixWorld();
  probe.liveFrames += 1;
  const { side, top, bottom } = FRAME_MARGIN;
  const missed = framed.some(({ x, z }) => ![
    [x - side, FRAME_MARGIN.head, z - top],
    [x + side, FRAME_MARGIN.head, z - top],
    [x - side, 0, z + bottom],
    [x + side, 0, z + bottom],
  ].every(([px, h, pz]) => clearOfHud(camera, insets, px, h, pz))
    || (insets.panelLeft !== undefined && !clearOfPanels(camera, insets.panelLeft, x, z)));
  if (missed) probe.marginMisses += 1;
}
