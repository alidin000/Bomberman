import React, { useEffect, useRef } from 'react';
import styled from '@emotion/styled';
import { GameEngineState } from '../../engine';
import { getChaseSteering } from '../../input/chaseSteering';
import { squareBlastStop } from '../../engine/villageSquare';
import { FORWARD_YAW } from './scene/chaseCamera';
import { blastPreviewCells, bombDetonationTimes } from './scene/bombFuse';
import { PLAYER_SLOT_COLORS } from './playerSlots';
import { arenaFramePx, canvasHudInsets } from './scene/canvasInsets';
import {
  HudExtras, HudLayout, ScreenInsets, compactHud, hudLayout,
} from './scene/cameraFraming';
import { coarsePointer, useHudDevice } from '../../input/touchMode';
import { HudDevice, touchPadReach } from '../../input/touchLayout';
import { getTouchPreferences } from '../../input/touchPreferences';
import { EASE_OUT, radius } from '../../theme/tokens';

// The chase camera sees ahead, not behind: this map shows the whole board,
// turned so its top is the way the camera looks (the up key's way). It is
// drawn on a 2D canvas a few times a second, off the 3D scene.

const MAP_PX = 132;
/**
 * On a narrow screen the map takes at most this share of its width: 27% of
 * the box it had inside the arena frame, 16 px narrower, now that a phone
 * played by touch has none, so the map's footprint stays as it was.
 */
const MAX_WIDTH_SHARE = 0.258;
const DRAW_EVERY_MS = 80;

// The house's night, stone, wood and mustard for the board; threats keep
// bright colours that no board colour shares.
const COLORS = {
  floor: '#2b221c',
  unexplored: '#0d0907',
  wall: '#8c7b67',
  box: '#a8713f',
  obstacle: '#c9b79a',
  powerUp: '#e0a526',
  explosion: '#f5821f',
  // Where a lit bomb's blast will reach; stronger in its last FUSE_URGENT_MS.
  lane: 'rgba(255, 77, 61, 0.34)',
  laneUrgent: 'rgba(255, 77, 61, 0.68)',
  // A bomb: an ink ball in a paper ring, as the fighters' rings are drawn.
  bombRing: '#fff8e7',
  bomb: '#17120f',
  monster: '#c084fc',
  boss: '#f43f5e',
};

// Bottom right with keys; with touch controls there, under the HUD's top
// band (the cards and buttons) on the right instead. Set as the screen changes.
// The board fills it to a 1 px paper keyline: no padding, square corners,
// and the board's own shape as it is turned.
const Frame = styled.div({
  position: 'absolute',
  right: 'calc(12px + env(safe-area-inset-right, 0px))',
  // The keyline counts in the width and height the loop sets.
  boxSizing: 'border-box',
  borderRadius: radius.none,
  background: 'rgba(23, 18, 15, 0.78)',
  border: '1px solid rgba(255, 248, 231, 0.72)',
  boxShadow: 'var(--shadow-1)',
  pointerEvents: 'none',
  zIndex: 5,
});

// Centred on the frame and turned about its centre, so a board turned a
// quarter fits the frame's swapped sides.
const MapCanvas = styled.canvas({
  position: 'absolute',
  left: '50%',
  top: '50%',
  transform: 'translate(-50%, -50%)',
  imageRendering: 'pixelated',
  // Reduce motion shortens every transition (index.css).
  transition: `transform 260ms ${EASE_OUT}`,
});

/** Where the map's frame stands in the scene box, in px; unset sides stay CSS's. */
export type MinimapPlace = {
  top?: number; bottom?: number; right?: number; left?: number; size: number;
};

/**
 * A phone in landscape: the pad's column (left, or right when left-handed)
 * and how far up from the box's bottom the pad ring reaches.
 */
export type MinimapPadColumn = { side: 'left' | 'right'; reach: number };
// The map's size there: at least 64 px, at most 104 px.
const PAD_COLUMN_MAP_PX = { min: 64, max: 104 };
// The room a place leaves round its `size`: the frame stands `size` + 12 px
// square at most, and the board fills all of it inside the 1 px keyline.
const FRAME_EXTRA_PX = 12;
const KEYLINE_PX = 1;

