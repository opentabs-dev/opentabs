/** Validate the actual plugin artifacts once before starting browser workers. */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const PLUGIN_DIR = resolve('plugins/e2e-test/dist');
const PLUGIN_SDK_PKG_PATH = resolve('platform/plugin-sdk/package.json');
const REQUIRED_FILES = ['tools.json', 'adapter.iife.js'] as const;

/**
 * Fail fast if OPENTABS_CONFIG_DIR points to the real ~/.opentabs directory.
 * E2E tests must use isolated temp directories — running against the host
 * config would corrupt the user's real configuration.
 */
const assertNotRealConfigDir = (): void => {
  const configDir = process.env.OPENTABS_CONFIG_DIR;
  if (configDir && resolve(configDir) === resolve(join(homedir(), '.opentabs'))) {
    throw new Error(
      'OPENTABS_CONFIG_DIR points to the real ~/.opentabs directory. ' +
        'E2E tests must use isolated config directories to avoid corrupting host configuration.',
    );
  }
};

export default function globalSetup(): void {
  assertNotRealConfigDir();

  const missing = REQUIRED_FILES.filter(file => !existsSync(resolve(PLUGIN_DIR, file)));

  if (missing.length > 0) {
    throw new Error(
      `E2E test plugin not built (missing: ${missing.join(', ')}).\nRun npm run test:e2e to build the fixtures.`,
    );
  }

  const manifest = JSON.parse(readFileSync(resolve(PLUGIN_DIR, 'tools.json'), 'utf8')) as { sdkVersion?: string };
  const sdk = JSON.parse(readFileSync(PLUGIN_SDK_PKG_PATH, 'utf8')) as { version: string };
  if (manifest.sdkVersion !== sdk.version) {
    throw new Error('E2E plugin manifest must match the workspace SDK. Run npm run test:e2e to rebuild fixtures.');
  }
}
