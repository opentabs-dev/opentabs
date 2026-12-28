import { setTimeout as delay } from 'node:timers/promises';
import { type PackageInfo, validateVersion } from './release-packages.ts';

export function compareVersions(left: string, right: string): number {
  const a = validateVersion(left).split('.').map(Number);
  const b = validateVersion(right).split('.').map(Number);
  return (a[0] ?? 0) - (b[0] ?? 0) || (a[1] ?? 0) - (b[1] ?? 0) || (a[2] ?? 0) - (b[2] ?? 0);
}

export function nextPatch(version: string): string {
  const [major, minor, patch] = validateVersion(version).split('.');
  return validateVersion(`${major}.${minor}.${Number(patch) + 1}`);
}

export function changedPlugins(packages: PackageInfo[], paths: string[]): PackageInfo[] {
  const changed = new Set<string>();
  for (const path of paths) {
    const match =
      /^(plugins\/[a-z0-9-]+)\/(?:src\/.+|package(?:-lock)?\.json|tsconfig[^/]*\.json|icon(?:-[a-z-]+)?\.svg)$/.exec(
        path,
      );
    if (match?.[1]) changed.add(match[1]);
  }
  return packages.filter(pkg => changed.has(pkg.directory));
}

/** A partial publication advances the baseline of the successful plugins only. */
export function pendingPlugins(
  packages: PackageInfo[],
  lastRelease: (pkg: PackageInfo) => string,
  changesSince: (revision: string) => string[],
): PackageInfo[] {
  const groups = new Map<string, PackageInfo[]>();
  for (const pkg of packages) {
    const revision = lastRelease(pkg);
    const group = groups.get(revision) ?? [];
    group.push(pkg);
    groups.set(revision, group);
  }
  if (groups.size === 1 && groups.has(''))
    throw new Error('Cannot locate a plugin release. Fetch the full main history.');
  const selected = new Set<PackageInfo>();
  for (const [revision, group] of groups) {
    const pending = revision ? changedPlugins(group, changesSince(revision)) : group;
    for (const pkg of pending) selected.add(pkg);
  }
  return packages.filter(pkg => selected.has(pkg));
}

export function platformVersion(
  packages: PackageInfo[],
  requested: string | undefined,
  tagged: boolean,
): string | undefined {
  const current = packages[0]?.version;
  if (!current || packages.some(pkg => pkg.version !== current)) throw new Error('Platform versions must match.');
  // Reuse an untagged version already prepared in the checkout.
  if (requested === 'patch') return tagged ? nextPatch(current) : current;
  if (!requested && tagged) return;
  if (requested && compareVersions(requested, current) < 0) throw new Error('Platform version would move backwards.');
  return validateVersion(requested || current);
}

export function publishDecision(
  version: string,
  integrity: string,
  latest: string,
  existing: string | undefined,
): 'skip' | 'publish' {
  if (existing) {
    if (existing !== integrity)
      throw new Error(
        `Version ${version} already exists with different contents. Review the release before proceeding.`,
      );
    return 'skip';
  }
  if (compareVersions(version, latest) <= 0) throw new Error(`Version ${version} would roll back latest (${latest}).`);
  return 'publish';
}

/** Retry only when npm is missing a just-published OpenTabs dependency. */
export async function withRegistryPropagation(
  version: string,
  resolveLock: (retry: boolean) => Promise<void>,
  wait: () => Promise<void> = () => delay(10000),
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await resolveLock(attempt > 0);
      return;
    } catch (error) {
      const stderr = error instanceof Error && 'stderr' in error ? String(error.stderr) : '';
      const missing =
        /\b(?:ETARGET|E404)\b/.test(stderr) &&
        [...stderr.matchAll(/@opentabs-dev\/[a-z-]+@\^?(\d+\.\d+\.\d+)\b/g)].some(match => match[1] === version);
      if (!missing || attempt >= 29) throw error;
      if (attempt === 0) console.warn(`Waiting for npm to resolve OpenTabs ${version} in the dependency index.`);
      await wait();
    }
  }
}

/** Platform packages depend on earlier releases. Standalone plugins can publish independently. */
export function publishBatch<T extends { name: string }>(
  packages: T[],
  independent: boolean,
  publish: (pkg: T) => void,
): void {
  const blocked: string[] = [];
  for (const pkg of packages) {
    try {
      publish(pkg);
    } catch (err) {
      const stderr = err instanceof Error && 'stderr' in err ? String(err.stderr) : '';
      if (!independent || !/^npm (?:error|ERR!) code ENEEDAUTH\b/m.test(stderr)) throw err;
      blocked.push(pkg.name);
      console.error(
        `::error::${pkg.name} needs an active npm trusted publisher. Check for expired associations in the package settings.`,
      );
    }
  }
  if (blocked.length)
    throw new Error(`Publishing incomplete. Check npm OIDC for ${blocked.join(', ')} before retrying.`);
}
