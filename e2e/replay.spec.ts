import {
  expect, openCpuBattle, test, waitForLiveRound,
} from './fixtures';

// A Local Arena match ends on its highlights, keeps its replay, and plays it
// back in the arena with pause, 2x speed and a way back to the result. Once
// the result is gone, the title screen's Replays list still has it.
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

  await test.step('after leaving the result, the title screen\'s Replays list keeps it', async () => {
    // An older build's recording, which this one cannot play.
    await page.evaluate(() => {
      const list = JSON.parse(localStorage.getItem('shinobiReplays') ?? '[]');
      const [match] = list;
      list.push({
        ...match, id: 'older', savedAt: 1, replay: { ...match.replay, version: 1 },
      });
      localStorage.setItem('shinobiReplays', JSON.stringify(list));
    });
    const mainMenu = page.getByRole('button', { name: 'Main menu' });
    await expect(async () => {
      if (await mainMenu.isVisible()) await mainMenu.click({ timeout: 2_000 });
      await expect(page.getByRole('heading', { level: 1, name: 'Explosive Shinobi Arena' }))
        .toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Replays' }).click();

    const list = page.getByRole('list', { name: 'saved replays' });
    await expect(list.getByRole('listitem')).toHaveCount(2);
    const [kept, older] = [list.getByRole('listitem').first(), list.getByRole('listitem').last()];
    await expect(kept).toContainText('(CPU');
    await expect(older).toContainText('Unplayable: an older version recorded it');
    await expect(older.getByRole('button', { name: /^Watch/ })).toHaveCount(0);
  });

  await test.step('an unplayable one is deleted after a confirmation', async () => {
    const list = page.getByRole('list', { name: 'saved replays' });
    await list.getByRole('listitem').last().getByRole('button', { name: /^Delete replay/ }).click();
    await page.getByRole('button', { name: 'Delete Replay' }).click();
    await expect(list.getByRole('listitem')).toHaveCount(1);
  });

  await test.step('the kept one plays from the list, and Esc comes back to it', async () => {
    const watch = page.getByRole('list', { name: 'saved replays' })
      .getByRole('button', { name: /^Watch replay/ });
    await watch.click();
    const progress = controls.getByRole('progressbar', { name: 'replay progress' });
    await expect(progress).not.toHaveAttribute('aria-valuenow', '0', { timeout: 30_000 });
    await expect(controls.getByRole('button', { name: 'Back to replays' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(controls).toBeHidden();
    await expect(watch).toBeFocused();
  });
});
