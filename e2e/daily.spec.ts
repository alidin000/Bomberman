import type { Page } from '@playwright/test';
import {
  GAME_URL, expect, expectCountdownRunning, seatCard, test,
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