/**
 * The frame's outer width and height in CSS px for a `columns` x `rows`
 * board in a place of `size`, and the board's own (unturned) CSS size: its
 * long side fills the place's square inside the keyline, its short side
 * only what it needs, and the frame's sides swap while it is turned a
 * quarter.
 */
export function minimapFrame(
  size: number,
  columns: number,
  rows: number,
  quarterTurn: boolean
): { width: number; height: number; mapWidth: number; mapHeight: number } {
  const inner = size + FRAME_EXTRA_PX - 2 * KEYLINE_PX;
  const cell = inner / Math.max(columns, rows, 1);
  const mapWidth = Math.round(columns * cell);
  const mapHeight = Math.round(rows * cell);
  const across = mapWidth + 2 * KEYLINE_PX;
  const down = mapHeight + 2 * KEYLINE_PX;
  return {
    width: quarterTurn ? down : across,
    height: quarterTurn ? across : down,
    mapWidth,
    mapHeight,
  };
}

/**
 * The pad's column on a phone in landscape played by touch, for a scene box
 * inset `framePx` from a `width` x `height` screen (none on a phone:
 * canvasInsets arenaFramePx); null elsewhere.
 */
export function minimapPadColumn(
  device: HudDevice,
  width: number,
  height: number,
  leftHanded: boolean,
  framePx = 0
): MinimapPadColumn | null {
  if (!device.touch || compactHud(width, height, true) !== 'landscape') return null;
  return {
    side: leftHanded ? 'right' : 'left',
    reach: touchPadReach(device.touch) + device.safe.bottom - framePx,
  };
}

export function minimapPlace(
  box: { width: number; height: number },
  insets: ScreenInsets,
  touch: boolean,
  layout: HudLayout,
  padColumn: MinimapPadColumn | null = null
): MinimapPlace {
  const size = Math.min(MAP_PX, Math.floor(box.width * MAX_WIDTH_SHARE));
  if (!touch) return { bottom: Math.round(insets.bottom * box.height + 8), size };
  const top = Math.round(insets.top * box.height + 8);
  if (padColumn) {
    // A phone in landscape (GameHUD's compact row): the side columns are the
    // thumbs', so the map stands in the pad's, under the top row and above
    // the ring, clear of the open middle.
    const room = Math.floor(box.height - padColumn.reach - 8 - top - FRAME_EXTRA_PX);
    const padSize = Math.max(PAD_COLUMN_MAP_PX.min, Math.min(PAD_COLUMN_MAP_PX.max, room));
    // On the right, the frame's own CSS right (12 px in from the safe area).
    return padColumn.side === 'left' ? { top, left: 8, size: padSize } : { top, size: padSize };
  }
  if (layout !== 'short') return { top, size };
  // Short landscape screens with touch controls: P2's and P4's cards stand in
  // the right column just under the top band (GameHUD.styles SIDE_COLUMNS),
  // so the map stands inside that column, at the top of the open middle.
  return { top, right: Math.round(insets.side * box.width + 8), size };
}

function cellKind(cell: unknown): keyof typeof COLORS | null {
  if (cell === 'Wall') return 'wall';
  if (cell === 'Box') return 'box';
  if (cell === 'Empty' || cell === undefined) return null;
  if (typeof cell === 'string') return 'powerUp';
  if (cell && typeof cell === 'object' && 'ownerId' in cell && !('range' in cell)) return 'obstacle';
  return null;
}

/**
 * Draws the board, north up; the frame turns the canvas to the heading.
 * `cell` is in canvas px and need not be whole: each cell's edges round to
 * whole px, so cells meet with no seam and differ by 1 px at most.
 */
