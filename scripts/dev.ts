/** Start the TypeScript watcher, MCP proxy and (in full mode) extension builders. */
import { type ChildProcess, spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { DEV_RELOAD_PORT } from './dev-reload-constants';
import { type DevReloadServer, startDevReloadServer } from './dev-reload-server';

const root = resolve(import.meta.dirname, '..');
const extensionDir = join(root, 'platform', 'browser-extension');
const mcpOnly = process.argv.includes('--mcp-only');
const children = new Set<ChildProcess>();
const shutdown = new AbortController();
let relay: DevReloadServer | null = null;
const dev = '\x1b[35;1m[dev]\x1b[0m';
const ext = '\x1b[33;1m[ext]\x1b[0m';
const mcp = '\x1b[32;1m[mcp]\x1b[0m';
const tsc = '\x1b[36;1m[tsc]\x1b[0m';

const stop = (code: number): never => {
  shutdown.abort();
  relay?.close();
  for (const child of children) child.kill();
  process.exit(code);
};

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

const run = (args: string[], prefix: string, onLine?: (line: string, child: ChildProcess) => void): Promise<number> => {
  const child = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  for (const stream of [child.stdout, child.stderr]) {
    const output = stream === child.stdout ? process.stdout : process.stderr;
    createInterface({ input: stream }).on('line', (raw: string) => {
      const line = stripVTControlCharacters(raw).trim();
      if (!line) return;
      output.write(`${prefix} ${line}\n`);
      onLine?.(line, child);
    });
  }
  return new Promise(resolveExit => {
    child.on('error', err => console.error(prefix, err.message));
    child.once('close', code => {
      children.delete(child);
      resolveExit(code ?? 1);
    });
  });
};

const runBuilder = (script: string): Promise<number> => run(['--import', 'tsx', script], ext);

type Target = 'extension' | 'side-panel' | 'icons' | 'static';

const buildExtension = async (targets: Set<Target>): Promise<boolean> => {
  const jobs: Promise<number>[] = [];
  if (targets.has('extension')) jobs.push(runBuilder('platform/browser-extension/build-extension.ts'));
  if (targets.has('side-panel')) jobs.push(runBuilder('platform/browser-extension/build-side-panel.ts'));
  if (targets.has('icons')) jobs.push(runBuilder('scripts/generate-icons.ts'));
  if ((await Promise.all(jobs)).some(code => code !== 0)) return false;
  if (await runBuilder('scripts/compute-extension-hash.ts')) return false;
  return (await runBuilder('scripts/install-extension.ts')) === 0;
};

let port = process.env.PORT ?? process.env.OPENTABS_PORT ?? '9515';
process.env.PORT = port;
process.env.OPENTABS_DEV = '1';

const notifyExtension = async (targets: Set<Target>): Promise<void> => {
  const uiOnly = targets.size === 1 && targets.has('side-panel');
  if (relay) {
    relay.broadcast(uiOnly ? 'side-panel' : 'extension');
    console.log(ext, uiOnly ? 'Side panel refreshed (UI-only)' : 'Extension reloaded (full)');
    return;
  }
  try {
    const { getExtensionDir } = await import('@opentabs-dev/shared');
    const auth: { secret: string } = JSON.parse(await readFile(join(getExtensionDir(), 'auth.json'), 'utf8'));
    const response = await fetch(`http://127.0.0.1:${port}/extension/reload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.secret}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) console.warn(ext, 'Extension reload returned', response.status);
  } catch {
    console.warn(ext, 'MCP server unavailable, skipping extension reload.');
  }
};

// Coalesce changes into one build. Edits made while bundling go into the next batch.
let pending = new Set<Target>();
let building = true;
let timer: ReturnType<typeof setTimeout> | undefined;

const schedule = (...targets: Target[]): void => {
  for (const target of targets) pending.add(target);
  if (building || pending.size === 0) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    building = true;
    const batch = pending;
    pending = new Set();
    void buildExtension(batch)
      .then(async ok => {
        if (ok) await notifyExtension(batch);
        else console.error(ext, 'Build failed. Keeping the installed extension.');
      })
      .finally(() => {
        building = false;
        schedule();
      });
  }, 100);
};

const watchExtension = async (): Promise<void> => {
  const { watchDirectory } = await import('@opentabs-dev/shared');
  const { signal } = shutdown;
  // Only source changes trigger a rebuild. The bundlers own the JS and CSS in dist.
  watchDirectory(join(extensionDir, 'src'), { recursive: true, signal }, filename => {
    const name = filename.replaceAll('\\', '/');
    if (!name || /\.(test|stories)\.tsx?$/.test(name)) return;
    if (name.startsWith('side-panel/') || name === 'dev/reload-client.js') schedule('side-panel');
    else if (
      name === 'background.ts' ||
      name.startsWith('offscreen/') ||
      name.startsWith('browser-commands/') ||
      name === 'dev/reload-background.js'
    )
      schedule('extension');
    else schedule('extension', 'side-panel');
  });
  watchDirectory(join(root, 'platform/shared/dist'), { recursive: true, signal }, name => {
    if (name.endsWith('.js')) schedule('extension', 'side-panel');
  });
  watchDirectory(join(root, 'assets'), { signal }, name => {
    if (name === 'icon.svg') schedule('icons');
  });
  watchDirectory(extensionDir, { signal }, name => {
    if (name === 'manifest.json') schedule('static');
  });
  for (const dir of ['side-panel', 'offscreen']) {
    watchDirectory(join(extensionDir, dir), { recursive: true, signal }, () => schedule('static'));
  }
};

// TypeScript's native compiler can report a failed FSEvents stream after
// announcing that it is watching. In that case use incremental one-shot builds.
const pollTypeScript = async (args: string[], ready: () => void): Promise<void> => {
  const { globSync } = await import('glob');
  const projects = mcpOnly ? 'platform/{shared,mcp-server}' : 'platform/*';
  const patterns = [
    `${projects}/{src,scripts,.storybook}/**/*.{ts,tsx,json}`,
    `${projects}/*.{ts,json}`,
    '*.{ts,json}',
    ...(mcpOnly ? [] : ['{scripts,e2e}/**/*.{ts,tsx,json}']),
  ];
  let previous: Map<string, number | undefined> | undefined;
  while (!shutdown.signal.aborted) {
    const files = globSync(patterns, { cwd: root, nodir: true, withFileTypes: true, stat: true });
    const current = new Map(files.map(file => [file.fullpath(), file.mtimeMs]));
    if (
      !previous ||
      current.size !== previous.size ||
      files.some(file => previous?.get(file.fullpath()) !== file.mtimeMs)
    ) {
      previous = current;
      const code = await run(args, tsc);
      if (code !== 0) console.error(tsc, 'Build failed. Waiting for changes.');
      ready();
    }
    await delay(1000);
  }
};

const main = async (): Promise<void> => {
  // Refresh the hooks alongside compilation, using the installed executable.
  if (process.env.LEFTHOOK !== '0') void run(['node_modules/lefthook/bin/index.js', 'install'], dev);
  const projects = mcpOnly ? ['platform/mcp-server'] : [];
  const args = ['node_modules/typescript/bin/tsc', '--build', ...projects, '--pretty', 'false', '--locale', 'en'];
  console.log(dev, 'Starting tsc --build --watch...');
  await new Promise<void>(resolveReady => {
    let failedWatch = false;
    void run([...args, '--watch'], tsc, (line, child) => {
      if (line.includes('Watching for file changes')) resolveReady();
      if (line.includes('error starting FSEvents stream')) {
        failedWatch = true;
        child.kill();
      }
    })
      .then(code => {
        if (failedWatch) {
          console.warn(dev, 'File events unavailable. Checking TypeScript sources once per second.');
          return pollTypeScript(args, resolveReady);
        }
        console.error(dev, 'TypeScript watcher exited', code);
        return stop(code || 1);
      })
      .catch((err: unknown) => {
        console.error(dev, 'TypeScript monitoring failed', err);
        stop(1);
      });
  });

  console.log(dev, 'tsc initial compilation complete.');

  if (!mcpOnly) {
    await watchExtension();
    if (!(await buildExtension(new Set(['extension', 'side-panel', 'icons'])))) {
      throw new Error('Initial extension build failed');
    }
    relay = await startDevReloadServer(DEV_RELOAD_PORT);
    if (!relay) console.warn(dev, 'Dev reload port unavailable, using HTTP reload.');
  }

  const { getExtensionDir } = await import('@opentabs-dev/shared');
  console.log(dev, 'Starting MCP server (dev proxy)...');
  let ready = false;
  const code = await run(['platform/mcp-server/dist/dev-proxy.js'], mcp, line => {
    const boundPort = line.match(/Dev proxy listening on http:\/\/[^:]+:(\d+)/)?.[1];
    if (boundPort) port = boundPort;
    if (ready || !line.includes('[proxy] Worker ready on port')) return;
    ready = true;
    console.log(dev, `MCP Server: http://127.0.0.1:${port}/mcp`);
    if (!mcpOnly) console.log(dev, 'Extension:', getExtensionDir());
    if (relay) console.log(dev, `Dev Reload: ws://localhost:${DEV_RELOAD_PORT}`);
    console.log(dev, 'Ready — watching for changes...');
    building = false;
    schedule();
  });
  stop(code);
};

main().catch((err: unknown) => {
  console.error(dev, err);
  stop(1);
});
