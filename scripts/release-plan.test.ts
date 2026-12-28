import { describe, expect, test, vi } from 'vitest';
import { packagesFor, REPOSITORY, trustStatus } from './release-packages.ts';
import {
  changedPlugins,
  nextPatch,
  pendingPlugins,
  platformVersion,
  publishBatch,
  publishDecision,
  withRegistryPropagation,
} from './release-plan.ts';

describe('npm release plans', () => {
  test('platform versions follow the dependency order and a tag prevents a second automatic release', () => {
    const packages = packagesFor('platform');
    expect(packages[0]?.name).toBe('@opentabs-dev/shared');
    expect(packages.at(-1)?.name).toBe('@opentabs-dev/create-plugin');
    expect(platformVersion(packages, undefined, true)).toBeUndefined();
    const version = platformVersion(packages, undefined, false);
    expect(version).toBe(packages[0]?.version);
    expect(platformVersion(packages, nextPatch(version ?? ''), true)).toBe(nextPatch(version ?? ''));
    expect(() => platformVersion(packages, '0.0.0', true)).toThrow('backwards');
    expect(() =>
      platformVersion(
        packages.map((pkg, i) => (i === 0 ? { ...pkg, version: '1.2.3' } : pkg)),
        undefined,
        false,
      ),
    ).toThrow('match');
  });

  test('a manual patch advances a tagged version exactly once and honors an explicit version', () => {
    const packages = [{ directory: 'platform/shared', name: '@opentabs-dev/shared', version: '0.0.115' }];
    expect(platformVersion(packages, 'patch', true)).toBe('0.0.116');
    expect(platformVersion(packages, 'patch', false)).toBe('0.0.115');
    expect(platformVersion(packages, '0.1.0', true)).toBe('0.1.0');
    expect(() => platformVersion(packages, 'minor', true)).toThrow('X.Y.Z');
  });

  test('publishes changes to code, lockfiles and dark icons once and ignores documentation and removed packages', () => {
    const plugins = packagesFor('plugins');
    const selected = changedPlugins(plugins, [
      'plugins/slack/icon-dark.svg',
      'plugins/slack/package.json',
      'plugins/datadog/package-lock.json',
      'plugins/lucid/src/tools/list.ts',
      'plugins/github/README.md',
      'plugins/nonexistent/src/index.ts',
    ]);
    expect(selected.map(pkg => pkg.directory).sort()).toEqual(['plugins/datadog', 'plugins/lucid', 'plugins/slack']);
  });

  test('keeps failed plugins pending across a partial release without bumping successful packages twice', () => {
    const packages = ['first', 'second', 'third', 'new'].map(name => ({
      name,
      version: '0.0.1',
      directory: `plugins/${name}`,
    }));
    const revisions = new Map([
      ['first', 'partial'],
      ['second', 'previous'],
      ['third', 'partial'],
    ]);
    const changes = vi.fn((rev: string) =>
      rev === 'previous' ? ['plugins/first/package.json', 'plugins/second/src/tool.ts'] : ['plugins/third/README.md'],
    );
    const selected = pendingPlugins(packages, pkg => revisions.get(pkg.name) ?? '', changes);
    expect(selected.map(pkg => pkg.name)).toEqual(['second', 'new']);
    expect(changes).toHaveBeenCalledTimes(2);
    expect(() => pendingPlugins(packages, () => '', changes)).toThrow('full main history');
  });

  test('stable releases compare versions numerically and reject malformed versions', () => {
    expect(nextPatch('0.0.99')).toBe('0.0.100');
    for (const value of ['1.2.3-beta', '01.0.0', 'v0.0.1', '0.0.1\nversion=2.0.0', '0.1.9007199254740991'])
      expect(() => nextPatch(value)).toThrow();
    expect(publishDecision('0.0.100', 'bytes', '0.0.99', undefined)).toBe('publish');
    expect(() => publishDecision('0.0.9', 'bytes', '0.0.10', undefined)).toThrow('roll back');
  });

  test('a release retry only skips packages with matching registry integrity', () => {
    expect(publishDecision('0.0.9', 'same', '0.0.9', 'same')).toBe('skip');
    expect(() => publishDecision('0.0.9', 'new', '0.0.9', 'other')).toThrow('different contents');
  });
});

