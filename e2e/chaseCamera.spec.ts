import type { Locator, Page } from '@playwright/test';
import {
  expect, openCpuBattle, test, waitForLiveRound,
} from './fixtures';

// The chase camera (Settings: "Chase camera"): low behind the one human
// fighter, with a minimap for what is behind them.

test('the chase camera follows the human against a CPU and shows the minimap', { tag: '@phone' }, async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('shinobiGamePreferences', JSON.stringify({ cameraView: 'chase' }));
  });
  await openCpuBattle(page);
  await waitForLiveRound(page);

  const minimap = page.getByRole('img', { name: 'minimap' });
  await expect(minimap).toBeVisible();
  // It stays clear of both player cards, and still does with the phone
  // turned on its side, where P2's card stands in the right column.
  const coversACard = async () => {
    const map = await minimap.boundingBox();
    const cards = await page.getByRole('group', { name: /^P[12] / }).all();
    const boxes = await Promise.all(cards.map((card) => card.boundingBox()));
    expect(boxes).toHaveLength(2);
    return boxes.some((box) => !!map && !!box
      && map.x < box.x + box.width && box.x < map.x + map.width
      && map.y < box.y + box.height && box.y < map.y + map.height);
  };
  expect(await coversACard(), 'the minimap covers a player card').toBe(false);
  await page.setViewportSize({ width: 915, height: 412 });
  // The map takes its new place on its next draws (every 80 ms).
  await page.waitForTimeout(500);
  expect(await coversACard(), 'the minimap covers a player card on its side').toBe(false);
});

// Pillars on every other cell and no crates, so the walks below are clear.
const PILLARS = [
  'WWWWWWWWWWWWWWW',
  'W             W',
  'W W W W W W W W',
  'W             W',
  'W W W W W W W W',
  'W             W',
  'W W W W W W W W',
  'W             W',
  'W W W W W W W W',
  'W             W',
  'W W W W W W W W',
  'W             W',
  'WWWWWWWWWWWWWWW',
].map((row) => row.split(''));

/** A 1v1 against a CPU on PILLARS with the chase camera on, up to GO. */
async function openChaseMatch(page: Page) {
  await page.addInitScript(({ rows }) => {
    localStorage.setItem('shinobiGamePreferences', JSON.stringify({ cameraView: 'chase' }));
    localStorage.setItem('selectedMap', JSON.stringify(rows));
    localStorage.setItem('gameSetup', JSON.stringify({
      mode: 'local',
      selectedCharacters: ['naruto', 'sasuke'],
      selectedUpgrade: 'none',
      rounds: '1',
      controllers: ['human', 'cpu-easy'],
    }));
  }, { rows: PILLARS });
  await page.goto('/game/2/1/pillars');
  await waitForLiveRound(page);
  const minimap = page.getByRole('img', { name: 'minimap' });
  // P1 starts in the top-left corner, the camera looking down the board,
  // so the left key walks east.
  await expect(minimap).toHaveAttribute('data-heading', 'down');
  await expect(minimap).toHaveAttribute('data-cell', '1,1');
  return minimap;
}

const column = async (minimap: Locator) => Number((await minimap.getAttribute('data-cell'))?.split(',')[0]);

test('tracking: the camera comes round as soon as the fighter walks a new way', async ({ page }) => {
  const minimap = await openChaseMatch(page);
  // One cell east is enough (round 4's lazy follow waited for a cell and a half).
  await page.keyboard.down('a');
  await expect.poll(() => column(minimap)).toBeGreaterThanOrEqual(2);
  await page.keyboard.up('a');
  await expect(minimap).toHaveAttribute('data-heading', 'right');
});

test('free look: the right stick turns the camera off the walk, and R puts it behind', async ({ page }) => {
  // A stub pad (Playwright has none), read once a frame by the pad poll.
  await page.addInitScript(() => {
    const pad = {
      id: 'stub pad',
      index: 0,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    };
    (window as unknown as { stubPad: typeof pad }).stubPad = pad;
    navigator.getGamepads = () => [pad as unknown as Gamepad];
  });
  const minimap = await openChaseMatch(page);
  const tilt = (x: number) => page.evaluate((value) => {
    (window as unknown as { stubPad: { axes: number[] } }).stubPad.axes[2] = value;
  }, x);
  // Held left until the view is past the keys' halfway point: it looks east.
  // A part tilt (100 degrees a second) leaves time to see it there.
  await tilt(-0.6);
  await expect(minimap).toHaveAttribute('data-heading', 'right');
  await tilt(0);
  await expect(page.getByRole('status').filter({ hasText: 'Free look' })).toBeVisible();

  // The camera's right is south now: the fighter walks two cells that way
  // and the view stays where the stick left it.
  await page.keyboard.down('d');
  await expect.poll(async () => (await minimap.getAttribute('data-cell'))?.split(',')[1]).toBe('3');
  await page.keyboard.up('d');
  await expect(minimap).toHaveAttribute('data-heading', 'right');

  // R: behind the fighter, who faces south.
  await page.keyboard.press('r');
  await expect(minimap).toHaveAttribute('data-heading', 'down');
  await expect(page.getByRole('status').filter({ hasText: 'Free look' })).toBeHidden();
});

