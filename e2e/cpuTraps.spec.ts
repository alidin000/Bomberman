import type { Page } from '@playwright/test';
import {
  GAME_URL, clockSeconds, expect, seatCard, test, waitForLiveRound,
} from './fixtures';

async function openMissionDeck(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Enter the Arena' }).click();
  await expect(page).toHaveURL(/\/config$/);
  await expect(page.getByRole('dialog', { name: 'Mission Deck' })).toBeVisible();
}

test('Local Arena: CPU Hard plays a round with both arena rules on', async ({ page }) => {
  await test.step('set up P1 against CPU Hard with Volatile walls and Chain reaction', async () => {
    await openMissionDeck(page);
    const mode = page.getByRole('group', { name: 'game mode' })
      .getByRole('button', { name: /^Local Arena/ });
    await mode.click();
    await expect(mode).toHaveAttribute('aria-pressed', 'true');

    const rules = page.getByRole('group', { name: 'Arena rules' });
    const volatile = rules.getByRole('button', { name: 'Volatile walls' });
    await volatile.click();
    await expect(volatile).toHaveAttribute('aria-pressed', 'true');
    const chain = rules.getByRole('button', { name: 'Chain reaction' });
    await chain.click();
    await expect(chain).toHaveAttribute('aria-pressed', 'true');
    // One press makes P2 the usual CPU Normal, the next CPU Hard.
    await page.getByRole('button', { name: 'P2 controller: Human' }).click();
    await page.getByRole('button', { name: 'P2 controller: CPU Normal' }).click();
    await expect(page.getByRole('button', { name: 'P2 controller: CPU Hard' })).toBeVisible();
    await page.getByRole('button', { name: 'Start Battle' }).click();
  });

  await test.step('the match shows both rules and the CPU seat', async () => {
    await expect(page).toHaveURL(GAME_URL);
    await expect(page.locator('canvas')).toBeVisible();
    await expect(seatCard(page, 2)).toHaveAccessibleName(/CPU Hard/);
    const status = page.getByLabel('match status');
    await expect(status).toContainText('Volatile walls');
    await expect(status).toContainText('Chain reaction');
  });

  await test.step('the round plays on with the CPU thinking every tick', async () => {
    await waitForLiveRound(page);
    const start = await clockSeconds(page);
    // Five seconds of play: the CPU reads the rules' crates on every
    // decision; an error there would fail the run (see fixtures).
    await expect.poll(() => clockSeconds(page), { timeout: 20_000 }).toBeLessThanOrEqual(start - 5);
    await expect(seatCard(page, 2)).toBeVisible();
  });

  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('gameSetup') ?? '{}').modifiers))
    .toEqual(['volatileWalls', 'chainReaction']);
});
