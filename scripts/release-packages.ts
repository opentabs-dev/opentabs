import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '..');
export const REPOSITORY = 'opentabs-dev/opentabs';
export const REGISTRY = 'https://registry.npmjs.org/';
export const platformOrder = [
  'shared',
  'browser-extension',
  'mcp-server',
  'plugin-sdk',
  'plugin-tools',
  'cli',
  'create-plugin',
] as const;
export type Target = 'platform' | 'plugins';

export interface PackageInfo {
  name: string;
  version: string;
  directory: string;
}

export function parseTarget(value: string | undefined): Target {
  if (value === 'platform' || value === 'plugins') return value;
  throw new Error('Choose platform or plugins.');
}

export const validateVersion = (version: string): string => {
  if (
    !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) ||
    !version.split('.').every(part => Number.isSafeInteger(Number(part)))
  )
    throw new Error('Expected a stable X.Y.Z version.');
  return version;
};

export function packagesFor(target: Target): PackageInfo[] {
  const directories =
    target === 'platform'
      ? platformOrder
      : readdirSync(join(ROOT, 'plugins'), { withFileTypes: true })
          .filter(entry => entry.isDirectory() && existsSync(join(ROOT, 'plugins', entry.name, 'package.json')))
          .map(entry => entry.name)
          .sort();
  return directories.flatMap(dir => {
    const directory = `${target}/${dir}`;
    const pkg = JSON.parse(readFileSync(join(ROOT, directory, 'package.json'), 'utf8'));
    if (target === 'plugins' && (!pkg.opentabs || pkg.private)) return [];
    const name = target === 'plugins' ? `@opentabs-dev/opentabs-plugin-${dir}` : `@opentabs-dev/${dir}`;
    if (
      !/^[a-z0-9][a-z0-9-]*$/.test(dir) ||
      pkg.name !== name ||
      pkg.private ||
      pkg.repository?.url !== `https://github.com/${REPOSITORY}.git` ||
      pkg.repository?.directory !== directory
    )
      throw new Error(`Unexpected npm identity for ${directory}`);
    return [{ directory, name, version: validateVersion(pkg.version) }];
  });
}

interface Trust {
  type: string;
  repository?: string;
  file?: string;
  environment?: string;
  permissions?: string[];
}

export function trustStatus(output: string, target: Target): 'missing' | 'configured' | 'conflict' {
  // npm trust list can print one pretty-printed JSON object per publisher.
  const entries: Trust[] = output.trim() ? JSON.parse(`[${output.trim().replace(/}\s*\n\s*{/g, '},{')}]`).flat() : [];
  if (!entries.length) return 'missing';
  return entries.some(
    entry =>
      entry.type === 'github' &&
      entry.repository === REPOSITORY &&
      entry.file === `publish-${target}.yml` &&
      !entry.environment &&
      entry.permissions?.includes('createPackage'),
  )
    ? 'configured'
    : 'conflict';
}
