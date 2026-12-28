/** Inspect trusted publishers, or register missing ones through npm's browser-based 2FA flow. */
import { execFileSync, spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { packagesFor, parseTarget, REGISTRY, REPOSITORY, ROOT, trustStatus } from './release-packages.ts';

const { values } = parseArgs({
  options: {
    target: { type: 'string', default: 'plugins' },
    only: { type: 'string' },
    'dry-run': { type: 'boolean' },
    check: { type: 'boolean' },
    apply: { type: 'boolean' },
  },
});
const target = parseTarget(values.target);
if ([values.apply, values.check, values['dry-run']].filter(Boolean).length > 1)
  throw new Error('Select one of --dry-run, --check or --apply.');
const all = packagesFor(target);
const requested = values.only?.split(',').map(value => value.trim());
const packages = requested
  ? all.filter(pkg => requested.includes(pkg.name) || requested.includes(pkg.directory.split('/')[1] ?? ''))
  : all;
if (!packages.length || (requested && packages.length !== requested.length))
  throw new Error('Unknown or duplicate package in --only.');
const file = `publish-${target}.yml`;
console.log(`${REPOSITORY} / ${file} (${packages.length} packages)`);
if (!values.apply && !values.check) {
  for (const pkg of packages) console.log(pkg.name);
  console.log('Preview only. Run with --check to inspect npm, or --apply to add missing publishers.');
} else {
  const npm = (args: string[], capture = false) =>
    execFileSync('npm', [...args, `--registry=${REGISTRY}`], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['inherit', capture ? 'pipe' : 'inherit', 'inherit'],
    });
  const [major, minor] = npm(['--version'], true).trim().split('.').map(Number);
  if (!major || major < 11 || (major === 11 && (minor ?? 0) < 15))
    throw new Error('npm trust requires npm 11.15 or newer.');
  npm(['whoami']);
  console.log('A matching CLI configuration can still be expired. Check publisher status in the npm package settings.');
  // npm only offers its interactive approval flow when both streams are terminals.
  // Keep challenge URLs out of the JSON parser and re-read the package after approval.
  const inspect = (name: string) => {
    const args = ['trust', 'list', name];
    const query = () =>
      spawnSync('npm', [...args, '--json', `--registry=${REGISTRY}`], { cwd: ROOT, encoding: 'utf8' });
    let result = query();
    if (result.error) throw result.error;
    if (result.status !== 0 && /\bEOTP\b/.test(result.stdout + result.stderr)) {
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        throw new Error('Run release:trust in an interactive terminal to approve the npm verification request.');
      }
      console.log('Approve in npm and select the five-minute verification window for batch operations.');
      npm(args);
      result = query();
    }
    if (result.error) throw result.error;
    if (result.status !== 0) {
      const code = /\bE[A-Z0-9]+\b/.exec(result.stdout + result.stderr)?.[0] ?? result.status;
      throw new Error(`Cannot verify npm trust for ${name} (${code}). Run npm trust list ${name} in your terminal.`);
    }
    return trustStatus(result.stdout, target);
  };
  let failures = 0;
  for (const { name } of packages) {
    let status = inspect(name);
    if (status === 'missing' && values.apply) {
      npm(['trust', 'github', name, '--repository', REPOSITORY, '--file', file, '--allow-publish', '--yes']);
      status = inspect(name);
    }
    console.log(`${name}: ${status}`);
    if (status !== 'configured') failures++;
  }
  if (failures) {
    console.error(`${failures} package(s) need attention. Existing publishers were preserved.`);
    process.exitCode = 1;
  }
}
