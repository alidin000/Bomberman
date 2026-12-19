import {
  expect,
  expectCountdownRunning,
  startCpuBattle,
  test,
} from './fixtures';

// Offline play: the first visit keeps the build on the device
// (src/offline/serviceWorker.ts), so with the network gone a reload still
// opens the game and a match still runs. Every request the page makes must
// still be answered (the fixture fails the test on any that fails), so a
// file missing from the kept build shows here. The other browser tests run
// with service workers blocked (playwright.config.ts).
test.use({ serviceWorkers: 'allow' });

test('after one visit, the game opens and a CPU battle runs with no network', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Battle a CPU' })).toBeVisible();
  // The worker has kept the whole build and taken charge of the page.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, {
    timeout: 30_000,
  });

  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Explosive Shinobi Arena' })).toBeVisible();
    await startCpuBattle(page);
    await expectCountdownRunning(page);

    // Online rooms say they need the network, and what still plays.
    await page.goto('/online');
    const note = page.getByRole('status', { name: 'You are offline' });
    await expect(note).toBeVisible();
    await expect(note).toContainText('Online rooms need an internet connection');
  } finally {
    await context.setOffline(false);
  }
});
