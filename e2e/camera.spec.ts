import type { Page } from '@playwright/test';
import type { BombermanCameraProbe } from '../src/view/GameScreen/scene/cameraProbe';
import {
  expect, openCpuBattle, test, waitForLiveRound,
} from './fixtures';

// The camera as the renderer draws it. With `?perf` the scene publishes who
// the camera frames and, for every frame of play, whether a framed player or
// their margin left the screen or slid under the HUD.

async function cameraProbe(page: Page): Promise<BombermanCameraProbe | null> {
  // eslint-disable-next-line no-underscore-dangle
  return page.evaluate(() => window.__bombermanCamera ?? null);
}

/** Frames of play the probe has checked so far. */
async function liveFrames(page: Page): Promise<number> {
  return (await cameraProbe(page))?.liveFrames ?? 0;
}

// `?perf` is read when the match code loads: load the match address itself
// with it (online, that is a reload the seat resumes from).
async function reloadWithProbe(page: Page) {
  await page.goto(`${new URL(page.url()).pathname}?perf`);
}

// The HUD drawn over the arena in play: the online match bar, the match
// strip, the player cards, a campaign's or raid's boss and mission panels
// (or their one line on phones), the sudden-death banner and the touch
// controls.
const HUD_SELECTORS = [
  '[aria-label="online match status"]',
  '[aria-label="match status"]',
  'section[role="group"][aria-label^="P"]',
  '[aria-label$="boss status"]',
  '[aria-label="mission objectives"]',
  '[aria-label="mission objective"]',
  '[aria-label="sudden death"]',
  '[data-touch-button]',
  '[data-touch-pad] + *',
];

/**
 * The HUD on screen now that lies outside every band the camera keeps
 * players out of (the probe's insets: canvas fractions), by its label.
 */
async function hudOutsideBands(page: Page): Promise<string[]> {
  return page.evaluate((selectors) => {
    // eslint-disable-next-line no-underscore-dangle
    const insets = window.__bombermanCamera?.insets;
    const canvas = document.querySelector('canvas')?.getBoundingClientRect();
    if (!insets || !canvas) return ['no camera probe'];
    // Within a CSS pixel: the bands are measured, then rounded by layout.
    const slackX = 1.5 / canvas.width;
    const slackY = 1.5 / canvas.height;
    return selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)))
      .filter((element) => {
        const box = element.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return false;
        const left = (box.left - canvas.left) / canvas.width;
        const right = (box.right - canvas.left) / canvas.width;
        const top = (box.top - canvas.top) / canvas.height;
        const bottom = (box.bottom - canvas.top) / canvas.height;
        const inBand = bottom <= insets.top + slackY
          || top >= 1 - insets.bottom - slackY
          || right <= insets.side + slackX
          || left >= 1 - insets.side - slackX
          || (insets.panelLeft !== undefined && left >= insets.panelLeft - slackX);
        return !inBand;
      })
      .map((element) => element.getAttribute('aria-label') ?? element.outerHTML.slice(0, 60));
  }, HUD_SELECTORS);
}

/** Holds a movement key for `ms`, so the player runs across the arena. */
async function runFor(page: Page, key: string, ms: number) {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

test('a local match frames both fighters and keeps them on screen as one runs off', { tag: '@phone' }, async ({ page }) => {
  await openCpuBattle(page);
  await reloadWithProbe(page);
  await waitForLiveRound(page);

  await expect.poll(() => liveFrames(page), { timeout: 60_000 }).toBeGreaterThan(0);
  expect((await cameraProbe(page))?.framed).toEqual(['player1', 'player2']);
  const before = await liveFrames(page);
  await runFor(page, 'd', 1500);
  await runFor(page, 's', 1500);
  await expect.poll(() => liveFrames(page)).toBeGreaterThan(before);
  expect((await cameraProbe(page))?.marginMisses).toBe(0);
});

test('a phone turned on its side keeps the arena clear and lets go of the controls', { tag: '@phone' }, async ({ page, isMobile }) => {
  test.skip(!isMobile, 'The compact HUD is for touch screens');
  await openCpuBattle(page);
  await reloadWithProbe(page);
  await waitForLiveRound(page);
  await expect.poll(() => liveFrames(page), { timeout: 60_000 }).toBeGreaterThan(0);
  expect(await hudOutsideBands(page)).toEqual([]);

  // A thumb holds the pad to the right while the phone turns.
  const ring = page.locator('[data-touch-stick]');
  const zone = await page.locator('[data-touch-pad]').boundingBox();
  expect(zone, 'the pad is on screen').not.toBeNull();
  const start = { x: (zone?.x ?? 0) + 60, y: (zone?.y ?? 0) + (zone?.height ?? 0) - 80 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove', touchPoints: [{ x: start.x + 50, y: start.y }],
  });
  await expect(ring).toHaveAttribute('data-held', 'right');
  await page.setViewportSize({ width: 915, height: 412 });

  // Nothing stays held, and the HUD is one row of chips across the top.
  await expect(ring).not.toHaveAttribute('data-held');
  await expect(ring).not.toHaveAttribute('data-active');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const chips = page.locator('section[role="group"][aria-label^="P"]');
  const tops = await chips.evaluateAll((elements) => elements.map(
    (element) => Math.round(element.getBoundingClientRect().top)
  ));
  expect(new Set(tops).size).toBe(1);
  await expect.poll(async () => (await cameraProbe(page))?.insets?.top ?? 1).toBeLessThan(0.2);
  // The middle of the screen is the arena's: the bands stop short of it,
  // and every part of the HUD stands inside them.
  const insets = (await cameraProbe(page))?.insets;
  expect(insets?.side ?? 1).toBeLessThan(0.25);
  expect(insets?.bottom ?? 1).toBeLessThan(0.2);
  expect(await hudOutsideBands(page)).toEqual([]);
});

