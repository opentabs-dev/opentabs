import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  workspaces: {
    '.': {
      entry: ['e2e/*.ts', 'scripts/*.ts'],
    },
    'platform/shared': {
      entry: ['src/**/*.test.ts'],
    },
    'platform/mcp-server': {
      entry: ['src/**/*.test.ts', 'src/stdio.ts', 'src/telemetry.ts'],
    },
    'platform/plugin-sdk': {},
    'platform/cli': {
      entry: ['src/**/*.test.ts'],
      ignoreDependencies: [
        // Referenced as a string literal in scaffolded package.json output, not a static import
        '@opentabs-dev/plugin-tools',
      ],
    },
    'platform/plugin-tools': {
      entry: ['src/**/*.test.ts'],
    },
    'platform/browser-extension': {
      entry: [
        'src/background.ts',
        'src/offscreen/index.ts',
        'src/side-panel/index.tsx',
        'src/side-panel/styles.css',
        'src/**/*.test.ts',
        'src/**/*.stories.tsx',
        '.storybook/globals.d.ts',
      ],
    },
    'platform/create-plugin': {},
  },
  tags: ['+@public'],
  ignoreBinaries: [
    // The project's own published CLI binary, spawned by name to start the server.
    'opentabs',
  ],
  ignore: [
    'plugins/**',
    'docs/**',
    'platform/browser-extension/side-panel/**/*.{js,css}',
    'platform/browser-extension/src/dev/*.js',
  ],
  ignoreExportsUsedInFile: true,
};

export default config;
