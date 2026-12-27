import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, test } from 'vitest';

const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url));
const run = promisify(execFile);
let home: string;
const invoke = (...args: string[]) =>
  run(process.execPath, [cli, ...args], {
    env: {
      ...process.env,
      HOME: home,
      PATH: home,
      USERPROFILE: home,
      OPENTABS_CONFIG_DIR: join(home, 'config'),
      CLAUDE_CONFIG_DIR: join(home, '.claude'),
      CODEX_HOME: join(home, '.codex'),
    },
  });
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'opentabs-onboard-'));
});
afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

test('a preview plans a client and skill without writing any files', async () => {
  const { stdout } = await invoke(
    'setup',
    '--client',
    'codex',
    '--register',
    '--skill',
    '--gateway',
    '--json',
    '--dry-run',
    '--port',
    '9786',
  );
  const plan = JSON.parse(stdout);
  expect(plan.registration).toBe('planned');
  expect(plan.config.mcp_servers.opentabs.args).toEqual([
    cli,
    'start',
    '--stdio',
    '--gateway',
    '--port',
    '9786',
    '--config-dir',
    join(home, 'config'),
  ]);
  expect(existsSync(plan.extensionPath)).toBe(false);
  expect(existsSync(plan.skill.path)).toBe(false);
  expect(existsSync(join(home, '.codex'))).toBe(false);
});

test.each(['codex', 'claude'])(
  'prepares an extension and preserves credentials and customized %s skills',
  async client => {
    const args = ['setup', '--client', client, '--skill', '--json'];
    const first = JSON.parse((await invoke(...args)).stdout);
    expect(first.skill.status).toBe('installed');
    expect(existsSync(join(first.extensionPath, 'manifest.json'))).toBe(true);
    const auth = join(first.extensionPath, 'auth.json');
    const secret = JSON.parse(await readFile(auth, 'utf8')).secret;
    expect(secret).toBeTruthy();
    const second = await invoke(...args);
    expect(JSON.parse(second.stdout).skill.status).toBe('unchanged');
    expect(second.stdout + second.stderr).not.toContain(secret);
    expect(JSON.parse(await readFile(auth, 'utf8')).secret).toBe(secret);
    expect(await readFile(first.skill.path, 'utf8')).toBe((await invoke('skill', 'show')).stdout);
    await writeFile(first.skill.path, 'custom');
    await expect(invoke('skill', 'install', '--client', client)).rejects.toThrow('different skill');
    expect(await readFile(first.skill.path, 'utf8')).toBe('custom');
  },
);

test('emits client-specific stdio configuration without a bearer token', async () => {
  for (const [client, key] of [
    ['vscode', 'servers'],
    ['cursor', 'mcpServers'],
    ['opencode', 'mcp'],
  ] as const) {
    const { stdout } = await invoke('setup', '--client', client, '--dry-run', '--json');
    const config = JSON.parse(stdout).config[key].opentabs;
    expect(client === 'opencode' ? config.command : [config.command, ...config.args]).toEqual([
      process.execPath,
      cli,
      'start',
      '--stdio',
      '--config-dir',
      join(home, 'config'),
    ]);
    expect(stdout).not.toContain('Bearer');
  }
});

test('missing client does not leave a partial setup', async () => {
  await expect(invoke('setup', '--client', 'codex', '--register', '--skill')).rejects.toThrow('Could not check');
  expect(existsSync(join(home, 'config', 'extension'))).toBe(false);
  expect(existsSync(join(home, '.agents'))).toBe(false);
});

test('diagnostics return a single machine-readable report when offline', async () => {
  const { stdout, stderr } = await invoke('doctor', '--port', '55228', '--json').catch(
    (error: { stdout: string; stderr: string }) => error,
  );
  const report = JSON.parse(stdout);
  expect(report.port).toBe(55228);
  expect(report.extensionConnected).toBe(false);
  expect(report.checks).toEqual(
    expect.arrayContaining([expect.objectContaining({ label: 'MCP client config', ok: false })]),
  );
  expect(stderr).not.toContain('Bearer');
});

test('the generated command retains the setup directory even when a GUI client launches it from another environment', async () => {
  const plan = JSON.parse((await invoke('setup', '--client', 'cursor', '--port', '9755', '--json')).stdout);
  const { command, args } = plan.config.mcpServers.opentabs;
  const authPath = join(plan.extensionPath, 'auth.json');
  const { secret } = JSON.parse(await readFile(authPath, 'utf8'));
  const { stdout } = await run(command, [...args.filter((arg: string) => arg !== '--stdio'), '--show-config'], {
    env: { ...process.env, HOME: home, USERPROFILE: home, OPENTABS_CONFIG_DIR: join(home, 'other') },
  });
  expect(stdout).toContain('http://127.0.0.1:9755/mcp');
  expect(stdout.includes(secret)).toBe(true);
  expect(existsSync(join(home, 'other', 'extension', 'auth.json'))).toBe(false);
});
