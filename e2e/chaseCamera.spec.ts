import type { Page } from '@playwright/test';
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
  // It stays clear of both player cards, and still does with the phone
  // turned on its side, where P2's card stands in the right column.
  const coversACard = async () => {
    const map = await minimap.boundingBox();
    const cards = await page.getByRole('group', { name: /^P[12] / }).all();
    const boxes = await Promise.all(cards.map((card) => card.boundingBox()));
    expect(boxes).toHaveLength(2);
    return boxes.some((box) => !!map && !!box
      && map.x < box.x + box.width && box.x < map.x + map.width
      && map.y < box.y + box.height && box.y < map.y + map.height);
  };
  expect(await coversACard(), 'the minimap covers a player card').toBe(false);
  await page.setViewportSize({ width: 915, height: 412 });
  // The map takes its new place on its next draws (every 80 ms).
  await page.waitForTimeout(500);
  expect(await coversACard(), 'the minimap covers a player card on its side').toBe(false);
});

test('the classic view has no minimap', async ({ page }) => {
  await openCpuBattle(page);
  await waitForLiveRound(page);
  await expect(page.getByRole('img', { name: 'minimap' })).toBeHidden();
});

// Pillars on every other cell and no crates, so the walks below are clear.
const PILLARS = [
  'WWWWWWWWWWWWWWW',
  'W             W',
  'W W W W W W W W',
  'W             W',
  'W W W W W W W W',
  'W             W',
  'W W W W W W W W',
  'W             W',
  'W W W W W W W W',
  'W             W',
  'W W W W W W W W',
  'W             W',
  'WWWWWWWWWWWWWWW',
].map((row) => row.split(''));

/** A 1v1 against a CPU on PILLARS with the chase camera on, up to GO. */
async function openChaseMatch(page: Page, chaseControls: 'lazy' | 'manual') {
  await page.addInitScript(({ rows, controls }) => {
    localStorage.setItem('shinobiGamePreferences', JSON.stringify({ cameraView: 'chase', chaseControls: controls }));
    localStorage.setItem('selectedMap', JSON.stringify(rows));
    localStorage.setItem('gameSetup', JSON.stringify({
      mode: 'local',
      selectedCharacters: ['naruto', 'sasuke'],
      selectedUpgrade: 'none',
      rounds: '1',
      controllers: ['human', 'cpu-easy'],
    }));
  }, { rows: PILLARS, controls: chaseControls });
  await page.goto('/game/2/1/pillars');
  await waitForLiveRound(page);
  const minimap = page.getByRole('img', { name: 'minimap' });
  // P1 starts in the top-left corner, the camera looking down the board,
  // so the left key walks east.
  await expect(minimap).toHaveAttribute('data-heading', 'down');
  await expect(minimap).toHaveAttribute('data-cell', '1,1');
  return minimap;
}

test('lazy follow: a tap leaves the camera be, a walk the new way turns it', async ({ page }) => {
  const minimap = await openChaseMatch(page, 'lazy');
  await page.keyboard.down('a');
  await page.waitForTimeout(60);
  await page.keyboard.up('a');
  await page.waitForTimeout(1000);
  await expect(minimap).toHaveAttribute('data-heading', 'down');

  // Kept going east: the camera comes round to look east.
  await page.keyboard.down('a');
  await expect(minimap).toHaveAttribute('data-heading', 'right');
  await page.keyboard.up('a');
});

test('manual camera: only Q and E turn it, however far the fighter walks', async ({ page }) => {
  const minimap = await openChaseMatch(page, 'manual');
  await page.keyboard.down('a');
  await expect.poll(async () => Number((await minimap.getAttribute('data-cell'))?.split(',')[0]))
    .toBeGreaterThanOrEqual(5);
  await page.keyboard.up('a');
  await expect(minimap).toHaveAttribute('data-heading', 'down');

  // E looks right of south (west); Q twice looks back round to the east.
  await page.keyboard.press('e');
  await expect(minimap).toHaveAttribute('data-heading', 'left');
  await page.keyboard.press('q');
  await page.keyboard.press('q');
  await expect(minimap).toHaveAttribute('data-heading', 'right');
});
