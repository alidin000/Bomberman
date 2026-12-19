import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import type { Plugin } from 'vite';
import { BUILD_META_NAME, SERVICE_WORKER_PATH } from '../../src/offline/serviceWorker';

// Writes /sw.js (src/offline/serviceWorker.ts) into a production build, with
// the list of files it keeps for offline play and an id for this build, and
// puts the same id into index.html so the page knows which build it is.
// Hand-written rather than vite-plugin-pwa: the worker is one small file the
// game controls, and the build gains no dependency (esbuild is already one).

// Files a player never needs offline: source maps, the font and map licence
// texts (kept in the build for the record), the link-preview card, the worker.
const NOT_KEPT = [
  /\.map$/,
  /(^|\/)(OFL-[^/]*|README|NOTICE)\.txt$/,
  /^social-card\.jpg$/,
  /^sw\.js$/,
];

/** The root-relative paths the worker keeps, '/' standing for index.html. */
export function precachePaths(files: Iterable<string>): string[] {
  return [...files]
    .filter((file) => !NOT_KEPT.some((pattern) => pattern.test(file)))
    .map((file) => (file === 'index.html' ? '/' : `/${file}`))
    .sort();
}

/** Changes whenever any file of the build does, and only then. */
export function buildIdOf(files: ReadonlyMap<string, string | Uint8Array>): string {
  const hash = createHash('sha256');
  [...files.keys()].sort().forEach((name) => {
    hash.update(`${name}\0`);
    hash.update(files.get(name) as string | Uint8Array);
    hash.update('\0');
  });
  return hash.digest('hex').slice(0, 12);
}

export function withBuildMeta(html: string, buildId: string): string {
  if (!html.includes('</head>')) throw new Error('index.html has no </head> for the build id');
  const meta = `<meta name="${BUILD_META_NAME}" content="${buildId}" />`;
  return html.replace('</head>', `  ${meta}\n  </head>`);
}

function filesUnder(dir: string): string[] {
  if (!dir) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((name) => name.replace(/\\/g, '/'))
    .filter((name) => statSync(join(dir, name)).isFile());
}

export function serviceWorkerPlugin(): Plugin {
  let root = '';
  let publicDir = '';
  return {
    name: 'shinobi-service-worker',
    apply: 'build',
    // After Vite's HTML plugin has written index.html into the bundle.
    enforce: 'post',
    configResolved(config) {
      root = config.root;
      publicDir = config.publicDir;
    },
    async generateBundle(_options, bundle) {
      // What the build folder will hold: the public folder, then the bundle
      // (whose index.html replaces public/index.html).
      const files = new Map<string, string | Uint8Array>();
      filesUnder(publicDir).forEach((name) => files.set(name, readFileSync(join(publicDir, name))));
      Object.values(bundle).forEach((output) => {
        files.set(output.fileName, output.type === 'chunk' ? output.code : output.source);
      });
      const html = bundle['index.html'];
      if (!html || html.type !== 'asset') {
        this.error('The service worker needs index.html in the build.');
        return;
      }
      const buildId = buildIdOf(files);
      html.source = withBuildMeta(String(html.source), buildId);

      const config = { buildId, precache: precachePaths(files.keys()) };
      const worker = await build({
        stdin: {
          contents: [
            "import { installServiceWorker } from './src/offline/serviceWorker';",
            `installServiceWorker(self, ${JSON.stringify(config)});`,
          ].join('\n'),
          resolveDir: root,
          loader: 'ts',
          sourcefile: 'sw.ts',
        },
        bundle: true,
        write: false,
        format: 'iife',
        minify: true,
        target: 'es2020',
        logLevel: 'silent',
      });
      this.emitFile({
        type: 'asset',
        fileName: SERVICE_WORKER_PATH.slice(1),
        source: worker.outputFiles[0].text,
      });
    },
  };
}
