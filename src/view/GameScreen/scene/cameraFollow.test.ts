import * as THREE from 'three';
import {
  CAMERA_BACK,
  CAMERA_FOV_DEG,
  CAMERA_HEIGHT,
  CameraAim,
  FIGURE_HALF_WIDTH,
  FRAME_MARGIN,
  FramedPlayer,
  HudExtras,
  ScreenInsets,
  WIDEST_SPREAD,
  framedPlayers,
  framingScaleFor,
  groupBounds,
  groupFits,
  groupShift,
  keepInView,
  marginInView,
  maxFramingFor,
} from './cameraFraming';
import { arenaFramePx, canvasHudInsets } from './canvasInsets';
import { cameraFollowRate } from './motionFeel';
import { FAST_MOVE_REPEAT_MS, MOVE_REPEAT_MS } from '../../../hooks/engineLoop';
import { PLAYER_MOVE_STEP } from '../../../engine/grid';
import { HudDevice, NO_HUD_DEVICE, NO_SAFE_AREA } from '../../../input/touchLayout';

// The camera follow, frame by frame, as CameraRig runs it in play: aim at
// the players' box (plus the HUD shift) at the zoom that fits it, ease the
// aim and zoom toward that, then keepInView. Each frame a real three.js
// camera checks that every framed player, with FRAME_MARGIN round them, is
// clear of the HUD bands and the touch controls.

const FULL_SPEED = PLAYER_MOVE_STEP / (FAST_MOVE_REPEAT_MS / 1000); // 5.6 cells/s
const WALK_SPEED = PLAYER_MOVE_STEP / (MOVE_REPEAT_MS / 1000); // 3.6 cells/s
const FRAME_S = 1 / 60;

type View = { name: string; width: number; height: number; device: HudDevice };
const TOUCH: HudDevice = { touch: 'medium', safe: NO_SAFE_AREA };
const viewOf = (name: string, width: number, height: number, device = NO_HUD_DEVICE): View => ({
  name, width, height, device,
});
const VIEWS: View[] = [
  viewOf('1366x768', 1366, 768),
  viewOf('1920x1080', 1920, 1080),
  viewOf('412x915 phone', 412, 915, TOUCH),
  viewOf('915x412 phone', 915, 412, TOUCH),
];

// The canvas sits inside the arena frame, as in the game (none on a phone
// played by touch).
function screenFor(view: View, extras: HudExtras = {}) {
  const frame = arenaFramePx(view.width, view.height, Boolean(view.device.touch));
  const width = view.width - 2 * frame;
  const height = view.height - 2 * frame;
  const insets = canvasHudInsets(100, width, height, frame, view.device, extras);
  const aspect = width / height;
  return { insets, aspect, maxFraming: maxFramingFor(aspect, insets) };
}

function cameraAt(aim: CameraAim, aspect: number) {
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, aspect, 0.1, 1000);
  camera.position.set(aim.x, CAMERA_HEIGHT * aim.scale, aim.z + CAMERA_BACK * aim.scale);
  camera.lookAt(aim.x, 0, aim.z);
  camera.updateMatrixWorld();
  return camera;
}

/**
 * How far (screen fraction) the worst margin corner of any player pokes into
 * a band, or the worst corner of their figure into the side panels' column.
 */
function overshoot(camera: THREE.Camera, insets: ScreenInsets, players: FramedPlayer[]): number {
  let worst = 0;
  players.forEach(({ x, y }) => {
    const { panelLeft } = insets;
    if (panelLeft !== undefined) {
      [y - FIGURE_HALF_WIDTH, y + FIGURE_HALF_WIDTH].forEach((z) => {
        [0, FRAME_MARGIN.head].forEach((h) => {
          const ndc = new THREE.Vector3(x + FIGURE_HALF_WIDTH, h, z).project(camera);
          worst = Math.max(worst, (ndc.x + 1) / 2 - panelLeft);
        });
      });
    }
    [
      [x - FRAME_MARGIN.side, FRAME_MARGIN.head, y - FRAME_MARGIN.top],
      [x + FRAME_MARGIN.side, FRAME_MARGIN.head, y - FRAME_MARGIN.top],
      [x - FRAME_MARGIN.side, 0, y + FRAME_MARGIN.bottom],
      [x + FRAME_MARGIN.side, 0, y + FRAME_MARGIN.bottom],
    ].forEach(([px, h, pz]) => {
      const ndc = new THREE.Vector3(px, h, pz).project(camera);
      const sx = (ndc.x + 1) / 2;
      const sy = (1 - ndc.y) / 2;
      worst = Math.max(
        worst,
        insets.side - sx,
        sx - (1 - insets.side),
        insets.top - sy,
        sy - (1 - insets.bottom)
      );
    });
  });
  return worst;
}

