/** Inspect trusted publishers, or register missing ones through npm's browser-based 2FA flow. */
import { execFileSync } from 'node:child_process';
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
  let failures = 0;
  for (const { name } of packages) {
    const inspect = () => trustStatus(npm(['trust', 'list', name, '--json'], true), target);
    let status = inspect();
    if (status === 'missing' && values.apply) {
      npm(['trust', 'github', name, '--repository', REPOSITORY, '--file', file, '--allow-publish', '--yes']);
      status = inspect();
    }
    console.log(`${name}: ${status}`);
    if (status !== 'configured') failures++;
  }
  if (failures) {
    console.error(`${failures} package(s) need attention. Existing publishers were preserved.`);
    process.exitCode = 1;
  }
}
