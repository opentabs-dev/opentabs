import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from './fixtures.js';

const root = resolve(import.meta.dirname, '..');
const sdk = 'platform/plugin-sdk/package.json';
const current = (JSON.parse(readFileSync(join(root, sdk), 'utf8')) as { version: string }).version;

// Run the actual CLI in a disposable project. Each selected plugin writes a
// marker, so these assertions cover the build as well as argument parsing.
function build(versions: Record<string, string | null>, ...flags: string[]) {
  const dir = test.info().outputPath('project');
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  mkdirSync(join(dir, 'platform/plugin-sdk'), { recursive: true });
  copyFileSync(join(root, 'scripts/plugins.ts'), join(dir, 'scripts/plugins.ts'));
  copyFileSync(join(root, sdk), join(dir, sdk));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  for (const [name, version] of Object.entries(versions)) {
    const folder = join(dir, 'plugins', name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, 'package.json'),
      JSON.stringify({ name, version: '1.0.0', scripts: { build: 'node build.js' } }),
    );
    writeFileSync(join(folder, 'build.js'), "require('node:fs').writeFileSync('built', 'ok');");
    if (version)
      writeFileSync(
        join(folder, 'package-lock.json'),
        JSON.stringify({
          lockfileVersion: 3,
          packages: { 'node_modules/@opentabs-dev/plugin-sdk': { version } },
        }),
      );
  }
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', join(dir, 'scripts/plugins.ts'), '--build', ...flags],
    {
      cwd: root,
      encoding: 'utf8',
      timeout: 30000,
      env: {
        ...process.env,
        OPENTABS_CONFIG_DIR: join(dir, 'config'),
        npm_config_offline: 'true',
        npm_config_audit: 'false',
      },
    },
  );
  if (result.error) throw result.error;
  const built = Object.keys(versions).filter(name => existsSync(join(dir, 'plugins', name, 'built')));
  return { built, status: result.status, stderr: result.stderr, stdout: result.stdout };
}

test('filter builds only the requested plugins', () => {
  const result = build({ alpha: null, beta: null, gamma: null }, '--filter=beta,gamma');
  expect(result.status, result.stderr).toBe(0);
  expect(result.built).toEqual(['beta', 'gamma']);
});

test('unknown names fail before building any plugin', () => {
  const result = build({ alpha: null, beta: null }, '--filter=alpha,missing');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Unknown plugin(s): missing');
  expect(result.stderr).toContain('Available: alpha, beta');
  expect(result.built).toEqual([]);
});

test('affected builds outdated and unlocked plugins, skipping current ones', () => {
  const result = build({ alpha: current, beta: '0.0.1', gamma: null }, '--affected');
  expect(result.status, result.stderr).toBe(0);
  expect(result.built).toEqual(['beta', 'gamma']);
});

test('affected succeeds without building when all versions match', () => {
  const result = build({ alpha: current, beta: current }, '--affected');
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('All plugins are up to date');
  expect(result.built).toEqual([]);
});

test('filter and affected select their intersection', () => {
  const result = build({ alpha: current, beta: '0.0.1', gamma: '0.0.1' }, '--filter=alpha,beta', '--affected');
  expect(result.status, result.stderr).toBe(0);
  expect(result.built).toEqual(['beta']);
});