test('online, each browser follows its own seat, also after a reload', async ({ browser, page }) => {
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  try {
    await page.goto('/online');
    await page.getByLabel('display name').fill('Host');
    await page.getByRole('button', { name: /Online Arena/i }).click();
    await page.getByRole('button', { name: 'Create room' }).click();
    const codeElement = page.locator('strong').filter({ hasText: /^[A-HJ-NP-Z2-9]{6}$/ });
    await expect(codeElement).toBeVisible();
    const roomCode = (await codeElement.textContent()) ?? '';

    await guest.goto(new URL(`/online/${roomCode}`, page.url()).toString());
    await guest.getByLabel('display name').fill('Guest');
    await guest.getByRole('button', { name: 'Join room' }).click();
    await expect(page.getByText('P2 · Guest')).toBeVisible();

    await page.getByRole('button', { name: 'Ready' }).click();
    await guest.getByRole('button', { name: 'Ready' }).click();
    await page.getByRole('button', { name: 'Start battle' }).click();
    const playUrl = new RegExp(`/online/${roomCode}/play`);
    await expect(page).toHaveURL(playUrl);
    await expect(guest).toHaveURL(playUrl);

    // One at a time: each reload drops that seat until it resumes.
    await reloadWithProbe(page);
    await expect(page.getByLabel('online match status')).toContainText('Connected', { timeout: 45_000 });
    await reloadWithProbe(guest);
    await expect(guest.getByLabel('online match status')).toContainText('Connected', { timeout: 45_000 });

    await expect.poll(() => liveFrames(page), { timeout: 60_000 }).toBeGreaterThan(0);
    expect((await cameraProbe(page))?.framed).toEqual(['player1']);
    await expect.poll(() => liveFrames(guest), { timeout: 60_000 }).toBeGreaterThan(0);
    expect((await cameraProbe(guest))?.framed).toEqual(['player2']);

    // The match bar, with its round trip, is HUD the camera keeps clear.
    await expect(page.getByLabel('online match status')).toContainText(/\d+ ms/);
    expect(await hudOutsideBands(page)).toEqual([]);
    const before = await liveFrames(page);
    await runFor(page, 'd', 800);
    await runFor(page, 's', 800);
    await expect.poll(() => liveFrames(page)).toBeGreaterThan(before);
    expect((await cameraProbe(page))?.marginMisses).toBe(0);
  } finally {
    await guestContext.close();
  }
});

test('a raid keeps its fighter clear of the boss panels, its health bar and the match bar', { tag: '@phone' }, async ({ browser, page, isMobile }) => {
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  try {
    await page.goto('/online');
    await page.getByLabel('display name').fill('Host');
    await page.getByRole('button', { name: /Boss Raid/i }).click();
    await page.getByRole('combobox', { name: 'tailed beast' }).click();
    await page.getByRole('option', { name: 'Shukaku · Hidden Sand Village' }).click();
    await page.getByRole('button', { name: 'Create room' }).click();
    const codeElement = page.locator('strong').filter({ hasText: /^[A-HJ-NP-Z2-9]{6}$/ });
    await expect(codeElement).toBeVisible();
    const roomCode = (await codeElement.textContent()) ?? '';

    await guest.goto(new URL(`/online/${roomCode}`, page.url()).toString());
    await guest.getByLabel('display name').fill('Guest');
    await guest.getByRole('button', { name: 'Join room' }).click();
    await expect(page.getByText('Boss Raid · Shukaku · Hidden Sand Village')).toBeVisible();
    await page.getByRole('button', { name: 'Ready' }).click();
    await guest.getByRole('button', { name: 'Ready' }).click();
    await page.getByRole('button', { name: 'Start raid' }).click();
    await expect(page).toHaveURL(new RegExp(`/online/${roomCode}/play`));

    await reloadWithProbe(page);
    await expect(page.getByLabel('online match status')).toContainText(/\d+ ms/, { timeout: 45_000 });
    // Wide screens show the boss and the raid in side panels; phones, one
    // line with the boss's health bar on top of the touch controls.
    const raidHud = isMobile
      ? page.getByLabel('mission objective')
      : page.getByLabel('Shukaku boss status');
    await expect(raidHud).toBeVisible({ timeout: 45_000 });
    // The first-run "rotate" hint: dismissed, as players do (not HUD).
    const rotateHint = page.getByRole('button', { name: 'dismiss orientation suggestion' });
    if (await rotateHint.isVisible()) await rotateHint.click();

    // After the countdown and the beast's entrance, the camera is on P1.
    await expect.poll(() => liveFrames(page), { timeout: 60_000 }).toBeGreaterThan(0);
    expect((await cameraProbe(page))?.framed).toEqual(['player1']);
    expect(await hudOutsideBands(page)).toEqual([]);
    const before = await liveFrames(page);
    // Keys would put the touch controls away: phones check standing play.
    if (!isMobile) {
      await runFor(page, 'd', 800);
      await runFor(page, 's', 800);
    }
    // Soon: two fighters standing still do not last long against Shukaku.
    await expect.poll(() => liveFrames(page)).toBeGreaterThan(before);
    expect((await cameraProbe(page))?.marginMisses).toBe(0);
  } finally {
    await guestContext.close();
  }
});