/** Where the rig aims for this group: the box centre, shifted off the HUD, at its zoom. */
function targetFor(
  players: FramedPlayer[],
  aspect: number,
  insets: ScreenInsets,
  maxFraming: number
) {
  const box = groupBounds(players);
  const halfWidth = players.length > 1 ? (box.maxX - box.minX) / 2 : 0;
  const halfDepth = players.length > 1 ? (box.maxY - box.minY) / 2 : 0;
  const scale = framingScaleFor(halfWidth, halfDepth, aspect, insets, maxFraming);
  return {
    x: (box.minX + box.maxX) / 2,
    z: (box.minY + box.maxY) / 2 + groupShift(scale, halfWidth, halfDepth, insets),
    scale,
  };
}

type Script = (seconds: number) => FramedPlayer[];

/**
 * Runs `script` for `seconds` after a settled start; returns the worst
 * overshoot seen. Online (`ownSeat`) the camera frames as CameraRig does:
 * its own seat, and while that is down the others, or with the side panels
 * up the one nearest.
 */
function follow(
  view: View,
  script: Script,
  seconds: number,
  ownSeat: number | null = null,
  extras: HudExtras = {}
): number {
  const { insets, aspect, maxFraming } = screenFor(view, extras);
  const fits = (group: readonly FramedPlayer[]) => {
    if (insets.panelLeft !== undefined) return false;
    const box = groupBounds(group);
    const halfWidth = (box.maxX - box.minX) / 2;
    const halfDepth = (box.maxY - box.minY) / 2;
    return groupFits(maxFraming, halfWidth, halfDepth, aspect, insets);
  };
  const start = framedPlayers(script(0), ownSeat, fits);
  let pose = targetFor([...start], aspect, insets, maxFraming);
  let worst = 0;
  for (let frame = 0; frame <= Math.round(seconds / FRAME_S); frame += 1) {
    const players = [...framedPlayers(script(frame * FRAME_S), ownSeat, fits)];
    const target = targetFor(players, aspect, insets, maxFraming);
    const alpha = 1 - Math.exp(-FRAME_S * cameraFollowRate(pose.scale));
    pose = {
      x: pose.x + (target.x - pose.x) * alpha,
      z: pose.z + (target.z - pose.z) * alpha,
      scale: pose.scale + (target.scale - pose.scale) * alpha,
    };
    pose = keepInView(pose, target, groupBounds(players), aspect, insets, maxFraming);
    worst = Math.max(worst, overshoot(cameraAt(pose, aspect), insets, players));
  }
  return worst;
}

const run = (from: number, speed: number, seconds: number, limit: number) => (
  from + Math.sign(speed) * Math.min(Math.abs(speed) * seconds, limit)
);
const at = (x: number, y: number, alive = true): FramedPlayer => ({ x, y, alive });

// The engine's widest spread: 12x8 cells, 18x12 while escaping (players.ts).
const ESCAPE_X = WIDEST_SPREAD.halfWidth * 2;
const ESCAPE_Y = WIDEST_SPREAD.halfDepth * 2;

