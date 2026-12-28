import { execFile, execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { type PackageInfo, packagesFor, parseTarget, ROOT } from './release-packages.ts';
import { changedPlugins, nextPatch, platformVersion, withRegistryPropagation } from './release-plan.ts';

const target = parseTarget(process.argv[2]);
const stage = process.argv[3];
const output = resolve(process.env.RUNNER_TEMP ?? tmpdir(), 'opentabs-release');
const planFile = join(output, 'plan.json');
const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
const npm = (cwd: string, ...args: string[]) => execFileSync('npm', args, { cwd, stdio: 'inherit' });
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const write = (path: string, data: unknown) => writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);

function plan(): PackageInfo[] {
  const packages = packagesFor(target);
  if (target === 'platform') {
    const current = packages[0]?.version;
    const version = platformVersion(
      packages,
      process.env.RELEASE_VERSION,
      Boolean(git('tag', '--list', `v${current}`)),
    );
    if (!version) return [];
    if (git('tag', '--list', `v${version}`)) throw new Error(`v${version} is already tagged.`);
    return packages.map(pkg => ({ ...pkg, version }));
  }
  const current = packagesFor('platform')[0]?.version;
  if (!git('tag', '--list', `v${current}`)) {
    console.log('Waiting for the platform release commit and its CI run.');
    return [];
  }
  // Compare with the last recorded publication, covering pushes whose CI was superseded.
  const base = git('log', '-1', '--first-parent', '--format=%H', '--grep=^chore: auto-publish plugin version bumps');
  if (!base) throw new Error('Cannot locate the last plugin release. Fetch the full main history.');
  const paths = git('diff', '--name-only', base, 'HEAD', '--', 'plugins/').split('\n');
  const selected = changedPlugins(packages, paths);
  return selected.map(pkg => ({ ...pkg, version: nextPatch(pkg.version) }));
}

function updateManifest(pkg: PackageInfo) {
  const path = join(ROOT, pkg.directory, 'package.json');
  const manifest = read(path);
  manifest.version = pkg.version;
  if (target === 'platform') {
    for (const deps of [manifest.dependencies, manifest.devDependencies, manifest.peerDependencies]) {
      for (const name of Object.keys(deps ?? {})) if (name.startsWith('@opentabs-dev/')) deps[name] = `^${pkg.version}`;
    }
  } else {
    const lockPath = join(ROOT, pkg.directory, 'package-lock.json');
    const lock = read(lockPath);
    lock.version = pkg.version;
    lock.packages[''].version = pkg.version;
    write(lockPath, lock);
  }
  write(path, manifest);
}

async function parallel(packages: PackageInfo[], task: (pkg: PackageInfo) => Promise<void>) {
  const queue = packages.values();
  const worker = async () => {
    for (const pkg of queue) await task(pkg);
  };
  await Promise.all(Array.from({ length: 4 }, worker));
}

function runInPlugin(directory: string, ...args: string[]): Promise<void> {
  return new Promise((resolveRun, reject) => {
    const child = spawn('npm', args, { cwd: join(ROOT, directory), stdio: 'inherit' });
    child.once('error', reject);
    child.once('close', code =>
      code === 0 ? resolveRun() : reject(new Error(`${directory}: npm ${args[0]} failed (${code})`)),
    );
  });
}

