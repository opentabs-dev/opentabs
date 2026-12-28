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
