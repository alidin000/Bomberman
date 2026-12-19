import type { Locator } from '@playwright/test';
import {
  expect, openCpuBattle, test, waitForLiveRound,
} from './fixtures';

// A first visit: the tips have not been seen yet.
test.use({ touchTipsSeen: false });

async function centre(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box, 'drawn on screen').not.toBeNull();
  return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
}

test('the first touch match rings the controls once, and the next match plays straight away', { tag: '@phone' }, async ({ page, isMobile }) => {
  test.skip(!isMobile, 'The touch tips are for touch screens');
  const tips = page.getByRole('dialog', { name: 'Touch controls' });

  await test.step('the first match opens on the tips, paused', async () => {
    await openCpuBattle(page);
    await expect(tips).toBeVisible();
    await expect(page.locator('[data-tip]')).toHaveCount(4);
    // Each ring sits on its control.
    const pairs: [string, string][] = [
      ['stick', '[data-touch-stick]'],
      ['bomb', '[data-touch-button="bomb"]'],
      ['ultimate', '[data-touch-button="ultimate"]'],
      ['pause', '[data-control="pause"]'],
    ];
    await Promise.all(pairs.map(async ([tip, control]) => {
      const ring = await centre(page.locator(`[data-tip="${tip}"]`));
      const target = await centre(page.locator(control));
      expect(Math.abs(ring.x - target.x), `${tip} ring across`).toBeLessThan(3);
      expect(Math.abs(ring.y - target.y), `${tip} ring down`).toBeLessThan(3);
    }));
    await expect(page.getByRole('dialog', { name: /Paused/ })).toHaveCount(0);
  });

  await test.step('Got it plays the match', async () => {
    await tips.getByRole('button', { name: 'Got it' }).click();
    await expect(tips).toBeHidden();
    await waitForLiveRound(page);
  });

  await test.step('the next match has no tips', async () => {
    await openCpuBattle(page);
    await waitForLiveRound(page);
    await expect(tips).toHaveCount(0);
  });
});