test('four seats on a portrait phone keep the fighter clear of the row of chips', async ({ browser, page }) => {
  // Small guest windows: every seat renders the match on software WebGL.
  const guestContexts = await Promise.all([2, 3, 4].map(() => (
    browser.newContext({ viewport: { width: 480, height: 360 } })
  )));
  const guests = await Promise.all(guestContexts.map((context) => context.newPage()));
  try {
    // The first-run "rotate" hint is dismissed, as players do (it is no HUD).
    await page.addInitScript(() => {
      localStorage.setItem('shinobiLandscapeHintDismissed', 'true');
    });
    await page.goto('/online');
    await page.getByLabel('display name').fill('Host');
    await page.getByRole('button', { name: /Online Arena/i }).click();
    await page.getByRole('button', { name: 'Create room' }).click();
    const codeElement = page.locator('strong').filter({ hasText: /^[A-HJ-NP-Z2-9]{6}$/ });
    await expect(codeElement).toBeVisible();
    const roomCode = (await codeElement.textContent()) ?? '';
    // One join at a time, so the seats are P2, P3 and P4 in order.
    for (let index = 0; index < guests.length; index += 1) {
      const guest = guests[index];
      // eslint-disable-next-line no-await-in-loop
      await guest.goto(new URL(`/online/${roomCode}`, page.url()).toString());
      // eslint-disable-next-line no-await-in-loop
      await guest.getByLabel('display name').fill(`Guest ${index + 2}`);
      // eslint-disable-next-line no-await-in-loop
      await guest.getByRole('button', { name: 'Join room' }).click();
      // eslint-disable-next-line no-await-in-loop
      await expect(page.getByText(`P${index + 2} · Guest ${index + 2}`)).toBeVisible();
    }
    await Promise.all([page, ...guests].map((seat) => seat.getByRole('button', { name: 'Ready' }).click()));
    // All four ready: the arena still waits for the host to launch it.
    await page.waitForTimeout(250);
    await expect(page).not.toHaveURL(/\/play$/);
    await page.getByRole('button', { name: 'Start battle' }).click();
    await expect(page).toHaveURL(new RegExp(`/online/${roomCode}/play`));

    // A phone held upright, its touch controls up: four chips in one row.
    await page.setViewportSize({ width: 412, height: 915 });
    await reloadWithProbe(page);
    await expect(page.getByLabel('online match status')).toContainText(/\d+ ms/, { timeout: 45_000 });
    await page.evaluate(() => {
      window.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' }));
    });
    await expect(page.locator('html')).toHaveAttribute('data-touch', 'on');
    const cards = page.locator('section[role="group"][aria-label^="P"]');
    await expect(cards).toHaveCount(4);
    const tops = await cards.evaluateAll((elements) => elements.map(
      (element) => Math.round(element.getBoundingClientRect().top)
    ));
    expect(new Set(tops).size).toBe(1);

    await expect.poll(() => liveFrames(page), { timeout: 60_000 }).toBeGreaterThan(0);
    expect((await cameraProbe(page))?.framed).toEqual(['player1']);
    // The chips, the match bar and the controls lie in the bands.
    expect(await hudOutsideBands(page)).toEqual([]);
    const before = await liveFrames(page);
    // Keys would put the touch controls away: this checks standing play.
    await expect.poll(() => liveFrames(page)).toBeGreaterThan(before);
    expect((await cameraProbe(page))?.marginMisses).toBe(0);
  } finally {
    await Promise.all(guestContexts.map((context) => context.close()));
  }
});
