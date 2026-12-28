import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
import { DEV_RELOAD_PORT } from '../../scripts/dev-reload-constants.ts';

const base = import.meta.dirname;
const banner =
  process.env.OPENTABS_DEV === '1'
    ? readFileSync(join(base, 'src/dev/reload-client.js'), 'utf-8').replaceAll(
        '__DEV_RELOAD_PORT__',
        String(DEV_RELOAD_PORT),
      )
    : '';

// The extension loads the script and stylesheet by fixed names. Keep dynamic
// icon imports in the same module so a rebuild leaves no stale chunks.
await build({
  root: base,
  configFile: false,
  publicDir: false,
  plugins: [react({ compiler: true }), tailwindcss()],
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    target: 'es2022',
    outDir: 'dist/side-panel',
    emptyOutDir: false,
    minify: false,
    cssMinify: true,
    lib: {
      entry: join(base, 'src/side-panel/index.tsx'),
      formats: ['es'],
      fileName: () => 'side-panel.js',
      cssFileName: 'styles',
    },
    rolldownOptions: { output: { codeSplitting: false, banner } },
  },
});
