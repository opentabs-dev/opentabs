import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type PackageInfo,
  packagesFor,
  parseTarget,
  REGISTRY,
  REPOSITORY,
  validateVersion,
} from './release-packages.ts';
import { publishBatch, publishDecision } from './release-plan.ts';

const target = parseTarget(process.argv[2]);
const apply = process.argv[3] === '--publish';
if (
  apply &&
  (process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.GITHUB_REPOSITORY !== REPOSITORY ||
    process.env.GITHUB_REF !== 'refs/heads/main' ||
    !process.env.ACTIONS_ID_TOKEN_REQUEST_URL ||
    process.env.GITHUB_WORKFLOW_REF !== `${REPOSITORY}/.github/workflows/publish-${target}.yml@refs/heads/main`)
)
  throw new Error('Publishing requires the trusted main branch workflow.');
const dir = join(process.env.RUNNER_TEMP ?? '/tmp', 'opentabs-release');
const candidates: PackageInfo[] = JSON.parse(readFileSync(join(dir, 'plan.json'), 'utf8'));
const expected = packagesFor(target);
if (!candidates.length || new Set(candidates.map(pkg => pkg.name)).size !== candidates.length)
  throw new Error('Empty or duplicate release entries.');
if (
  target === 'platform' &&
  (expected.length !== candidates.length ||
    candidates.some((pkg, i) => pkg.name !== expected[i]?.name || pkg.version !== candidates[0]?.version))
)
  throw new Error('Unexpected platform release order or versions.');

async function inspect({ name, version, directory }: PackageInfo) {
  if (!expected.some(pkg => pkg.name === name && pkg.directory === directory))
    throw new Error('Unexpected release package');
  validateVersion(version);
  const path = join(dir, `${name.slice(1).replace('/', '-')}-${version}.tgz`);
  const manifest = JSON.parse(execFileSync('tar', ['-xOf', path, 'package/package.json'], { encoding: 'utf8' }));
  if (
    manifest.name !== name ||
    manifest.version !== version ||
    manifest.repository?.url !== `https://github.com/${REPOSITORY}.git` ||
    manifest.repository?.directory !== directory ||
    manifest.private
  )
    throw new Error(`Mismatched tarball for ${name}`);
  const integrity = `sha512-${createHash('sha512').update(readFileSync(path)).digest('base64')}`;
  const res = await fetch(REGISTRY + name.replace('/', '%2f'), { signal: AbortSignal.timeout(20000) });
  if (!res.ok)
    throw new Error(
      `Cannot verify existing package ${name} (HTTP ${res.status}). Check registry availability or complete the initial publish.`,
    );
  const metadata = (await res.json()) as {
    'dist-tags': { latest: string };
    versions: Record<string, { dist: { integrity: string } }>;
  };
  const existing = metadata.versions[version];
  if (existing && !existing.dist.integrity) throw new Error(`No integrity for ${name}@${version}`);
  const decision = publishDecision(version, integrity, metadata['dist-tags'].latest, existing?.dist.integrity);
  return { name, version, path, decision, directory };
}

// Check every package before publishing the first dependency.
const checked: Awaited<ReturnType<typeof inspect>>[] = [];
for (const candidate of candidates) checked.push(await inspect(candidate));
const publishOne = ({ name, version, path, decision }: (typeof checked)[number]) => {
  if (decision === 'skip') {
    console.log(`Already published with matching integrity: ${name}@${version}`);
    return;
  }
  console.log(`${apply ? 'Publishing' : 'Previewing'} ${name}@${version}`);
  const result = spawnSync(
    'npm',
    [
      'publish',
      path,
      '--registry',
      REGISTRY,
      '--access',
      'public',
      '--ignore-scripts',
      ...(apply ? ['--provenance'] : ['--dry-run']),
    ],
    { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'inherit', 'pipe'], maxBuffer: 8 * 1024 * 1024 },
  );
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw Object.assign(new Error(`npm publish failed for ${name}@${version} (${result.status})`), {
      stderr: result.stderr,
    });
};

const completed: string[] = [];
try {
  publishBatch(checked, apply && target === 'plugins', pkg => {
    publishOne(pkg);
    completed.push(pkg.directory);
  });
} finally {
  if (apply && target === 'plugins' && process.env.GITHUB_OUTPUT && completed.length) {
    appendFileSync(process.env.GITHUB_OUTPUT, `published=${completed.join(' ')}\n`);
  }
}