test('mouse: a click on the arena captures it, and losing it pauses the match', async ({ page }) => {
  await openChaseMatch(page);
  const hint = page.getByRole('status').filter({ hasText: 'Click the arena' });
  await expect(hint).toBeVisible();
  await page.locator('[data-chase-arena] canvas').click();
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.tagName ?? null))
    .toBe('CANVAS');
  await expect(hint).toBeHidden();
  // The browser takes the mouse back (Esc, another window): play stops
  // with the cursor free for the menu, never a hidden cursor over live play.
  await page.evaluate(() => document.exitPointerLock());
  await expect(page.getByRole('button', { name: 'resume game' })).toBeVisible();
  expect(await page.evaluate(() => document.pointerLockElement)).toBeNull();
});

test('two thumbs on a phone: one walks on the stick while the other drags the view, then Behind', { tag: '@phone' }, async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch free look is for touch screens');
  const minimap = await openChaseMatch(page);
  const viewport = page.viewportSize()!;
  const cdp = await page.context().newCDPSession(page);
  const touch = (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    points: { x: number; y: number; id: number }[]
  ) => (
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  );
  // The left thumb lands low on the left (the stick's zone) and pushes left:
  // the camera's left, east. The camera comes round behind the walk.
  const stick = { x: 90, y: viewport.height - 110, id: 1 };
  const held = { ...stick, x: stick.x - 50 };
  await touch('touchStart', [stick]);
  await touch('touchMove', [held]);
  await expect(minimap).toHaveAttribute('data-heading', 'right');
  const before = await column(minimap);
  // The right thumb lands on the open arena and drags right while the left
  // still walks: the view turns past south, so the keys follow it there.
  const look = { x: viewport.width * 0.45, y: viewport.height * 0.4, id: 2 };
  await touch('touchStart', [held, look]);
  for (let step = 1; step <= 6; step += 1) {
    // eslint-disable-next-line no-await-in-loop
    await touch('touchMove', [held, { ...look, x: look.x + step * 35 }]);
  }
  // The stick kept its press (east) and its walk under the other thumb.
  await expect(page.locator('[data-touch-stick]')).toHaveAttribute('data-held', 'left');
  await expect.poll(() => column(minimap)).toBeGreaterThan(before);
  await touch('touchEnd', []);
  await expect(minimap).toHaveAttribute('data-heading', 'down');

  // Behind puts the camera back behind the fighter, who faces east.
  const behind = page.getByRole('button', { name: 'camera behind you' });
  await expect(behind).toBeVisible();
  const box = (await behind.boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 3 };
  await touch('touchStart', [at]);
  await touch('touchEnd', []);
  await expect(minimap).toHaveAttribute('data-heading', 'right');
  await expect(behind).toBeHidden();
});

// In a city the chase view's buildings stand taller than the overhead
// view's and often hide a bomb, so the danger shows on the floor instead:
// the fighter's own tile turns red while a blast will reach it.
test('danger: a lit bomb turns the fighter\'s own tile red, then stronger, with no late shader', async ({ page }) => {
  type Probe = {
    e2eProgramLinks?: number[];
    __bombermanChase?: { danger: string; opacity: number };
  };
  await page.addInitScript(() => {
    const links: number[] = [];
    (window as Probe).e2eProgramLinks = links;
    [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype].forEach((proto) => {
      const target = proto;
      const link = target.linkProgram;
      target.linkProgram = function linkProgram(program) {
        links.push(performance.now());
        return link.call(this, program);
      };
    });
    localStorage.setItem('shinobiGamePreferences', JSON.stringify({ cameraView: 'chase' }));
    localStorage.setItem('gameSetup', JSON.stringify({
      mode: 'local',
      selectedCharacters: ['naruto', 'sasuke'],
      selectedUpgrade: 'none',
      rounds: '1',
      controllers: ['human', 'cpu-easy'],
    }));
  });
  // `?perf` publishes what the tile drew (window.__bombermanChase).
  await page.goto('/game/2/1/rome?perf');
  await waitForLiveRound(page);
  const linked = await page.evaluate(() => (window as Probe).e2eProgramLinks!.length);
  const tile = () => page.evaluate(() => (
    // eslint-disable-next-line no-underscore-dangle
    (window as Probe).__bombermanChase ?? { danger: 'none', opacity: 0 }
  ));
  expect((await tile()).danger).toBe('none');

  // P1 lights a bomb under their own feet and stays on it.
  await page.keyboard.press('2');
  await expect.poll(async () => (await tile()).danger).toBe('reach');
  expect((await tile()).opacity).toBeGreaterThan(0.3);
  await expect.poll(async () => (await tile()).danger).toBe('urgent');
  expect((await tile()).opacity).toBeGreaterThan(0.5);
  expect(await page.evaluate(() => (window as Probe).e2eProgramLinks!.length)).toBe(linked);
});
