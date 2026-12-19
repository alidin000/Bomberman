import * as THREE from 'three';
import { CITY_LOOKS, CityLookId, getLook } from '../../../../content/stageLooks';
import { PLAYER_SPAWNS } from '../../../../engine/constants';
import {
  CAMERA_BACK,
  CAMERA_HEIGHT,
  FRAME_MARGIN,
  WIDEST_SPREAD,
  cardsInTopRow,
  framingScaleFor,
  groupShift,
  hudInsets,
  hudLayout,
  hudZoom,
  maxFramingFor,
  screenX,
  screenY,
} from '../cameraFraming';
import { arenaFramePx, canvasHudInsets } from '../canvasInsets';
import { HudDevice, NO_HUD_DEVICE, NO_SAFE_AREA } from '../../../../input/touchLayout';
import { toWorld } from '../sceneSpace';
import {
  OPEN_SKY_MARGIN, SIDE_DEPTH_SHARE, StagePropInstance, placeStageProps, propKeepOut,
} from '../landmarkPlacement';
import { PROP_BASE_Y, stagePropLayers } from '../StageLandmarks';
import { buildLandmarkGeometry } from '../landmarkGeometry';

// The city looks' skylines on the 35x35 arena board, held to the rules the
// villages' skylines meet (landmarkPlacement.test.ts).
const MAP = 35;
const VIEW = { width: 1366, height: 768 };
const CITY_IDS = Object.keys(CITY_LOOKS) as CityLookId[];

