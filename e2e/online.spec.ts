import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

async function canvasColorCount(page: Page): Promise<number> {
  const png = await page.locator('canvas').screenshot();
  const source = `data:image/png;base64,${png.toString('base64')}`;
  return page.evaluate((imageSource) => new Promise<number>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const sample = document.createElement('canvas');
      sample.width = image.width;
      sample.height = image.height;
      const context = sample.getContext('2d');
      if (!context) {
        resolve(0);
        return;
      }
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, sample.width, sample.height).data;
      const colors = new Set<string>();
      const stride = Math.max(4, Math.floor(pixels.length / 4000 / 4) * 4);
      for (let index = 0; index < pixels.length; index += stride) {
        colors.add(`${pixels[index]},${pixels[index + 1]},${pixels[index + 2]}`);
      }
      resolve(colors.size);
    };
    image.onerror = () => reject(new Error('Could not decode the canvas screenshot'));
    image.src = imageSource;
  }), source);
}

test(
  'two browsers create, join, and start one online match',
  { tag: '@phone' },
  async ({ browser, page }, testInfo) => {
    const guestContext = await browser.newContext();
    const guest = await guestContext.newPage();
    const guestProblems: string[] = [];
    guest.on('console', (message) => {
      if (message.type() === 'error') guestProblems.push(message.text());
    });
    guest.on('pageerror', (error) => guestProblems.push(error.message));

    try {
      await page.goto('/online');
      await page.getByLabel('display name').fill('Host');
      await page.getByRole('button', { name: 'Create room' }).click();
      const codeElement = page.locator('strong').filter({ hasText: /^[A-HJ-NP-Z2-9]{6}$/ });
      await expect(codeElement).toBeVisible();
      const roomCode = (await codeElement.textContent()) ?? '';

      await guest.goto(new URL(`/online/${roomCode}`, page.url()).toString());
      await guest.getByLabel('display name').fill('Guest');
      await guest.getByRole('button', { name: 'Join room' }).click();
      await expect(page.getByText('P2 · Guest')).toBeVisible();
      await expect(guest.getByText('P1 · Host · Host')).toBeVisible();

      await page.getByRole('button', { name: 'Ready' }).click();
      await guest.getByRole('button', { name: 'Ready' }).click();
      await page.getByRole('button', { name: 'Start mission' }).click();
      await expect(page).toHaveURL(new RegExp(`/online/${roomCode}/play$`));
      await expect(guest).toHaveURL(new RegExp(`/online/${roomCode}/play$`));
      await expect(page.locator('canvas')).toBeVisible();
      await expect(guest.locator('canvas')).toBeVisible();
      await expect(page.getByLabel('online match status')).toContainText('Connected');
      await expect(guest.getByLabel('online match status')).toContainText('Connected');
      await expect.poll(
        () => canvasColorCount(page),
        { timeout: 45_000 }
      ).toBeGreaterThan(20);
      await page.screenshot({ path: testInfo.outputPath('online-host.png') });
      expect(guestProblems).toEqual([]);
    } finally {
      await guestContext.close();
    }
  }
);

