import type { Browser, Page, TestInfo } from '@playwright/test';
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';

// A boss raid draws the most HUD any online match does: the match bar, the
// match strip, up to four player cards, the boss and mission panels (one
// line on phones) and, on touch screens, the controls. None of it may cover
// another part, on a laptop, a big desktop and a phone held either way, with
// two to four seats, with and without the touch controls.
//
// Set RAID_HUD_SCREENS to a folder to keep one screenshot per screen of the
// 4-seat raid there. Without it the screenshot pass does not run.

const VIEWPORTS = [
  { name: 'laptop-1366x768', width: 1366, height: 768 },
  { name: 'desktop-1920x1080', width: 1920, height: 1080 },
  { name: 'phone-412x915', width: 412, height: 915 },
  { name: 'phone-915x412', width: 915, height: 412 },
];

/** TouchControls LANDSCAPE_HINT_DISMISSED_KEY (a component module, not loaded here). */
const LANDSCAPE_HINT_DISMISSED_KEY = 'shinobiLandscapeHintDismissed';

// Each part of the HUD, by what a player reads it as. The touch controls
// are one part: their pad and buttons are laid out together.
const HUD_PARTS: Array<{ part: string; selector: string }> = [
  { part: 'match bar', selector: '[aria-label="online match status"]' },
  { part: 'match strip', selector: '[aria-label="match status"]' },
  { part: 'card', selector: 'section[role="group"][aria-label^="P"]' },
  { part: 'boss panel', selector: '[aria-label$="boss status"]' },
  { part: 'mission panel', selector: '[aria-label="mission objectives"]' },
  { part: 'mission line', selector: '[aria-label="mission objective"]' },
  { part: 'sudden death', selector: '[aria-label="sudden death"]' },
  { part: 'touch controls', selector: '[data-touch-button]' },
  { part: 'touch controls', selector: '[data-touch-pad] + *' },
];

type HudBox = {
  part: string; label: string; left: number; top: number; right: number; bottom: number;
};

/** Every HUD part on screen, clipped to what its scrolling or clipping parents show. */
async function hudBoxes(page: Page): Promise<HudBox[]> {
  return page.evaluate((parts) => parts.flatMap(({ part, selector }) => (
    Array.from(document.querySelectorAll<HTMLElement>(selector)).map((element) => {
      const box = element.getBoundingClientRect();
      let {
        left, top, right, bottom,
      } = box;
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflow !== 'visible') {
          const clip = parent.getBoundingClientRect();
          left = Math.max(left, clip.left);
          top = Math.max(top, clip.top);
          right = Math.min(right, clip.right);
          bottom = Math.min(bottom, clip.bottom);
        }
      }
      left = Math.max(left, 0);
      top = Math.max(top, 0);
      right = Math.min(right, window.innerWidth);
      bottom = Math.min(bottom, window.innerHeight);
      const label = element.getAttribute('aria-label')
        ?? element.getAttribute('data-touch-button')
        ?? 'pad';
      return {
        part, label, left, top, right, bottom,
      };
    })
  )).filter((box) => box.right - box.left > 0 && box.bottom - box.top > 0), HUD_PARTS);
}

const round = (box: HudBox) => (
  `${box.label} [${Math.round(box.left)},${Math.round(box.top)} → ${Math.round(box.right)},${Math.round(box.bottom)}]`
);

/** Pairs of HUD parts that overlap by more than a pixel each way. */
function overlaps(boxes: HudBox[]): string[] {
  const found: string[] = [];
  boxes.forEach((a, index) => {
    boxes.slice(index + 1).forEach((b) => {
      if (a.part === 'touch controls' && b.part === 'touch controls') return;
      const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (width > 1 && height > 1) found.push(`${round(a)} covers ${round(b)}`);
    });
  });
  return found;
}

/** Two frames and a beat, for the HUD to lay out after a resize or a mode change. */
async function settle(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
  await page.waitForTimeout(300);
}

// The controls come up on the first touch and go away at a key press
// (input/touchMode), as they do for a player.
async function setTouch(page: Page, on: boolean) {
  if (on) {
    await page.evaluate(() => {
      window.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' }));
    });
  } else {
    await page.keyboard.press('Shift');
  }
  await expect(page.locator('html')).toHaveAttribute('data-touch', on ? 'on' : 'off');
}

