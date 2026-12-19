import {
  expect, openCpuBattle, test, waitForLiveRound,
} from './fixtures';

// A finished match is shared as a link: the whole replay rides in the URL
// fragment, so opening it in a fresh page plays it with no server involved.
test('a replay link copied from the result plays in a new page', async ({ page, context, baseURL }) => {
  const { origin } = new URL(baseURL ?? page.url());
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });

  await test.step('play: P1 stands on their own bomb until the result', async () => {
    await openCpuBattle(page);
    await waitForLiveRound(page);
    await page.keyboard.press('2');
    await expect(page.getByRole('button', { name: 'Rematch' })).toBeVisible({ timeout: 40_000 });
  });

  let link = '';
  await test.step('Copy replay link puts the match in the fragment, not the query', async () => {
    const copy = page.getByRole('button', { name: 'Copy replay link' });
    // The result ignores clicks for its first moments: retry until one lands.
    await expect(async () => {
      await copy.click({ timeout: 2_000 });
      await expect(page.getByText('Link copied.')).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    link = await page.evaluate(() => navigator.clipboard.readText());
    const url = new URL(link);
    expect(url.origin).toBe(origin);
    expect(url.pathname).toBe('/watch');
    expect(url.search).toBe('');
    expect(url.hash).toMatch(/^#v\d+\.z\.[A-Za-z0-9_-]+$/);
    const raw = await page.evaluate(() => JSON.parse(localStorage.getItem('shinobiReplays') ?? '[]')[0].replay);
    test.info().annotations.push({
      type: 'link size',
      description: `${link.length} characters for ${JSON.stringify(raw).length} characters of replay`,
    });
  });

  await test.step('the link plays in a new page, and asks no server for anything', async () => {
    const viewer = await context.newPage();
    const problems: string[] = [];
    const requests: string[] = [];
    viewer.on('pageerror', (error) => problems.push(error.message));
    viewer.on('console', (message) => {
      if (message.type() === 'error') problems.push(message.text());
    });
    viewer.on('request', (request) => requests.push(request.url()));
    await viewer.goto(link);

    const controls = viewer.getByRole('toolbar', { name: 'replay controls' });
    await expect(controls).toBeVisible({ timeout: 30_000 });
    await expect(viewer.locator('canvas')).toBeVisible();
    const progress = controls.getByRole('progressbar', { name: 'replay progress' });
    await expect(progress).not.toHaveAttribute('aria-valuenow', '0', { timeout: 30_000 });

    // Only the page's own files: the replay came from the fragment alone.
    expect(requests.filter((url) => new URL(url).origin !== origin)).toEqual([]);
    expect(requests.some((url) => url.includes(new URL(link).hash.slice(1)))).toBe(false);
    expect(problems).toEqual([]);

    await controls.getByRole('button', { name: 'Main menu' }).click();
    await expect(viewer.getByRole('heading', { level: 1, name: 'Explosive Shinobi Arena' })).toBeVisible();
    await viewer.close();
  });
});

test('a broken or older replay link says so instead of crashing', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Shared replay' });
  const expectBroken = async (hash: string) => {
    // A fresh load each time: a new fragment on the same page is not one.
    await page.goto('about:blank');
    await page.goto(`/watch${hash}`);
    await expect(dialog).toContainText('This replay link is broken or from another version');
    await expect(dialog.getByRole('button', { name: 'Main menu' })).toBeFocused();
  };
  await expectBroken('#v12.z.not-a-replay');
  // A link from an older build.
  await expectBroken('#v1.z.AAAA');
  await expectBroken('#hello');
  await page.getByRole('button', { name: 'Your replays' }).click();
  await expect(page).toHaveURL(/\/replays$/);
});