async function build(packages: PackageInfo[]) {
  for (const pkg of packages) updateManifest(pkg);
  if (target === 'platform') {
    const path = join(ROOT, 'platform/browser-extension/manifest.json');
    const manifest = read(path);
    manifest.version = packages[0]?.version;
    write(path, manifest);
    npm(ROOT, 'install', '--package-lock-only', '--ignore-scripts');
    npm(ROOT, 'ci', '--ignore-scripts');
    npm(
      ROOT,
      'exec',
      '--offline',
      '--',
      'biome',
      'format',
      '--write',
      path,
      ...packages.map(pkg => join(pkg.directory, 'package.json')),
    );
    for (const command of ['build:force', 'type-check', 'lint', 'check:platform-versions', 'test'])
      npm(ROOT, 'run', command);
  } else {
    await parallel(packages, async ({ directory }) => {
      await runInPlugin(directory, 'ci', '--ignore-scripts');
      await runInPlugin(directory, 'run', 'check');
      for (const name of ['adapter.iife.js', 'tools.json'])
        if (!existsSync(join(ROOT, directory, 'dist', name))) throw new Error(`Missing ${name} in ${directory}`);
    });
  }
  const tarballs = [];
  for (const pkg of packages) {
    const packed = JSON.parse(
      execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', output], {
        cwd: join(ROOT, pkg.directory),
        encoding: 'utf8',
      }),
    )[0];
    if (packed.name !== pkg.name || packed.version !== pkg.version)
      throw new Error(`Incorrect tarball for ${pkg.name}`);
    tarballs.push(join(output, packed.filename));
  }
  if (target === 'platform') smokeTest(tarballs, packages[0]?.version);
  const files = packages.flatMap(pkg => [`${pkg.directory}/package.json`, `${pkg.directory}/package-lock.json`]);
  if (target === 'platform') files.push('package-lock.json', 'platform/browser-extension/manifest.json');
  writeFileSync(
    join(output, 'versions.patch'),
    execFileSync('git', ['diff', '--binary', '--', ...files], { cwd: ROOT, maxBuffer: 32 * 1024 * 1024 }),
  );
}

function smokeTest(tarballs: string[], version: string | undefined) {
  const cwd = mkdtempSync(join(tmpdir(), 'opentabs-smoke-'));
  try {
    write(join(cwd, 'package.json'), { private: true });
    npm(cwd, 'install', '--ignore-scripts', '--no-audit', '--no-fund', ...tarballs);
    const cli = join(cwd, 'node_modules/.bin/opentabs');
    const run = (...args: string[]) =>
      execFileSync(cli, args, {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, OPENTABS_CONFIG_DIR: join(cwd, 'config'), OPENTABS_TELEMETRY_DISABLED: '1' },
      });
    if (run('--version').trim() !== version) throw new Error('Installed CLI version mismatch');
    run('--help');
    run('start', '--show-config');
    if (!run('config', 'path').trim().startsWith('/')) throw new Error('Invalid config path');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

const install = promisify(execFile);

async function syncPlugins(version: string) {
  const names = ['@opentabs-dev/plugin-sdk', '@opentabs-dev/plugin-tools'];
  await parallel(packagesFor('plugins'), async ({ directory }) => {
    const path = join(ROOT, directory, 'package.json');
    const pkg = read(path);
    for (const deps of [pkg.dependencies, pkg.devDependencies])
      for (const name of names) if (deps?.[name]) deps[name] = `^${version}`;
    write(path, pkg);
    // A version URL can be live before npm's dependency index contains it.
    // Wait for the same resolver that produces the plugin lockfile.
    await withRegistryPropagation(version, async retry => {
      await install(
        'npm',
        ['install', '--package-lock-only', '--ignore-scripts', ...(retry ? ['--prefer-online'] : [])],
        {
          cwd: join(ROOT, directory),
        },
      );
    });
    const lock = read(join(ROOT, directory, 'package-lock.json'));
    for (const name of names) {
      if (
        (pkg.dependencies?.[name] || pkg.devDependencies?.[name]) &&
        lock.packages[`node_modules/${name}`]?.version !== version
      ) {
        throw new Error(`${directory} did not resolve ${name}@${version}`);
      }
    }
    await runInPlugin(directory, 'ci', '--ignore-scripts');
    await runInPlugin(directory, 'run', 'build');
  });
}

if (stage === 'plan') {
  const packages = plan();
  for (const pkg of packages) console.log(`${pkg.name}@${pkg.version}`);
  if (!packages.length) console.log('No packages to publish.');
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `ready=${packages.length > 0}\nversion=${packages[0]?.version ?? ''}\n`);
  mkdirSync(output, { recursive: true });
  write(planFile, packages);
} else if (stage === 'build') {
  const packages: PackageInfo[] = read(planFile);
  if (packages.length) await build(packages);
} else if (stage === 'sync' && target === 'platform') {
  const packages: PackageInfo[] = read(planFile);
  const version = packages[0]?.version;
  if (!version) throw new Error('No platform version in release plan.');
  await syncPlugins(version);
} else throw new Error('Expected plan, build or sync.');