/** The host opens a Shukaku raid, `seats - 1` guests join, and it starts. */
async function startRaid(browser: Browser, page: Page, seats: number) {
  // Small guest windows: every seat renders the match on software WebGL.
  const guestContexts = await Promise.all(Array.from({ length: seats - 1 }, () => (
    browser.newContext({ viewport: { width: 480, height: 360 } })
  )));
  const guests = await Promise.all(guestContexts.map((context) => context.newPage()));
  // The first-run "rotate" hint is dismissed, as players do (it is no HUD).
  await page.addInitScript((key) => {
    try {
      localStorage.setItem(key, 'true');
    } catch {
      // Storage off: the hint stays up and the check says so.
    }
  }, LANDSCAPE_HINT_DISMISSED_KEY);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/online');
  await page.getByLabel('display name').fill('Host');
  await page.getByRole('button', { name: /Boss Raid/i }).click();
  await page.getByRole('combobox', { name: 'tailed beast' }).click();
  await page.getByRole('option', { name: 'Shukaku · Hidden Sand Village' }).click();
  await page.getByRole('button', { name: 'Create room' }).click();
  const codeElement = page.locator('strong').filter({ hasText: /^[A-HJ-NP-Z2-9]{6}$/ });
  await expect(codeElement).toBeVisible();
  const roomCode = (await codeElement.textContent()) ?? '';

  for (let index = 0; index < guests.length; index += 1) {
    const guest = guests[index];
    // Seat assignment is deterministic only when each join completes first.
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
  await page.getByRole('button', { name: 'Start raid' }).click();
  await expect(page).toHaveURL(new RegExp(`/online/${roomCode}/play$`));
  await expect(page.getByLabel('Shukaku boss status')).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('section[role="group"][aria-label^="P"]')).toHaveCount(seats);
  return { guestContexts, guests };
}

/**
 * A live raid on the host's screen: past its countdown, and if Shukaku has
 * already taken every life (four idle seats last seconds), into the
 * rematch every seat asks for.
 */
async function liveRaid(host: Page, guests: Page[]) {
  const result = host.getByRole('dialog', { name: 'online match result' });
  if (await result.count() > 0) {
    await Promise.all([host, ...guests].map((seat) => (
      seat.getByRole('button', { name: 'Ready for rematch' }).click()
    )));
    await expect(result).toHaveCount(0, { timeout: 30_000 });
  }
  await expect(host.getByLabel('round countdown')).toBeHidden({ timeout: 30_000 });
}

/**
 * One screenshot per screen while the raid is on, phones with their touch
 * controls up, as they are played.
 */
async function screenshotRaid(host: Page, guests: Page[], testInfo: TestInfo) {
  const keep = process.env.RAID_HUD_SCREENS;
  if (keep) mkdirSync(keep, { recursive: true });
  const result = host.getByRole('dialog', { name: 'online match result' });
  for (let view = 0; view < VIEWPORTS.length; view += 1) {
    const viewport = VIEWPORTS[view];
    // eslint-disable-next-line no-await-in-loop
    await host.setViewportSize({ width: viewport.width, height: viewport.height });
    // eslint-disable-next-line no-await-in-loop
    await setTouch(host, viewport.width < 1000);
    const name = `raid-${viewport.name}.png`;
    // A raid may end between the check and the picture: then take it again.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      // eslint-disable-next-line no-await-in-loop
      await liveRaid(host, guests);
      // eslint-disable-next-line no-await-in-loop
      await settle(host);
      // eslint-disable-next-line no-await-in-loop
      await host.screenshot({ path: testInfo.outputPath(name) });
      // eslint-disable-next-line no-await-in-loop
      if (await result.count() === 0) break;
    }
    // eslint-disable-next-line no-await-in-loop
    await expect(result).toHaveCount(0);
    if (keep) copyFileSync(testInfo.outputPath(name), join(keep, name));
  }
}

[2, 3, 4].forEach((seats) => {
  test(`a ${seats}-seat raid's HUD parts never cover each other`, async ({ browser, page }, testInfo) => {
    test.setTimeout(240_000);
    const { guestContexts, guests } = await startRaid(browser, page, seats);
    try {
      if (seats === 4 && process.env.RAID_HUD_SCREENS) await screenshotRaid(page, guests, testInfo);
      const found: string[] = [];
      const measured: string[] = [];
      for (let view = 0; view < VIEWPORTS.length; view += 1) {
        const viewport = VIEWPORTS[view];
        // eslint-disable-next-line no-await-in-loop
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        for (let mode = 0; mode < 2; mode += 1) {
          const touch = mode === 1;
          // eslint-disable-next-line no-await-in-loop
          await setTouch(page, touch);
          // eslint-disable-next-line no-await-in-loop
          await settle(page);
          // eslint-disable-next-line no-await-in-loop
          const boxes = await hudBoxes(page);
          const where = `${viewport.name}, ${seats} seats, touch ${touch ? 'on' : 'off'}`;
          measured.push(`${where}\n  ${boxes.map(round).join('\n  ')}`);
          // Every part the raid draws is there to check.
          expect(boxes.filter((box) => box.part === 'card'), where).toHaveLength(seats);
          expect(boxes.some((box) => box.part === 'match bar'), where).toBe(true);
          expect(boxes.some((box) => box.part === 'boss panel' || box.part === 'mission line'), where)
            .toBe(true);
          expect(boxes.some((box) => box.part === 'touch controls'), where).toBe(touch);
          found.push(...overlaps(boxes).map((overlap) => `${where}: ${overlap}`));
        }
      }
      await testInfo.attach('hud boxes', { body: measured.join('\n'), contentType: 'text/plain' });
      expect(found).toEqual([]);
    } finally {
      await Promise.all(guestContexts.map((context) => context.close()));
    }
  });
});
