import type { Page } from '@playwright/test';
import {
  GAME_URL, expect, expectCountdownRunning, seatCard, test, waitForLiveRound,
} from './fixtures';

async function openMissionDeck(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Enter the Arena' }).click();
  await expect(page).toHaveURL(/\/config$/);
  await expect(page.getByRole('dialog', { name: 'Mission Deck' })).toBeVisible();
}

test('Daily Challenge: the Mission Deck opens today\'s challenge and starts it', async ({ page }) => {
  // "Today" is the browser's date: pin it, so the run sees one known day.
  await page.clock.setFixedTime(new Date('2026-12-18T12:00:00Z'));
  await openMissionDeck(page);

  const card = page.getByRole('region', { name: /^(Hunt|Demolition|Survival) in / });
  await expect(card).toContainText('Friday 18 December 2026');
  await expect(card).toContainText('Today\'s best: Not played yet');
  await card.getByRole('button', { name: /today's challenge/i }).click();

  await expect(page).toHaveURL(/\/daily$/);
  const brief = page.getByRole('dialog', { name: 'Daily Challenge' });
  await expect(brief).toBeVisible();
  await expect(brief).toContainText('Arena rule');
  await expect(brief).toContainText('Scores are kept on this device only');
  await brief.getByRole('button', { name: 'Start challenge' }).click();

  await expect(page).toHaveURL(/\/daily\/play$/);
  await expect(page.locator('canvas')).toBeVisible();
  await expect(seatCard(page, 1)).toBeVisible();
  const band = page.getByRole('region', { name: 'daily challenge' });
  await expect(band).toContainText('Daily · Friday 18 December 2026');
  await expect(band).toContainText(/Time \d+:\d\d/);
  // The daily keeps its own clock: no versus round clock.
  await expect(page.getByRole('timer', { name: 'round clock' })).toHaveCount(0);
  await expectCountdownRunning(page);
});

test('Mission Deck: a Local Arena battle with an arena rule shows it in the match', async ({ page }) => {
  await openMissionDeck(page);
  const mode = page.getByRole('group', { name: 'game mode' })
    .getByRole('button', { name: /^Local Arena/ });
  await mode.click();
  await expect(mode).toHaveAttribute('aria-pressed', 'true');

  const rule = page.getByRole('group', { name: 'Arena rules' })
    .getByRole('button', { name: 'Chain reaction' });
  await rule.click();
  await expect(rule).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/Blast a marked powder crate/)).toBeVisible();
  await page.getByRole('button', { name: 'Start Battle' }).click();

  await expect(page).toHaveURL(GAME_URL);
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.getByLabel('match status')).toContainText('Chain reaction');
  await expectCountdownRunning(page);
  // The rule is saved with the setup, so the deck reopens on it.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('gameSetup') ?? '{}').modifiers))
    .toEqual(['chainReaction']);
});

test('Daily Challenge: a retry runs with a see-through ghost of the day\'s best', async ({ page }) => {
  // Two runs on software WebGL, the first played to its end.
  test.setTimeout(240_000);
  await page.goto('/daily');
  await page.getByRole('dialog', { name: 'Daily Challenge' })
    .getByRole('button', { name: 'Start challenge' }).click();
  await expect(page).toHaveURL(/\/daily\/play$/);

  await test.step('the first run ends on P1\'s own bomb and is kept as the ghost', async () => {
    await waitForLiveRound(page);
    const debrief = page.getByRole('dialog', { name: 'Challenge failed' });
    // In a city the first key only ends the map overview, and some ninja
    // shrug off one blast: keep dropping bombs until the run is over.
    await expect(async () => {
      await page.keyboard.press('2');
      await expect(debrief).toBeVisible({ timeout: 10_000 });
    }).toPass({ timeout: 150_000 });
    await expect(debrief).toContainText('New best for today!');
    const ghost = await page.evaluate(() => JSON.parse(localStorage.getItem('shinobiDailyGhost') ?? 'null'));
    expect(ghost?.stream).toMatch(/b1/);
    // Once its track is built, the debrief offers it for the next try.
    await expect(debrief.getByRole('button', { name: 'Ghost of today\'s best' }))
      .toHaveAttribute('aria-pressed', 'true');
  });

  await test.step('Try again: the band says the ghost runs with this try', async () => {
    const debrief = page.getByRole('dialog', { name: 'Challenge failed' });
    const retry = debrief.getByRole('button', { name: 'Try again' });
    // The debrief ignores clicks for its first moments: retry until one lands.
    await expect(async () => {
      if (await retry.isVisible()) await retry.click({ timeout: 2_000 });
      await expect(debrief).toBeHidden({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    await expect(page.getByRole('region', { name: 'daily challenge' }))
      .toContainText('Ghost: today\'s best');
    await expectCountdownRunning(page);
  });

  await test.step('back on the daily page, the ghost can be turned off for later tries', async () => {
    await page.goto('/daily');
    const toggle = page.getByRole('dialog', { name: 'Daily Challenge' })
      .getByRole('button', { name: 'Ghost of today\'s best' });
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page).toHaveURL(/\/daily\/play$/);
    await expectCountdownRunning(page);
    await expect(page.getByRole('region', { name: 'daily challenge' }))
      .not.toContainText('Ghost: today\'s best');
  });
});