const SCENARIOS: [string, Script, number][] = [
  ['two players settled at the widest spread', () => [at(1, 1), at(1 + ESCAPE_X, 1 + ESCAPE_Y)], 1],
  ['three players settled 12x8 apart', () => [at(1, 1), at(13, 9), at(1, 9)], 1],
  ['two players running apart across the screen', (t) => [
    at(run(20, -FULL_SPEED, t, ESCAPE_X / 2), 10), at(run(20, FULL_SPEED, t, ESCAPE_X / 2), 10),
  ], 2.5],
  ['two players running apart up and down', (t) => [
    at(20, run(20, -FULL_SPEED, t, ESCAPE_Y / 2)), at(20, run(20, FULL_SPEED, t, ESCAPE_Y / 2)),
  ], 2],
  ['two players running apart diagonally', (t) => [
    at(run(20, -FULL_SPEED, t, ESCAPE_X / 2), run(20, -FULL_SPEED, t, ESCAPE_Y / 2)),
    at(run(20, FULL_SPEED, t, ESCAPE_X / 2), run(20, FULL_SPEED, t, ESCAPE_Y / 2)),
  ], 2.5],
  ['one running toward the camera from one standing', (t) => [
    at(20, 1), at(20, run(1, FULL_SPEED, t, ESCAPE_Y)),
  ], 3],
  ['one running up the map from one standing', (t) => [
    at(20, 1 + ESCAPE_Y), at(20, run(1 + ESCAPE_Y, -FULL_SPEED, t, ESCAPE_Y)),
  ], 3],
  ['one running off sideways, turning back and off again', (t) => {
    const leg = t % 2;
    const out = leg < 1 ? leg : 2 - leg;
    return [at(1, 5), at(1 + ESCAPE_X - FULL_SPEED + FULL_SPEED * out, 5)];
  }, 6],
  ['walkers drifting apart to the 12x8 limit', (t) => [
    at(run(20, -WALK_SPEED, t, 6), run(20, -WALK_SPEED, t, 4)),
    at(run(20, WALK_SPEED, t, 6), run(20, WALK_SPEED, t, 4)),
  ], 2.5],
  ['three players: the far one is knocked out', (t) => [
    at(1, 1), at(13, 9), at(1 + ESCAPE_X, 1 + ESCAPE_Y, t < 0.5),
  ], 2],
  ['three players: the middle one falls and the others run apart', (t) => [
    at(run(19, -FULL_SPEED, t, ESCAPE_X / 2 - 1), 10),
    at(20, 10, t < 0.2),
    at(run(21, FULL_SPEED, t, ESCAPE_X / 2 - 1), 10),
  ], 2.5],
  ['a player back in play joins one at the far edge', (t) => [
    at(1 + ESCAPE_X, 13), at(1, 1, t >= 0.5),
  ], 2],
];

describe('camera follow in play', () => {
  const cases = VIEWS.flatMap((view) => SCENARIOS.map(
    ([label, script, seconds]) => [view.name, label, view, script, seconds] as const
  ));
  it.each(cases)('at %s keeps %s and their margins on screen every frame', (
    _name,
    _label,
    view,
    script,
    seconds
  ) => {
    // Under 0.2% of the screen: the bisection's rounding, not a cut-off margin.
    expect(follow(view, script, seconds)).toBeLessThan(0.002);
  });
});

// Online the camera follows its own seat, under the match bar and, in
// campaigns and raids, beside the boss and mission panels. A fallen raider
// regroups in the arena corner farthest from the boss (engine/bossRaid.ts):
// their figure jumps across the arena, and so does the target of a camera
// that switches to the nearest player while its own is down.
const jump = (from: FramedPlayer, to: FramedPlayer, atSeconds: number): Script => (t) => [
  t < atSeconds ? from : to,
];
const ONLINE_SCENARIOS: [string, Script][] = [
  ['its player running right, then down, at full speed', (t) => [
    at(run(20, FULL_SPEED, Math.min(t, 1.5), 8), run(10, FULL_SPEED, Math.max(0, t - 1.5), 8)),
  ]],
  ['its player regrouping in the far top-right corner', jump(at(8, 14), at(22, 3), 0.5)],
  ['its player regrouping in the far bottom-right corner', jump(at(8, 3), at(22, 14), 0.5)],
  ['its player regrouping in the far bottom-left corner', jump(at(22, 3), at(8, 14), 0.5)],
  ['the nearest player across the arena once its own is down', (t) => [
    at(8, 14, t < 0.5), at(22, 3), at(30, 20),
  ]],
];

describe('camera follow in online play', () => {
  const rooms: [string, HudExtras][] = [
    ['an arena room', { matchBar: true }],
    ['a raid', { matchBar: true, sidePanels: true }],
  ];
  const cases = VIEWS.flatMap((view) => rooms.flatMap(([room, extras]) => ONLINE_SCENARIOS.map(
    ([label, script]) => [view.name, room, label, view, extras, script] as const
  )));
  it.each(cases)('at %s in %s keeps %s clear of the HUD every frame', (
    _name,
    _room,
    _label,
    view,
    extras,
    script
  ) => {
    expect(follow(view, script, 3, 0, extras)).toBeLessThan(0.002);
  });
});

