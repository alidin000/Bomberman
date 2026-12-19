import {
  expect, openCpuBattle, test, waitForLiveRound,
} from './fixtures';

// A Local Arena match ends on its highlights, keeps its replay, and plays it
// back in the arena with pause, 2x speed and a way back to the result.
test('a finished CPU battle shows its highlights and plays its replay back', async ({ page }) => {
  await test.step('play: P1 stands on their own bomb until the result', async () => {
    await openCpuBattle(page);
    await waitForLiveRound(page);
    await page.keyboard.press('2');
    await expect(page.getByRole('button', { name: 'Rematch' })).toBeVisible({ timeout: 40_000 });
  });

  await test.step('the result shows the highlights and keeps the replay', async () => {
    const highlights = page.getByRole('region', { name: 'Match highlights' });
    await expect(highlights).toBeVisible();
    // P1 went out to their own bomb; the CPU outlasted them.
    await expect(highlights.getByRole('listitem').filter({ hasText: 'Longest survival' }))
      .toContainText('P2');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('shinobiReplays') ?? '[]').length);
    expect(saved).toBe(1);
  });

  const controls = page.getByRole('toolbar', { name: 'replay controls' });
  await test.step('Watch replay opens it in the arena', async () => {
    const watch = page.getByRole('button', { name: 'Watch replay' });
    // The result ignores clicks for its first moments: retry until one lands.
    await expect(async () => {
      if (await watch.isVisible()) await watch.click({ timeout: 2_000 });
      await expect(controls).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    await expect(page.locator('canvas')).toBeVisible();
  });

  await test.step('pause holds the replay clock, play and 2x run it on', async () => {
    const progress = controls.getByRole('progressbar', { name: 'replay progress' });
    await expect(progress).not.toHaveAttribute('aria-valuenow', '0', { timeout: 30_000 });
    await controls.getByRole('button', { name: 'pause replay' }).click();
    const held = await progress.getAttribute('aria-valuenow');
    await page.waitForTimeout(600);
    await expect(progress).toHaveAttribute('aria-valuenow', held ?? '');
    await controls.getByRole('button', { name: '2x speed' }).click();
    await expect(controls.getByRole('button', { name: '2x speed' })).toHaveAttribute('aria-pressed', 'true');
    await controls.getByRole('button', { name: 'play replay' }).click();
    await expect(progress).not.toHaveAttribute('aria-valuenow', held ?? '');
  });

  await test.step('the replay ends on its card, and Back returns to the result', async () => {
    const end = page.getByRole('dialog', { name: /Replay over/ });
    await expect(end).toBeVisible({ timeout: 60_000 });
    await end.getByRole('button', { name: 'Back to results' }).click();
    await expect(controls).toBeHidden();
    await expect(page.getByRole('button', { name: 'Rematch' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Match highlights' })).toBeVisible();
  });
});