export function drawMinimap(
  context: CanvasRenderingContext2D,
  state: GameEngineState,
  chasedId: string,
  cell: number
): void {
  const height = state.map.length;
  const width = state.map[0]?.length ?? 0;
  const fogged = state.config.mode === 'solo';
  const visible = fogged ? new Set(state.fogOfWar.visible ?? []) : null;
  const explored = fogged ? new Set(state.fogOfWar.explored ?? []) : null;
  const seen = (x: number, y: number) => !visible || visible.has(`${x},${y}`);
  const edge = (index: number) => Math.round(index * cell);
  const fillCell = (x: number, y: number) => {
    context.fillRect(edge(x), edge(y), edge(x + 1) - edge(x), edge(y + 1) - edge(y));
  };
  context.clearRect(0, 0, edge(width), edge(height));
  const third = Math.max(1, Math.round(cell / 3));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const known = !explored || explored.has(`${x},${y}`) || seen(x, y);
      context.fillStyle = known ? COLORS.floor : COLORS.unexplored;
      fillCell(x, y);
      const kind = known ? cellKind(state.map[y][x]) : null;
      if (kind === 'powerUp') {
        context.fillStyle = COLORS.powerUp;
        const left = Math.round((x + 0.5) * cell - third / 2);
        const top = Math.round((y + 0.5) * cell - third / 2);
        context.fillRect(left, top, third, third);
      } else if (kind) {
        context.fillStyle = COLORS[kind];
        fillCell(x, y);
      }
    }
  }
  const dot = (x: number, y: number, size: number, color: string) => {
    context.beginPath();
    context.arc((x + 0.5) * cell, (y + 0.5) * cell, size, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
  };
  // Each lit bomb's lanes, chains included, as the 3D floor marks them: a
  // bomb behind the camera shows here how far it reaches, and how soon.
  const stop = squareBlastStop(state);
  const detonation = bombDetonationTimes(state.bombs, state.map, state.players, stop);
  blastPreviewCells(state.bombs, state.map, detonation, seen, stop).forEach((lane) => {
    context.fillStyle = lane.imminent ? COLORS.laneUrgent : COLORS.lane;
    fillCell(lane.x, lane.y);
  });
  context.fillStyle = COLORS.explosion;
  state.explosions.forEach((flame) => {
    if (seen(flame.x, flame.y)) fillCell(flame.x, flame.y);
  });
  state.bombs.forEach((bomb) => {
    if (!seen(bomb.x, bomb.y)) return;
    const size = Math.max(2.5, cell * 0.5);
    dot(bomb.x, bomb.y, size, COLORS.bombRing);
    dot(bomb.x, bomb.y, size * 0.68, COLORS.bomb);
  });
  state.monsters.forEach((monster) => {
    const x = Math.round(monster.x);
    const y = Math.round(monster.y);
    if (seen(x, y)) dot(monster.x, monster.y, cell * 0.36, COLORS.monster);
  });
  if (state.boss && seen(Math.round(state.boss.x), Math.round(state.boss.y))) {
    dot(state.boss.x, state.boss.y, cell * 0.7, COLORS.boss);
  }
  state.players.forEach((player, slot) => {
    if (!player.alive || player.id === chasedId) return;
    dot(player.x, player.y, cell * 0.42, PLAYER_SLOT_COLORS[slot % PLAYER_SLOT_COLORS.length]);
  });
  const chasedSlot = state.players.findIndex((player) => player.id === chasedId);
  const chased = state.players[chasedSlot];
  if (chased?.alive) {
    // The fighter the camera follows: a white ring, so it reads at a glance.
    dot(chased.x, chased.y, cell * 0.62, '#ffffff');
    dot(chased.x, chased.y, cell * 0.4, PLAYER_SLOT_COLORS[chasedSlot % PLAYER_SLOT_COLORS.length]);
  }
}

/**
 * Shown while the chase camera is behind a fighter (input/chaseSteering holds
 * its heading then), hidden otherwise.
 */
