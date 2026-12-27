/** Bundle the service worker and offscreen document directly from TypeScript. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build, type Plugin } from 'esbuild';
import { DEV_RELOAD_PORT } from '../../scripts/dev-reload-constants.ts';

const base = import.meta.dirname;
const entries = [
  { entry: 'background', label: 'background' },
  { entry: 'offscreen/index', label: 'offscreen' },
];
const isDev = process.env.OPENTABS_DEV === '1';

// In dev mode, prepend the dev reload WebSocket client to the background bundle.
// The client connects to the relay server and triggers chrome.runtime.reload()
// on DO_UPDATE signals with id 'extension'. The banner is injected as raw text
// (not processed by esbuild), so __DEV_RELOAD_PORT__ is replaced via string substitution.
let devBgBanner = '';
if (isDev) {
  const clientPath = join(base, 'src/dev/reload-background.js');
  devBgBanner = readFileSync(clientPath, 'utf-8').replaceAll('__DEV_RELOAD_PORT__', String(DEV_RELOAD_PORT));
}

/**
 * esbuild plugin that marks `node:*` imports as external with no side effects.
 *
 * @opentabs-dev/shared re-exports runtime utilities that have top-level
 * `import` statements from Node.js builtins (child_process, crypto, fs, etc.).
 * The extension never calls these functions — it only uses shared constants
 * and browser-safe helpers like `toErrorMessage`.
 *
 * Using plain `external: ['node:*']` left bare `import ... from "node:*"` in
 * the output because esbuild assumed they might have side effects. By marking
 * them as `sideEffects: false`, esbuild can tree-shake the import statements
 * entirely when none of the imported bindings are used.
 */
const stubNodeBuiltins: Plugin = {
  name: 'stub-node-builtins',
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^node:/ }, args => ({
      path: args.path,
      external: true,
      sideEffects: false,
    }));
  },
};

await Promise.all(
  entries.map(async ({ entry, label }) => {
    await build({
      entryPoints: [join(base, 'src', `${entry}.ts`)],
      outfile: join(base, 'dist', `${entry}.js`),
      bundle: true,
      platform: 'browser',
      format: 'esm',
      banner: label === 'background' && devBgBanner ? { js: devBgBanner } : undefined,
      plugins: [stubNodeBuiltins],
    });
    console.log(`[opentabs:build:${label}] Bundled successfully`);
  }),
);