function cameraFor(box: { minX: number; maxX: number; minY: number; maxY: number }): THREE.Vector3 {
  const insets = hudInsets(100, VIEW.width, VIEW.height);
  const aspect = VIEW.width / VIEW.height;
  const halfWidth = (box.maxX - box.minX) / 2;
  const halfDepth = (box.maxY - box.minY) / 2;
  const maxFraming = maxFramingFor(aspect, insets);
  const scale = framingScaleFor(halfWidth, halfDepth, aspect, insets, maxFraming);
  const shift = groupShift(scale, halfWidth, halfDepth, insets);
  const [x, , z] = toWorld((box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2);
  return new THREE.Vector3(x, CAMERA_HEIGHT * scale, z + shift + CAMERA_BACK * scale);
}

type Screen = { name: string; width: number; height: number; device: HudDevice };
const LAPTOP: Screen = { name: '1366x768', ...VIEW, device: NO_HUD_DEVICE };
const SCREENS: Screen[] = [
  LAPTOP,
  {
    name: '1920x1080', width: 1920, height: 1080, device: NO_HUD_DEVICE,
  },
  // Playwright's Pixel 7, with the touch controls up at their default size.
  {
    name: 'Pixel 7', width: 412, height: 839, device: { touch: 'medium', safe: NO_SAFE_AREA },
  },
];

/**
 * Where a point `h` cells above map cell (x, y) lands on screen (viewport
 * px) at round start: the canvas inside the arena frame, framed on the spawn
 * block as CameraRig frames a shared screen (two players or four, the box is
 * the same), as the gates measure it.
 */
function spawnViewPoint(
  x: number,
  y: number,
  h: number,
  screen: Screen = LAPTOP
): { px: number; py: number } {
  const frame = arenaFramePx(screen.width, screen.height, Boolean(screen.device.touch));
  const width = screen.width - 2 * frame;
  const height = screen.height - 2 * frame;
  const insets = canvasHudInsets(100, width, height, frame, screen.device);
  const aspect = width / height;
  const xs = PLAYER_SPAWNS.map((spawn) => spawn.x);
  const ys = PLAYER_SPAWNS.map((spawn) => spawn.y);
  const halfWidth = (Math.max(...xs) - Math.min(...xs)) / 2;
  const halfDepth = (Math.max(...ys) - Math.min(...ys)) / 2;
  const maxFraming = maxFramingFor(aspect, insets);
  const scale = framingScaleFor(halfWidth, halfDepth, aspect, insets, maxFraming);
  const aimX = (Math.max(...xs) + Math.min(...xs)) / 2;
  const aimY = (Math.max(...ys) + Math.min(...ys)) / 2
    + groupShift(scale, halfWidth, halfDepth, insets);
  return {
    px: frame + screenX(scale, x - aimX, y - aimY, h, aspect) * width,
    py: frame + screenY(scale, y - aimY, h) * height,
  };
}

/**
 * The HUD's match bar at 1366x768 (GameHUD.styles MissionStrip: 300 px wide,
 * centred, over the top edge) and the foot of the top row it shares with
 * two seats' cards: whatever stands in the bar's column above it is hidden.
 */
const MATCH_BAR = { left: VIEW.width / 2 - 150, right: VIEW.width / 2 + 150, bottom: 92 };

type Rect = { left: number; right: number; top: number; bottom: number };

/**
 * The HUD's panels over the arena at round start, in viewport px, as
 * GameHUD.styles and GameScreen.styles lay them out at 100% HUD size: the
 * match bar (MissionStrip), Pause (TopControls, 44 px, not zoomed), the
 * player cards (in their own row as wide as the screen, as four cards
 * nearly are; where they fit, two or three stand in the top row, 248 px
 * each, two on the left edge and one 60 px from the right, as measured in
 * Chromium) and the bottom band hudInsets keeps clear (the touch controls
 * on a phone).
 */
function hudPanels(screen: Screen): Rect[] {
  const { width: w, height: h, device } = screen;
  const zoom = hudZoom(100, w, h);
  const controls = {
    left: w - 8 - 44, right: w - 8, top: 8, bottom: 8 + 44,
  };
  const topRow = cardsInTopRow(100, w, h, Boolean(device.touch));
  const cardsTop = topRow ? 12 * zoom : Math.max(78 * zoom, 84);
  const bottomBand = {
    left: 0, right: w, top: h * (1 - hudInsets(100, w, h, device).bottom), bottom: h,
  };
  if (hudLayout(w, h) === 'phone') {
    // The bar is the clock cell alone, top left; mini cards are 99 px tall.
    const clock = {
      left: 12, right: 12 + 120, top: 12, bottom: 74,
    };
    const cards = {
      left: 0, right: w, top: cardsTop, bottom: cardsTop + 99 * zoom,
    };
    return [controls, bottomBand, clock, cards];
  }
  // 300 px wide and 62 tall (as measured in Chromium), centred, but sliding
  // left before it would reach Pause.
  const barLeft = zoom * Math.max(12, Math.min(w / zoom / 2 - 150, w / zoom - 300 - 112 / zoom));
  const bar = {
    left: barLeft, right: barLeft + 300 * zoom, top: 12 * zoom, bottom: 74 * zoom,
  };
  const cards = {
    left: 0, right: w, top: cardsTop, bottom: cardsTop + 80 * zoom,
  };
  if (topRow) {
    const leftCards = { ...cards, left: 12 * zoom, right: (12 + 2 * 248 + 8) * zoom };
    const rightCard = { ...cards, left: w - 60 - 248 * zoom, right: w - 60 };
    return [controls, bottomBand, bar, leftCards, rightCard];
  }
  return [controls, bottomBand, bar, cards];
}

function propBox(prop: StagePropInstance): THREE.Box3 {
  const [x, , z] = toWorld(prop.x, prop.y);
  return new THREE.Box3(
    new THREE.Vector3(x - prop.radius, PROP_BASE_Y, z - prop.halfDepth),
    new THREE.Vector3(x + prop.radius, PROP_BASE_Y + prop.height, z + prop.halfDepth)
  );
}

describe.each(CITY_IDS)('the %s skyline', (id) => {
  const look = getLook(id);
  const props = placeStageProps(look, MAP, MAP);
  const hero = look.landmarks.find((set) => set.anchor)!;

  it('stands its famous place once, square on, where its look anchors it', () => {
    expect(placeStageProps(look, MAP, MAP)).toEqual(props);
    const placed = props.filter((prop) => prop.kind === hero.kind);
    expect(placed).toHaveLength(1);
    expect(placed[0]).toMatchObject({
      sector: 'far', rotation: 0, famous: true, x: hero.anchor!.x,
    });
    // Past the board the city's outskirts stand (cityOutskirts.ts): the
    // skyline keeps no filler, only its famous place and Rome's pines.
    expect(props.filter((prop) => !prop.famous).every((prop) => prop.kind === 'umbrellaPine'))
      .toBe(true);
  });

  it('stands its silhouette in view at round start, clear of the HUD\'s match bar', () => {
    const [famous] = props.filter((prop) => prop.famous);
    // Half its height: the towers and roofs that make it recognisable, not its base.
    const { px, py } = spawnViewPoint(famous.x, famous.y, famous.height / 2);
    expect(px).toBeGreaterThan(0);
    expect(px).toBeLessThan(VIEW.width);
    expect(py).toBeGreaterThan(0);
    const underBar = py < MATCH_BAR.bottom && px > MATCH_BAR.left && px < MATCH_BAR.right;
    const seen = {
      id, px: Math.round(px), py: Math.round(py), underBar,
    };
    expect(seen).toMatchObject({ underBar: false });
  });

  it('leaves the sky behind its famous place open, so nothing merges with its silhouette', () => {
    const [famous] = props.filter((prop) => prop.famous);
    const behind = props.filter((prop) => !prop.famous && prop.sector === 'far' && prop.y < famous.y
      && Math.abs(prop.x - famous.x) < famous.radius + prop.radius + OPEN_SKY_MARGIN);
    expect(behind).toEqual([]);
  });

  it('keeps every footprint off the board and the near rows, in at most six draws', () => {
    const keepOut = propKeepOut(MAP, MAP);
    props.forEach((prop) => {
      if (prop.sector === 'far') expect(prop.y + prop.halfDepth).toBeLessThanOrEqual(keepOut.minY + 1e-9);
      else {
        const left = prop.x + prop.radius <= keepOut.minX + 1e-9;
        const right = prop.x - prop.radius >= keepOut.maxX - 1e-9;
        expect(left || right).toBe(true);
        expect(prop.y + prop.radius).toBeLessThanOrEqual((MAP - 1) * SIDE_DEPTH_SHARE + 1e-9);
      }
    });
    const layers = stagePropLayers(props);
    expect(layers.length).toBeLessThanOrEqual(6);
    expect(layers.filter((layer) => layer.famous)).toHaveLength(1);
  });

  it('shows its famous place from the spawns, and never hides a player behind scenery', () => {
    const camera = cameraFor({
      minX: 1, maxX: 1, minY: 1, maxY: 1,
    });
    const view = new THREE.PerspectiveCamera(48, VIEW.width / VIEW.height, 0.1, 200);
    view.position.copy(camera);
    view.lookAt(new THREE.Vector3(toWorld(1, 1)[0], 0, toWorld(1, 1)[2]));
    view.updateMatrixWorld();
    const [famous] = props.filter((prop) => prop.famous);
    const [wx, , wz] = toWorld(famous.x, famous.y);
    const seen = new THREE.Vector3(wx, PROP_BASE_Y + famous.height * 0.6, wz).project(view);
    expect(Math.abs(seen.x) < 1 && Math.abs(seen.y) < 1).toBe(true);

    const boxes = props.map(propBox);
    const spreads = [
      [[1, 1], [13, 8]],
      [[1, 1], [1 + WIDEST_SPREAD.halfWidth * 2, 1 + WIDEST_SPREAD.halfDepth * 2]],
      [[MAP - 2, 12]],
    ];
    spreads.forEach((players) => {
      const xs = players.map(([x]) => x);
      const ys = players.map(([, y]) => y);
      const eye = cameraFor({
        minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys),
      });
      players.forEach(([px, py]) => {
        const [x, , z] = toWorld(px, py);
        [0, 0.9, FRAME_MARGIN.head].forEach((h) => {
          const point = new THREE.Vector3(x, h, z);
          const toPoint = point.clone().sub(eye);
          const ray = new THREE.Ray(eye, toPoint.clone().normalize());
          const hit = new THREE.Vector3();
          boxes.forEach((box) => {
            const crossing = ray.intersectBox(box, hit);
            expect(!!crossing && crossing.distanceTo(eye) < toPoint.length()).toBe(false);
          });
        });
      });
    });
  });
});