export function ChaseMinimap({
  readState,
  hudScale,
  extras,
}: {
  readState: () => GameEngineState | null;
  hudScale: number;
  extras: HudExtras;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const readRef = useRef(readState);
  readRef.current = readState;
  const device = useHudDevice();
  const layoutRef = useRef({ hudScale, extras, device });
  layoutRef.current = { hudScale, extras, device };

  useEffect(() => {
    let raf = 0;
    let lastDraw = -Infinity;
    // The CSS angle so far: turning by the short way needs the running total.
    let angle = 0;
    let shownSize = '';
    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      if (now - lastDraw < DRAW_EVERY_MS) return;
      lastDraw = now;
      const frame = frameRef.current;
      const canvas = canvasRef.current;
      const context = canvas?.getContext('2d');
      const state = readRef.current();
      const steering = getChaseSteering();
      const width = state?.map[0]?.length ?? 0;
      const height = state?.map.length ?? 0;
      if (!frame || !canvas || !context || !state || !steering || width === 0) {
        if (frame) frame.style.display = 'none';
        return;
      }
      frame.style.display = 'block';
      const box = frame.parentElement?.getBoundingClientRect();
      let mapPx = Math.min(MAP_PX, Math.floor((box?.width ?? MAP_PX * 4) * MAX_WIDTH_SHARE));
      if (box && box.height > 0) {
        const layout = layoutRef.current;
        const framePx = arenaFramePx(window.innerWidth, window.innerHeight, coarsePointer());
        const insets = canvasHudInsets(
          layout.hudScale,
          box.width,
          box.height,
          framePx,
          layout.device,
          layout.extras
        );
        // The touch controls own the bottom corners.
        const screenWidth = box.width + 2 * framePx;
        const screenHeight = box.height + 2 * framePx;
        const padColumn = minimapPadColumn(
          layout.device,
          screenWidth,
          screenHeight,
          getTouchPreferences().leftHanded,
          framePx
        );
        const place = minimapPlace(
          box,
          insets,
          Boolean(layout.device.touch),
          hudLayout(screenWidth, screenHeight),
          padColumn
        );
        const px = (value: number | undefined) => (value === undefined ? '' : `${value}px`);
        frame.style.top = px(place.top);
        frame.style.bottom = px(place.bottom);
        frame.style.right = px(place.right);
        // From the left, the map clears the safe area (a notch) as the
        // frame's CSS right does; the right side then no longer applies.
        frame.style.left = place.left === undefined
          ? '' : `calc(${place.left}px + env(safe-area-inset-left, 0px))`;
        if (place.left !== undefined) frame.style.right = 'auto';
        mapPx = place.size;
      }
      const target = (-FORWARD_YAW[steering.forward] * 180) / Math.PI;
      const shape = minimapFrame(mapPx, width, height, Math.abs(Math.round(target / 90)) % 2 === 1);
      frame.style.width = `${shape.width}px`;
      frame.style.height = `${shape.height}px`;
      // Drawn at the screen's own pixels: a 35-cell board 103 px across is
      // 2.94 px a cell, which whole CSS px cells would floor to 2 (70 px).
      const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
      const cell = (shape.mapWidth * dpr) / width;
      const size = `${shape.mapWidth}x${shape.mapHeight}@${dpr}`;
      if (size !== shownSize) {
        canvas.width = Math.round(shape.mapWidth * dpr);
        canvas.height = Math.round(height * cell);
        canvas.style.width = `${shape.mapWidth}px`;
        canvas.style.height = `${shape.mapHeight}px`;
        shownSize = size;
      }
      drawMinimap(context, state, steering.playerId, cell);
      // Turn the board so the camera's forward points up. Browser tests read
      // the heading (the way the up key walks) and the fighter's cell here.
      frame.dataset.heading = steering.forward;
      const fighter = state.players.find((player) => player.id === steering.playerId);
      if (fighter) frame.dataset.cell = `${Math.round(fighter.x)},${Math.round(fighter.y)}`;
      const diff = ((((target - angle) % 360) + 540) % 360) - 180;
      if (diff !== 0) {
        angle += diff;
        canvas.style.transform = `translate(-50%, -50%) rotate(${angle}deg)`;
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <Frame ref={frameRef} style={{ display: 'none' }} role="img" aria-label="minimap">
      <MapCanvas ref={canvasRef} />
    </Frame>
  );
}
