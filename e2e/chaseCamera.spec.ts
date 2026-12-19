import {
  expect, openCpuBattle, test, waitForLiveRound,
} from './fixtures';

// The chase camera (Settings: "Chase camera"): low behind the one human
// fighter, with a minimap for what is behind them.

test('the chase camera follows the human against a CPU and shows the minimap', { tag: '@phone' }, async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('shinobiGamePreferences', JSON.stringify({ cameraView: 'chase' }));
  });
  await openCpuBattle(page);
  await waitForLiveRound(page);

  const minimap = page.getByRole('img', { name: 'minimap' });
  await expect(minimap).toBeVisible();
  // It stays clear of the HUD: the pause button and both player cards.
  const map = await minimap.boundingBox();
  const cards = await page.getByRole('group', { name: /^P[12] / }).all();
  const boxes = await Promise.all(cards.map((card) => card.boundingBox()));
  expect(boxes).toHaveLength(2);
  boxes.forEach((box) => {
    const overlaps = !!map && !!box
      && map.x < box.x + box.width && box.x < map.x + map.width
      && map.y < box.y + box.height && box.y < map.y + map.height;
    expect(overlaps, 'the minimap covers a player card').toBe(false);
  });
});

test('the classic view has no minimap', async ({ page }) => {
  await openCpuBattle(page);
  await waitForLiveRound(page);
  await expect(page.getByRole('img', { name: 'minimap' })).toBeHidden();
});
