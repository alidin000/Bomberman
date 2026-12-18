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

    const before = await liveFrames(page);
    await runFor(page, 'd', 800);
    await expect.poll(() => liveFrames(page)).toBeGreaterThan(before);
    expect((await cameraProbe(page))?.marginMisses).toBe(0);
  } finally {
    await guestContext.close();
  }
});
