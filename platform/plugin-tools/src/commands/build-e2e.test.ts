import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

const root = resolve(import.meta.dirname, '../../../..');
const cli = join(root, 'platform/plugin-tools/dist/cli.js');
const temp = mkdtempSync(join(tmpdir(), 'opentabs-build-'));
const fixture = join(temp, 'fixture');
const env = { ...process.env, OPENTABS_CONFIG_DIR: join(temp, 'config'), OPENTABS_SKIP_NOTIFY: '1' };
const runBuild = (cwd: string) => spawnSync(process.execPath, [cli, 'build'], { cwd, env, encoding: 'utf8' });
const read = (dir: string, file: string): string => readFileSync(join(dir, file), 'utf8');

const copyFixture = (name: string): string => {
  const dir = join(temp, name);
  cpSync(fixture, dir, { recursive: true, filter: path => path !== join(fixture, 'node_modules') });
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'junction');
  return dir;
};

describe('opentabs-plugin build', () => {
  beforeAll(() => {
    // Resolve the compiler, SDK and Zod from the workspace under test. Start
    // from source so an existing plugin installation cannot mask a broken build.
    mkdirSync(env.OPENTABS_CONFIG_DIR);
    const source = join(root, 'plugins/e2e-test');
    cpSync(source, fixture, {
      recursive: true,
      filter: file =>
        !['dist', 'node_modules'].includes(file.slice(source.length + 1)) && !file.endsWith('.tsbuildinfo'),
    });
    // The builder reads SDK metadata relative to the plugin itself.
    symlinkSync(join(root, 'node_modules'), join(fixture, 'node_modules'), 'junction');
    const { status, stdout, stderr } = runBuild(fixture);
    expect(status, stderr || stdout).toBe(0);
    expect(stdout).toContain('Compiled output not found, running tsc...');
    expect(stdout).toContain('Built ');
  });

  afterAll(() => rmSync(temp, { recursive: true, force: true }));

  test('generates a manifest with named tools and both schemas', () => {
    const manifest = JSON.parse(read(fixture, 'dist/tools.json')) as {
      sdkVersion: string;
      tools: Record<string, unknown>[];
    };
    expect(manifest.sdkVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(manifest.tools.length).toBeGreaterThan(0);
    for (const tool of manifest.tools) {
      for (const key of ['name', 'displayName', 'description', 'icon']) expect(tool[key]).toMatch(/\S/);
      expect(tool.input_schema).toBeInstanceOf(Object);
      expect(tool.output_schema).toBeInstanceOf(Object);
    }
  });

  test('bundles a frozen adapter with a content hash and CSP-compatible Zod', () => {
    const adapter = read(fixture, 'dist/adapter.iife.js');
    expect(adapter).toContain('(() => {');
    expect(adapter).toMatch(/\.__adapterHash="[a-f0-9]{64}"/);
    expect(adapter).toContain('Object.freeze');
    expect(adapter).toContain('config({ jitless: true })');
  });

  test('reports both missing entry points', () => {
    const dir = copyFixture('missing');
    rmSync(join(dir, 'dist/index.js'));
    rmSync(join(dir, 'src/index.ts'));
    const { status, stderr } = runBuild(dir);
    expect(status).toBe(1);
    expect(stderr).toContain('Neither compiled output');
    expect(stderr).toContain('nor source');
  });

  test.each([
    ['invalid-name', 'plugin.name = "INVALID"'],
    ['no-tools', 'plugin.tools = []'],
  ])('validates the existing compiled entry point (%s)', (name, change) => {
    const dir = copyFixture(name);
    const entry = join(dir, 'dist/index.js');
    writeFileSync(entry, `import plugin from './original.js';\n${change};\nexport default plugin;\n`);
    cpSync(join(fixture, 'dist/index.js'), join(dir, 'dist/original.js'));
    const { status, stdout, stderr } = runBuild(dir);
    expect(stdout).not.toContain('running tsc');
    expect(status).toBe(1);
    expect(stderr).toContain('Validation failed');
  });

  test('watch rebuilds the manifest and adapter after an imported tool changes', async () => {
    const dir = copyFixture('watch');
    const child = spawn(process.execPath, [cli, 'build', '--watch'], {
      cwd: dir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', chunk => {
        output += String(chunk);
      });
    const closed = once(child, 'close');
    try {
      await vi.waitFor(() => expect(output).toContain('Watching'), { timeout: 10_000 });
      expect(output).not.toContain('running tsc');
      const description = 'Updated description from the imported module';
      const file = 'src/tools/echo.ts';
      writeFileSync(join(dir, file), read(dir, file).replace(/description: '[^']+'/, `description: '${description}'`));
      execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc')], { cwd: dir, env });
      await vi.waitFor(
        () => {
          expect(read(dir, 'dist/tools.json'), output).toContain(description);
          expect(read(dir, 'dist/adapter.iife.js'), output).toContain(description);
        },
        { timeout: 10_000 },
      );
    } finally {
      child.kill();
      await closed;
    }
  });
});