describe('npm trusted publishers', () => {
  const correct = {
    type: 'github',
    repository: REPOSITORY,
    file: 'publish-plugins.yml',
    permissions: ['createPackage'],
  };
  test('distinguishes an empty registry response from conflicts and malformed responses', () => {
    expect(trustStatus('', 'plugins')).toBe('missing');
    expect(trustStatus('[]', 'plugins')).toBe('missing');
    expect(() => trustStatus('unauthorized', 'plugins')).toThrow();
    for (const patch of [
      { type: 'gitlab' },
      { repository: 'other/repo' },
      { environment: 'prod' },
      { permissions: ['createStagedPackage'] },
      { file: 'publish-platform.yml' },
    ]) {
      expect(trustStatus(JSON.stringify({ ...correct, ...patch }), 'plugins')).toBe('conflict');
    }
  });

  test('a matching publisher is recognized in JSON arrays and in multiple npm CLI records', () => {
    const records = [{ ...correct, file: 'other.yml' }, correct];
    expect(trustStatus(JSON.stringify(records), 'plugins')).toBe('configured');
    expect(trustStatus(records.map(item => JSON.stringify(item, null, 2)).join('\n\n'), 'plugins')).toBe('configured');
  });
});

describe('registry propagation', () => {
  const notPublished = Object.assign(new Error('npm install failed'), {
    stderr:
      'npm error code ETARGET\nnpm error notarget No matching version found for @opentabs-dev/plugin-tools@^0.0.116.',
  });
  test('asks for fresh metadata when an install cannot see a new release yet', async () => {
    const run = vi.fn<(_: boolean) => Promise<void>>().mockRejectedValueOnce(notPublished).mockResolvedValue(undefined);
    const wait = vi.fn(async () => {});
    await withRegistryPropagation('0.0.116', run, wait);
    expect(run.mock.calls).toEqual([[false], [true]]);
    expect(wait).toHaveBeenCalledOnce();
  });
  test('stops after bounded retries and propagates unrelated failures immediately', async () => {
    const run = vi.fn().mockRejectedValue(notPublished);
    const wait = vi.fn(async () => {});
    await expect(withRegistryPropagation('0.0.116', run, wait)).rejects.toBe(notPublished);
    expect(run).toHaveBeenCalledTimes(30);
    wait.mockClear();
    await expect(withRegistryPropagation('0.0.117', run, wait)).rejects.toBe(notPublished);
    const authError = Object.assign(new Error('Unauthorized'), { stderr: 'E401 @opentabs-dev/plugin-tools@^0.0.116' });
    await expect(withRegistryPropagation('0.0.116', vi.fn().mockRejectedValue(authError), wait)).rejects.toBe(
      authError,
    );
    expect(wait).not.toHaveBeenCalled();
  });
});

describe('publishing independent plugin tarballs', () => {
  const packages = [{ name: 'first' }, { name: 'second' }];
  const unauthorized = Object.assign(new Error('publish failed'), {
    stderr: 'npm error code ENEEDAUTH\nnpm error need auth',
  });
  test('reports missing trust after attempting every independent plugin', () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const publish = vi.fn().mockImplementationOnce(() => {
        throw unauthorized;
      });
      expect(() => publishBatch(packages, true, publish)).toThrow('Check npm OIDC for first');
      expect(publish).toHaveBeenLastCalledWith(packages[1]);
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('first'));
    } finally {
      errorLog.mockRestore();
    }
  });
  test('platform, preview and non-auth failures halt before the next tarball', () => {
    for (const [independent, err] of [
      [false, unauthorized],
      [true, new Error('unavailable')],
    ] as const) {
      const publish = vi.fn().mockImplementation(() => {
        throw err;
      });
      expect(() => publishBatch(packages, independent, publish)).toThrow(err);
      expect(publish).toHaveBeenCalledOnce();
    }
  });
});