test(
  'an arena accepts four players and waits for the host to launch',
  { tag: '@phone' },
  async ({ browser, page }, testInfo) => {
    const guestContexts = await Promise.all(Array.from({ length: 3 }, () => browser.newContext()));
    const guests = await Promise.all(guestContexts.map((context) => context.newPage()));

    try {
      await page.goto('/online');
      await page.getByLabel('display name').fill('Host');
      await page.getByRole('button', { name: /Online Arena/i }).click();
      await page.getByRole('button', { name: 'Create room' }).click();
      const codeElement = page.locator('strong').filter({ hasText: /^[A-HJ-NP-Z2-9]{6}$/ });
      await expect(codeElement).toBeVisible();
      const roomCode = (await codeElement.textContent()) ?? '';

      for (let index = 0; index < guests.length; index += 1) {
        const guest = guests[index];
        // Seat assignment is deterministic only when each join completes first.
        // eslint-disable-next-line no-await-in-loop
        await guest.goto(new URL(`/online/${roomCode}`, page.url()).toString());
        // eslint-disable-next-line no-await-in-loop
        await guest.getByLabel('display name').fill(`Guest ${index + 2}`);
        // eslint-disable-next-line no-await-in-loop
        await guest.getByRole('button', { name: 'Join room' }).click();
        // eslint-disable-next-line no-await-in-loop
        await expect(page.getByText(`P${index + 2} · Guest ${index + 2}`)).toBeVisible();
      }

      await page.getByRole('button', { name: 'Ready' }).click();
      await guests[0].getByRole('button', { name: 'Ready' }).click();
      await guests[1].getByRole('button', { name: 'Ready' }).click();
      await page.waitForTimeout(500);
      await expect(page).not.toHaveURL(/\/play$/);
      await expect(guests[0]).not.toHaveURL(/\/play$/);
      await expect(guests[1]).not.toHaveURL(/\/play$/);

      await guests[2].getByRole('button', { name: 'Ready' }).click();
      await page.waitForTimeout(250);
      await expect(page).not.toHaveURL(/\/play$/);
      await page.getByRole('button', { name: 'Start battle' }).click();
      await Promise.all([page, ...guests].map((playerPage) => (
        expect(playerPage).toHaveURL(new RegExp(`/online/${roomCode}/play$`))
      )));
      await expect(page.locator('canvas')).toBeVisible();
      await expect(page.getByLabel('round countdown')).toBeVisible();
      await expect(page.getByLabel('round countdown')).toBeHidden({ timeout: 15_000 });
      await page.screenshot({ path: testInfo.outputPath('online-four-player-host.png') });
    } finally {
      await Promise.all(guestContexts.map((context) => context.close()));
    }
  }
);

test('an arena room plays a city: the guest sees it, and both open on its overview', async ({ browser, page }) => {
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  try {
    await page.goto('/online');
    await page.getByLabel('display name').fill('Host');
    await page.getByRole('button', { name: /Online Arena/i }).click();
    await page.getByRole('combobox', { name: 'arena' }).click();
    await page.getByRole('option', { name: 'Rome' }).click();
    await page.getByRole('button', { name: 'Create room' }).click();
    const codeElement = page.locator('strong').filter({ hasText: /^[A-HJ-NP-Z2-9]{6}$/ });
    await expect(codeElement).toBeVisible();
    const roomCode = (await codeElement.textContent()) ?? '';

    await guest.goto(new URL(`/online/${roomCode}`, page.url()).toString());
    await guest.getByLabel('display name').fill('Guest');
    await guest.getByRole('button', { name: 'Join room' }).click();
    // Both lobbies name the city the room plays.
    await expect(page.getByText(/Online Arena · Rome/)).toBeVisible();
    await expect(guest.getByText(/Online Arena · Rome/)).toBeVisible();

    await page.getByRole('button', { name: 'Ready' }).click();
    await guest.getByRole('button', { name: 'Ready' }).click();
    await page.getByRole('button', { name: 'Start battle' }).click();
    await expect(page).toHaveURL(new RegExp(`/online/${roomCode}/play$`));
    await expect(guest).toHaveURL(new RegExp(`/online/${roomCode}/play$`));
    // The city's overview, with its OpenStreetMap credit, opens the round.
    // Read at once: the overview hands back to the players a second before GO.
    const plate = guest.getByRole('group', { name: 'map overview' });
    await expect(plate).toBeVisible({ timeout: 45_000 });
    const credit = await plate.innerText();
    expect(credit).toContain('Rome');
    expect(credit).toContain('OpenStreetMap');
    await expect(page.getByLabel('round countdown')).toBeHidden({ timeout: 30_000 });
    await expect(plate).toBeHidden();
  } finally {
    await guestContext.close();
  }
});

