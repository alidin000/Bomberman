import type { Page } from '@playwright/test';
import {
  clockSeconds,
  expect,
  expectClockRunning,
  startCpuBattle,
  test,
  waitForLiveRound,
} from './fixtures';

/**
 * What a phone does when the player switches apps or locks the screen: the
 * page turns hidden, then visible again. A headless browser never hides its
 * page, so the test says so the way the browser would.
 */
async function sendToBackground(page: Page, hidden: boolean) {
  await page.evaluate((nowHidden) => {
    if (nowHidden) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    } else {
      // Back to the browser's own answer.
      delete (document as { visibilityState?: unknown }).visibilityState;
      delete (document as { hidden?: unknown }).hidden;
    }
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

test('a local match pauses in the background and waits on the pause menu', { tag: '@phone' }, async ({ page }) => {
  await startCpuBattle(page);
  await waitForLiveRound(page);
  await expectClockRunning(page);

  await sendToBackground(page, true);
  const pausedAt = await clockSeconds(page);
  await sendToBackground(page, false);

  const pauseMenu = page.getByRole('dialog', { name: /Paused/ });
  await expect(pauseMenu).toBeVisible();
  // Long enough for the round clock to tick twice if play had gone on.
  await page.waitForTimeout(2500);
  expect(await clockSeconds(page), 'the clock waits for Resume').toBe(pausedAt);
  await expect(pauseMenu).toBeVisible();

  await pauseMenu.getByRole('button', { name: 'Resume' }).click();
  await expect(pauseMenu).toBeHidden();
  await expectClockRunning(page);
});
