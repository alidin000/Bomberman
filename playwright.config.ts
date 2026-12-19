import { defineConfig, devices } from '@playwright/test';

// Browser smoke tests against the production build (`npm run build` first;
// `npm run test:e2e` does both). Not 4173, Vite's own preview port, so a
// preview you already have open is never mistaken for this one.
const PORT = Number(process.env.E2E_PORT ?? 4317);
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  // A match on software WebGL (SwiftShader) runs a few frames a second, so a
  // test gets a minute; the waits inside it are on game state, not on time.
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // SwiftShader saturates a CI runner when two WebGL matches render together,
  // which can freeze countdowns for tens of seconds. Keep browser smoke tests
  // serial: the suite is faster overall when it does not retry starved frames.
  workers: 1,
  reporter: process.env.CI
    ? [['list'], ['github'], ['html', { open: 'never' }]]
    : [['list']],
  use: {
    baseURL: BASE_URL,
    // The production build keeps itself for offline play with a service
    // worker, which would serve one test's cached files to the next. Only
    // e2e/offline.spec.ts lets it run.
    serviceWorkers: 'block',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    launchOptions: {
      // CI runners have no GPU: WebGL runs on SwiftShader, which Chromium
      // only allows behind these flags.
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } },
    },
    {
      // A phone-sized screen runs the flows tagged @phone.
      name: 'phone',
      grep: /@phone/,
      use: { ...devices['Pixel 7'] },
    },
  ],
  webServer: [
    {
      command: `npm run preview -- --port ${PORT} --strictPort --host 127.0.0.1`,
      url: `${BASE_URL}/`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'npm run server:start',
      url: 'http://127.0.0.1:8787/healthz',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      // Every browser here connects from 127.0.0.1, so the per-address room
      // limits would count all tests and their retries as one player.
      env: {
        CREATE_BURST: '100',
        CREATE_COOLDOWN_MS: '0',
        MAX_ROOMS_PER_IP: '100',
      },
    },
  ],
});