test('two browsers open a boss raid on Story, start together in the beast\'s arena, and lose with no reward', async ({ browser, page }, testInfo) => {
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  const guestProblems: string[] = [];
  guest.on('console', (message) => {
    if (message.type() === 'error') guestProblems.push(message.text());
  });
  guest.on('pageerror', (error) => guestProblems.push(error.message));
  try {
    await page.goto('/online');
    await page.getByLabel('display name').fill('Host');
    await page.getByRole('button', { name: /Boss Raid/i }).click();
    await page.getByRole('combobox', { name: 'tailed beast' }).click();
    await page.getByRole('option', { name: 'Shukaku · Hidden Sand Village' }).click();
    // The host picks the raid's difficulty from the campaign's levels.
    const difficulty = page.getByRole('group', { name: 'raid difficulty' });
    await expect(difficulty.getByRole('button', { name: 'Normal' })).toHaveAttribute('aria-pressed', 'true');
    await difficulty.getByRole('button', { name: 'Story' }).click();
    await expect(page.getByText(/A win pays each player 11 Embers, 38 Embers/)).toBeVisible();
    await page.getByRole('button', { name: 'Create room' }).click();
    const codeElement = page.locator('strong').filter({ hasText: /^[A-HJ-NP-Z2-9]{6}$/ });
    await expect(codeElement).toBeVisible();
    const roomCode = (await codeElement.textContent()) ?? '';

    await guest.goto(new URL(`/online/${roomCode}`, page.url()).toString());
    await guest.getByLabel('display name').fill('Guest');
    await guest.getByRole('button', { name: 'Join room' }).click();
    // Both lobbies name the beast the room fights, and the host's difficulty.
    await expect(page.getByText('Boss Raid · Shukaku · Hidden Sand Village · Story')).toBeVisible();
    await expect(guest.getByText('Boss Raid · Shukaku · Hidden Sand Village · Story')).toBeVisible();

    await page.getByRole('button', { name: 'Ready' }).click();
    await guest.getByRole('button', { name: 'Ready' }).click();
    await page.getByRole('button', { name: 'Start raid' }).click();
    await expect(page).toHaveURL(new RegExp(`/online/${roomCode}/play$`));
    await expect(guest).toHaveURL(new RegExp(`/online/${roomCode}/play$`));
    await expect(page.locator('canvas')).toBeVisible();

    // No village first: both seats start facing Shukaku, its health scaled
    // for two on Story (940 on Normal), with the team's shared lives.
    await Promise.all([page, guest].map(async (seat) => {
      await expect(seat.getByLabel('Shukaku boss status')).toContainText('730/730 HP', { timeout: 45_000 });
      await expect(seat.getByLabel('mission objectives')).toContainText('Shukaku Raid · Lives 3/3');
    }));
    // After the countdown and its entrance, the beast attacks.
    await expect(page.getByLabel('round countdown')).toBeHidden({ timeout: 30_000 });
    await expect(guest.getByLabel('Shukaku boss status'))
      .toContainText(/[1-9]\d* danger zones/, { timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath('online-raid-host.png') });
    // Two idle seats spend their three lives in about ten seconds. A lost
    // raid pays nothing: no reward line, and no Embers in either save. (A won
    // raid's reward is checked in server/onlineServer.raid.test.ts and
    // OnlineGameScreen.test.tsx: a browser cannot win without playing.)
    await Promise.all([page, guest].map(async (seat) => {
      const result = seat.getByRole('dialog', { name: 'online match result' });
      await expect(result).toContainText('Every ninja fell.', { timeout: 45_000 });
      await expect(result.getByRole('button', { name: 'Ready for rematch' })).toBeVisible();
      await expect(result.getByRole('status', { name: 'raid reward' })).toHaveCount(0);
      const save = await seat.evaluate(() => localStorage.getItem('shinobiArenaStoryProgress'));
      expect(save === null ? 0 : JSON.parse(save).currency).toBe(0);
    }));
    expect(guestProblems).toEqual([]);
  } finally {
    await guestContext.close();
  }
});