describe('keepInView', () => {
  const view = VIEWS[0];
  const { insets, aspect, maxFraming } = screenFor(view);
  const spread = [at(1, 1), at(13, 9)];
  const target = targetFor(spread, aspect, insets, maxFraming);
  const group = groupBounds(spread);

  it('leaves a pose that already shows everyone alone, so the easing stays smooth', () => {
    const roomy = { ...target, scale: target.scale + 0.1 };
    expect(keepInView(roomy, target, group, aspect, insets, maxFraming)).toEqual(roomy);
  });

  it('zooms a lagging pose out just far enough, without moving the aim', () => {
    // Trailing 3 cells: P2's margin is off the right edge at this zoom.
    const lagging = { ...target, x: target.x - 3, scale: target.scale };
    expect(marginInView(lagging, group, aspect, insets)).toBe(false);
    const kept = keepInView(lagging, target, group, aspect, insets, maxFraming);
    expect(kept.x).toBe(lagging.x);
    expect(kept.z).toBe(lagging.z);
    expect(kept.scale).toBeGreaterThan(target.scale);
    expect(marginInView(kept, group, aspect, insets)).toBe(true);
    expect(marginInView({ ...kept, scale: kept.scale - 0.01 }, group, aspect, insets)).toBe(false);
  });

  it('moves the aim only when even the widest zoom cannot hold the group', () => {
    const escape = [at(1, 1), at(1 + ESCAPE_X, 1 + ESCAPE_Y)];
    const wide = targetFor(escape, aspect, insets, maxFraming);
    // Trailing 9 cells: half the group is past the edge even fully zoomed out.
    const lagging = { ...wide, x: wide.x - 9, scale: 1 };
    expect(marginInView({ ...lagging, scale: maxFraming }, groupBounds(escape), aspect, insets))
      .toBe(false);
    const kept = keepInView(lagging, wide, groupBounds(escape), aspect, insets, maxFraming);
    expect(kept.scale).toBe(maxFraming);
    expect(kept.x).toBeGreaterThan(lagging.x);
    expect(kept.x).toBeLessThan(wide.x);
    expect(marginInView(kept, groupBounds(escape), aspect, insets)).toBe(true);
  });

  it('centres a group too wide for any zoom at the widest one', () => {
    const tooWide = [at(0, 0), at(60, 0)];
    const centre = { x: 30, z: 0, scale: maxFraming };
    const kept = keepInView(
      { x: 0, z: 0, scale: 1 },
      centre,
      groupBounds(tooWide),
      aspect,
      insets,
      maxFraming
    );
    expect(kept).toEqual(centre);
  });
});

describe('framedPlayers', () => {
  const players = [at(1, 1), at(30, 20), at(4, 2)];
  const fitsAll = () => true;
  const fitsNone = () => false;

  it('frames every player in play on a shared screen', () => {
    expect(framedPlayers(players, null, fitsNone)).toEqual(players);
    const fallen = [at(1, 1, false), at(30, 20), at(4, 2)];
    expect(framedPlayers(fallen, null, fitsNone)).toEqual([fallen[1], fallen[2]]);
  });

  it('frames everyone once nobody is left in play', () => {
    const allDown = players.map((player) => ({ ...player, alive: false }));
    expect(framedPlayers(allDown, null, fitsAll)).toEqual(allDown);
  });

  it('online, frames only this browser’s seat while it is in play', () => {
    expect(framedPlayers(players, 1, fitsAll)).toEqual([players[1]]);
  });

  it('online, watches the others once its own player is down, if they fit', () => {
    const down = [at(1, 1), at(30, 20, false), at(4, 2)];
    expect(framedPlayers(down, 1, fitsAll)).toEqual([down[0], down[2]]);
  });

  it('online, follows the nearest player to where it fell when the others do not fit', () => {
    const down = [at(1, 1), at(30, 20), at(5, 3, false)];
    expect(framedPlayers(down, 2, fitsNone)).toEqual([down[0]]);
  });
});
