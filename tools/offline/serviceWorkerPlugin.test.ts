// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildIdOf, precachePaths, serviceWorkerPlugin } from './serviceWorkerPlugin';

type Emitted = { fileName: string; source: string };
type Output =
  | { type: 'asset'; fileName: string; source: string }
  | { type: 'chunk'; fileName: string; code: string };

// A public folder like the game's, in a scratch directory.
function publicFolder() {
  const dir = mkdtempSync(join(tmpdir(), 'sw-public-'));
  mkdirSync(join(dir, 'fonts'));
  mkdirSync(join(dir, 'maps', 'city'), { recursive: true });
  writeFileSync(join(dir, 'index.html'), '<html>legacy</html>');
  writeFileSync(join(dir, 'fonts', 'bangers-latin.woff2'), 'font');
  writeFileSync(join(dir, 'fonts', 'OFL-Bangers.txt'), 'licence');
  writeFileSync(join(dir, 'maps', 'city', 'rome.txt'), 'map');
  writeFileSync(join(dir, 'maps', 'city', 'NOTICE.txt'), 'credit');
  writeFileSync(join(dir, 'social-card.jpg'), 'card');
  return dir;
}

async function runBuild(publicDir: string, script = 'console.log(1)') {
  const plugin = serviceWorkerPlugin() as unknown as {
    configResolved(config: { root: string; publicDir: string }): void;
    generateBundle(this: unknown, options: unknown, bundle: Record<string, Output>): Promise<void>;
  };
  plugin.configResolved({ root: process.cwd(), publicDir });
  const bundle: Record<string, Output> = {
    'index.html': {
      type: 'asset', fileName: 'index.html', source: '<html><head>\n  </head></html>',
    },
    'assets/index-abc.js': { type: 'chunk', fileName: 'assets/index-abc.js', code: script },
    'assets/index-abc.js.map': { type: 'asset', fileName: 'assets/index-abc.js.map', source: '{}' },
  };
  const emitted: Emitted[] = [];
  const context = {
    emitFile: (file: Emitted) => emitted.push(file),
    error: (message: string) => { throw new Error(message); },
  };
  await plugin.generateBundle.call(context, {}, bundle);
  return { html: (bundle['index.html'] as { source: string }).source, emitted };
}

describe('the service worker build step', () => {
  it('keeps what the game loads, not the licence texts, maps of the code or the link card', () => {
    expect(precachePaths([
      'index.html', 'assets/index-abc.js', 'assets/index-abc.js.map', 'fonts/bangers-latin.woff2',
      'fonts/OFL-Bangers.txt', 'fonts/README.txt', 'maps/city/rome.txt', 'maps/city/NOTICE.txt',
      'music/tracks.json', 'manifest.webmanifest', 'social-card.jpg', 'sw.js',
    ])).toEqual([
      '/', '/assets/index-abc.js', '/fonts/bangers-latin.woff2', '/manifest.webmanifest',
      '/maps/city/rome.txt', '/music/tracks.json',
    ]);
  });

  it('gives a build a new id when any file changes, and the same id otherwise', () => {
    const files = new Map<string, string>([['a.js', 'one'], ['b.js', 'two']]);
    const id = buildIdOf(files);
    expect(buildIdOf(new Map([['b.js', 'two'], ['a.js', 'one']]))).toBe(id);
    expect(buildIdOf(new Map([['a.js', 'one'], ['b.js', 'three']]))).not.toBe(id);
  });

  it('writes a runnable /sw.js and the same build id into index.html', async () => {
    const dir = publicFolder();
    try {
      const first = await runBuild(dir);
      const buildId = first.html.match(/<meta name="app-build" content="(\w+)" \/>/)?.[1];
      expect(buildId).toMatch(/^[0-9a-f]{12}$/);
      expect(first.emitted.map((file) => file.fileName)).toEqual(['sw.js']);

      // The worker as a browser runs it: it installs with this build's list.
      const listeners = new Map<string, (event: unknown) => void>();
      const added: string[][] = [];
      const scope = {
        location: { origin: 'https://shinobi.example' },
        caches: {
          open: async () => ({
            addAll: async (requests: Request[]) => {
              added.push(requests.map((request) => new URL(request.url).pathname));
            },
          }),
        },
        skipWaiting: async () => undefined,
        addEventListener: (type: string, listener: (event: unknown) => void) => {
          listeners.set(type, listener);
        },
      };
      new Function('self', first.emitted[0].source)(scope);
      expect([...listeners.keys()].sort()).toEqual(['activate', 'fetch', 'install']);
      let installing: Promise<unknown> = Promise.resolve();
      listeners.get('install')?.({ waitUntil: (work: Promise<unknown>) => { installing = work; } });
      await installing;
      expect(added).toEqual([
        ['/', '/assets/index-abc.js', '/fonts/bangers-latin.woff2', '/maps/city/rome.txt'],
      ]);
      expect(first.emitted[0].source).toContain(`buildId:"${buildId}"`);

      // A new deploy of other code: a new id, so open pages learn of it.
      const second = await runBuild(dir, 'console.log(2)');
      expect(second.html).not.toContain(buildId as string);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