// The host's tab talks to the room server over a link that holds every
// message this long each way.
const LINK_DELAY_MS = 100;

test('the own fighter moves at the key press, a round trip before the server shows it', async ({ browser, page }, testInfo) => {
  await page.routeWebSocket((url) => url.port === '8787', (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => { setTimeout(() => server.send(message), LINK_DELAY_MS); });
    server.onMessage((message) => { setTimeout(() => socket.send(message), LINK_DELAY_MS); });
  });
  // Records when the own fighter is drawn moving and when the server moved it.
  await page.addInitScript(() => {
    // eslint-disable-next-line no-underscore-dangle
    window.__bombermanNet = { events: [] };
  });
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  try {
    await page.goto('/online');
    await page.getByLabel('display name').fill('Host');
    await page.getByRole('button', { name: /Online Arena/i }).click();
    // A city: no versus monsters to end the round under the test.
    await page.getByRole('combobox', { name: 'arena' }).click();
    await page.getByRole('option', { name: 'Rome' }).click();
    await page.getByRole('button', { name: 'Create room' }).click();
    const codeElement = page.locator('strong').filter({ hasText: /^[A-HJ-NP-Z2-9]{6}$/ });
    await expect(codeElement).toBeVisible();
    const roomCode = (await codeElement.textContent()) ?? '';

    await guest.goto(new URL(`/online/${roomCode}`, page.url()).toString());
    await guest.getByLabel('display name').fill('Guest');
    await guest.getByRole('button', { name: 'Join room' }).click();
    await expect(page.getByText('P2 · Guest')).toBeVisible();
    await page.getByRole('button', { name: 'Ready' }).click();
    await guest.getByRole('button', { name: 'Ready' }).click();
    await page.getByRole('button', { name: 'Start battle' }).click();
    await expect(page).toHaveURL(new RegExp(`/online/${roomCode}/play$`));
    const countdown = page.getByLabel('round countdown');
    await expect(countdown).toBeVisible({ timeout: 45_000 });
    await expect(countdown).toBeHidden({ timeout: 45_000 });

    // The status bar shows the measured round trip.
    const status = page.getByLabel('online match status');
    await expect(status.getByLabel(/^round trip \d+ ms, (good|fair|poor)$/)).toBeVisible();
    const shownRtt = Number(/(\d+) ms/.exec(await status.innerText())?.[1]);
    expect(shownRtt).toBeGreaterThanOrEqual(2 * LINK_DELAY_MS);

    type Timing = { input: number; drawn: number; server: number } | null;
    // Walks the first way that is open from the spawn, and times that walk.
    const walk = async (keys: string[]): Promise<Timing> => {
      const [key, ...rest] = keys;
      if (!key) return null;
      // eslint-disable-next-line no-underscore-dangle
      const since = await page.evaluate(() => window.__bombermanNet?.events.length ?? 0);
      await page.keyboard.down(key);
      await page.waitForTimeout(400);
      await page.keyboard.up(key);
      await page.waitForTimeout(4 * LINK_DELAY_MS);
      const timed = await page.evaluate((from) => {
        // eslint-disable-next-line no-underscore-dangle
        const events = window.__bombermanNet?.events.slice(from) ?? [];
        const input = events.find((event) => event.kind === 'input');
        if (!input) return null;
        const moved = (kind: 'drawn' | 'server') => events.find((event) => (
          event.kind === kind && event.atMs >= input.atMs
          && (event.x !== input.x || event.y !== input.y)
        ));
        const drawn = moved('drawn');
        const server = moved('server');
        if (!drawn || !server) return null;
        return { input: input.atMs, drawn: drawn.atMs, server: server.atMs };
      }, since);
      return timed ?? walk(rest);
    };
    const timing = await walk(['d', 's', 'a', 'w']);
    expect(timing, 'the host walked from the spawn').not.toBeNull();
    const drawnMs = timing!.drawn - timing!.input;
    const serverMs = timing!.server - timing!.input;
    testInfo.annotations.push({
      type: 'latency',
      description: `round trip ${shownRtt} ms; own fighter drawn moving after `
        + `${drawnMs.toFixed(1)} ms, server snapshot showed it after ${serverMs.toFixed(1)} ms`,
    });
    // Drawn in the same task as the key press; the server needs the round trip.
    expect(drawnMs).toBeLessThan(20);
    expect(serverMs).toBeGreaterThanOrEqual(2 * LINK_DELAY_MS);
    await page.screenshot({ path: testInfo.outputPath('online-host-predicted.png') });
  } finally {
    await guestContext.close();
  }
});