const famousGeometry = (id: CityLookId) => {
  const look = getLook(id);
  const hero = look.landmarks.find((set) => set.anchor)!;
  return buildLandmarkGeometry(hero.kind, {
    body: hero.body, trim: hero.trim, accent: look.accent, pad: look.palette.groundA,
  });
};

describe('the city skylines\' famous places', () => {
  it.each(CITY_IDS)('%s: draws its famous place in a few hundred triangles', (id) => {
    // One merged draw each; the city's whole scenery budget is 50,000 over a village.
    expect(famousGeometry(id).getAttribute('position').count / 3).toBeLessThanOrEqual(1500);
  });

  it('stands Rome\'s Trajan\'s Market with its hollow toward the spawns and its tower on top', () => {
    expect(getLook('rome').landmarks.find((set) => set.anchor)?.kind).toBe('trajansMarket');
    const position = famousGeometry('rome').getAttribute('position');
    let top = { y: -Infinity, x: 0, z: 0 };
    let ends = -Infinity;
    let middle = -Infinity;
    for (let index = 0; index < position.count; index += 1) {
      const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)];
      if (y > top.y) top = { y, x, z };
      // The hemicycle's ground tier: its ends come nearer the camera than its middle.
      if (y < 0.7) {
        if (Math.abs(x) > 2) ends = Math.max(ends, z);
        if (Math.abs(x) < 0.3) middle = Math.max(middle, z);
      }
    }
    expect(ends).toBeGreaterThan(middle + 0.8);
    // The Torre delle Milizie: the highest point, off centre and behind.
    expect(top.y).toBeGreaterThan(3);
    expect(top.x).toBeGreaterThan(0.5);
    expect(top.z).toBeLessThan(-0.4);
  });

  // The tower is what tells Trajan's Market from the Colosseum on the board:
  // under the match bar, the curved tiers alone read as a second Colosseum.
  it('shows Rome\'s Torre delle Milizie clear of the HUD at round start, on a laptop, 1080p and a Pixel 7', () => {
    const [market] = placeStageProps(getLook('rome'), MAP, MAP).filter((prop) => prop.famous);
    const position = famousGeometry('rome').getAttribute('position');
    // The battlements and their cornice are the only parts above 2.9: their
    // middle is the tower's axis.
    let top = -Infinity;
    const axis = { x: 0, z: 0, count: 0 };
    for (let index = 0; index < position.count; index += 1) {
      top = Math.max(top, position.getY(index));
      if (position.getY(index) > 2.9) {
        axis.x += position.getX(index);
        axis.z += position.getZ(index);
        axis.count += 1;
      }
    }
    const at = (height: number, screen: Screen) => spawnViewPoint(
      market.x + (axis.x / axis.count) * market.scale,
      market.y + (axis.z / axis.count) * market.scale,
      PROP_BASE_Y + height * market.scale,
      screen
    );
    // Its top and its upper stage, 0.8 lower: more than the tip must show.
    const seen = SCREENS.flatMap((screen) => [top, top - 0.8].map((height) => {
      const { px, py } = at(height, screen);
      const frame = arenaFramePx(screen.width, screen.height, Boolean(screen.device.touch));
      const onCanvas = px > frame && px < screen.width - frame
        && py > frame && py < screen.height - frame;
      const underHud = hudPanels(screen).some((panel) => (
        px > panel.left && px < panel.right && py > panel.top && py < panel.bottom
      ));
      return {
        screen: screen.name, height, px: Math.round(px), py: Math.round(py), onCanvas, underHud,
      };
    }));
    seen.forEach((point) => expect(point).toMatchObject({ onCanvas: true, underHud: false }));
  });
});