test('a dropped bomb reaches the browser as one map cell, and every edit fits its state', async ({ browser, page }, testInfo) => {
  // Watches the host's socket: what the server sends, and whether the tab
  // ever had to ask for a whole state again (protocol 6).
  const fromServer: string[] = [];
  const fromTab: string[] = [];
  await page.routeWebSocket((url) => url.port === '8787', (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      fromTab.push(String(message));
      server.send(message);
    });
    server.onMessage((message) => {
      fromServer.push(String(message));
      socket.send(message);
    });
  });
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  try {
    await page.goto('/online');
    await page.getByLabel('display name').fill('Host');
    await page.getByRole('button', { name: /Online Arena/i }).click();
    await page.getByRole('combobox', { name: 'arena' }).click();
    await page.getByRole('option', { name: 'Rome' }).click();
    await page.getByRole('button', { name: 'Create room' }).click();
    const codeElement = page.locator('strong').filter({ hasText: /^[A-HJ-NP-Z2-9]{6}$/ });
    await expect(codeElement).toBeVisible();
    const roomCode = (await codeElement.textContent()) ?? '';

    await guest.goto(new URL(`/online/${roomCode}`, page.url()).toString());
    await guest.getByLabel('display name').fill('Guest');
    await guest.getByRole('button', { name: 'Join room' }).click();
    await expect(page.getByText('P2 · Guest')).toBeVisible();
    await page.getByRole('button', { name: 'Ready' }).click();
    await guest.getByRole('button', { name: 'Ready' }).click();
    await page.getByRole('button', { name: 'Start battle' }).click();
    const countdown = page.getByLabel('round countdown');
    await expect(countdown).toBeVisible({ timeout: 45_000 });
    await expect(countdown).toBeHidden({ timeout: 45_000 });

    const since = fromServer.length;
    await page.keyboard.press('2');
    type Snapshot = { type: string; state?: unknown; cells?: [number, number, unknown][] };
    const snapshots = () => fromServer.slice(since)
      .map((raw) => JSON.parse(raw) as Snapshot)
      .filter((message) => message.type === 'snapshot');
    await expect.poll(
      () => snapshots().flatMap((snapshot) => snapshot.cells ?? [])
        .filter(([, , cell]) => (cell as { ownerId?: string }).ownerId === 'player1').length,
      { timeout: 15_000 }
    ).toBe(1);
    // The fuse burns and the blast clears its cell: more edits to apply.
    await expect.poll(
      () => snapshots().filter((snapshot) => snapshot.cells).length,
      { timeout: 15_000 }
    ).toBeGreaterThanOrEqual(2);
    await expect(page.getByLabel('online match status')).toContainText('Connected');

    const edits = fromServer.slice(since).filter((raw) => raw.includes('"type":"snapshot"'))
      .filter((raw) => !raw.includes('"state":'));
    testInfo.annotations.push({
      type: 'snapshots',
      description: `${edits.length} edit snapshots, largest ${Math.max(...edits.map((raw) => raw.length))} characters`,
    });
    expect(Math.max(...edits.map((raw) => raw.length))).toBeLessThan(4096);
    expect(fromTab.filter((raw) => raw.includes('"type":"resync"'))).toEqual([]);
  } finally {
    await guestContext.close();
  }
});
