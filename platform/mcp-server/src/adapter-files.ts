/**
 * Adapter and exec file I/O for the extension's adapters/ directory.
 * Handles writing plugin adapter IIFEs, dynamic exec scripts, and cleanup.
 */

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, stat, unlink } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Script } from 'node:vm';
import { atomicWrite } from '@opentabs-dev/shared';
import { getAdaptersDir } from './config.js';
import { log } from './logger.js';
import type { RegisteredPlugin, ServerState } from './state.js';

/**
 * Ensure the adapters directory exists, creating it if necessary.
 * Caches the result on ServerState so mkdir is called at most once per
 * server lifetime. The flag survives hot reloads (via globalThis state).
 */
const ensureAdaptersDir = async (state: ServerState): Promise<void> => {
  if (state.adaptersDirReady) return;
  await mkdir(getAdaptersDir(), { recursive: true, mode: 0o700 });
  state.adaptersDirReady = true;
};

/** Prefix for dynamically generated exec script files */
const EXEC_FILE_PREFIX = '__exec-';

interface InstalledAdapter {
  adapterFile: string;
  preScriptFile?: string;
}

interface VerifiedAdapter {
  directory: string;
  files: InstalledAdapter;
  stamps: Map<string, string>;
}

// Weak keys bound the cache to the lifetime of the immutable plugin objects.
const verifiedAdapters = new WeakMap<RegisteredPlugin, VerifiedAdapter>();

const fileStamp = async (path: string): Promise<string | undefined> => {
  const info = await stat(path, { bigint: true }).catch(() => undefined);
  return info && [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join('/');
};

const ensureArtifact = async (path: string, content: string): Promise<void> => {
  // A new worker may inherit a complete, already installed set of adapters.
  if ((await readFile(path, 'utf8').catch(() => undefined)) !== content) {
    await atomicWrite(path, content);
  }
};

const ensurePluginArtifacts = async (
  plugin: RegisteredPlugin,
  inventory: readonly string[],
): Promise<InstalledAdapter> => {
  const directory = getAdaptersDir();
  const cached = verifiedAdapters.get(plugin);
  if (cached?.directory === directory) {
    const matches = await Promise.all(
      Array.from(cached.stamps, async ([path, stamp]) => (await fileStamp(path)) === stamp),
    );
    if (matches.every(Boolean)) return cached.files;
  }
  const adapterFile = await writeAdapterFile(plugin.name, plugin.iife, plugin.iifeSourceMap, inventory);
  const preScriptFile = plugin.preScript
    ? await writePreScriptFile(plugin.name, plugin.preScript, inventory)
    : undefined;
  const files = { adapterFile, preScriptFile };
  const paths = [adapterFile];
  if (plugin.iifeSourceMap) paths.push(`${adapterFile}.map`);
  if (preScriptFile) paths.push(preScriptFile);
  const stamps = new Map<string, string>();
  await Promise.all(
    paths.map(async relative => {
      const path = join(directory, basename(relative));
      const stamp = await fileStamp(path);
      if (stamp) stamps.set(path, stamp);
    }),
  );
  if (stamps.size === paths.length) verifiedAdapters.set(plugin, { directory, files, stamps });
  return files;
};

const listArtifacts = (): Promise<string[]> => readdir(getAdaptersDir()).catch(() => []);

/** Escape special regex characters in a string for use in a RegExp */
const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Timeout for batch adapter file writes in sendSyncFull (10 seconds) */
const ADAPTER_WRITE_TIMEOUT_MS = 10_000;

/** Create a cancellable timeout promise for use with Promise.race */
const timeoutRace = <T>(value: T, ms: number): { promise: Promise<T>; cancel: () => void } => {
  let timerId: ReturnType<typeof setTimeout>;
  const promise = new Promise<T>(resolve => {
    timerId = setTimeout(() => resolve(value), ms);
  });
  // timerId is assigned synchronously by the Promise executor
  const cancel = () => clearTimeout(timerId);
  return { promise, cancel };
};

/**
 * Write a plugin's adapter IIFE to the extension's adapters/ directory.
 * Uses content-hashed filenames ({pluginName}-{hash8}.js) so each version
 * gets a unique path, preventing Chrome's aggressive caching of
 * executeScript({ files }) content.
 *
 * If a source map is provided, writes it alongside the adapter as
 * {pluginName}-{hash8}.js.map and rewrites the sourceMappingURL in the IIFE.
 *
 * Returns the relative path (e.g., "adapters/my-plugin-a1b2c3d4.js") for
 * the extension to fetch and inject.
 */
const writeAdapterFile = async (
  pluginName: string,
  iife: string,
  sourceMap?: string,
  inventory?: readonly string[],
): Promise<string> => {
  const adaptersDir = getAdaptersDir();
  const contentHash = createHash('sha256').update(iife).digest('hex').slice(0, 8);
  const baseName = `${pluginName}-${contentHash}`;

  // Write the new adapter file before deleting old versions so there is always
  // at least one valid adapter file on disk for this plugin.
  let content = iife;
  if (sourceMap) {
    // Rewrite sourceMappingURL to use the per-plugin hashed filename
    content = iife.replace(/\/\/# sourceMappingURL=adapter\.iife\.js\.map/, `//# sourceMappingURL=${baseName}.js.map`);

    // Write source map atomically
    const mapFinalPath = join(adaptersDir, `${baseName}.js.map`);
    await ensureArtifact(mapFinalPath, sourceMap);
  }

  await ensureArtifact(join(adaptersDir, `${baseName}.js`), content);

  // Clean up old hashed versions of the same plugin now that the new file is on disk.
  // Using a regex prevents prefix collisions (e.g., plugin 'foo' must not delete
  // files for plugin 'foo-bar').
  const entries = inventory ?? (await listArtifacts());
  const pluginFileRegex = new RegExp(`^${escapeRegex(pluginName)}-[0-9a-f]{8}\\.js(\\.map)?$`);
  const oldFiles = entries.filter(
    f => pluginFileRegex.test(f) && f !== `${baseName}.js` && (!sourceMap || f !== `${baseName}.js.map`),
  );
  await Promise.allSettled(oldFiles.map(f => unlink(join(adaptersDir, f))));

  return `adapters/${baseName}.js`;
};

/**
 * Write a plugin's pre-script IIFE to the extension's adapters/ directory.
 * Uses a distinct filename pattern ({pluginName}-prescript-{hash8}.js) so
 * chrome.scripting.registerContentScripts receives a fresh path on each
 * version change (Chrome caches scripts by URL). Cleans up old pre-script
 * versions for the same plugin.
 *
 * Returns the relative path (e.g., "adapters/outlook-prescript-a1b2c3d4.js")
 * for the extension to pass into registerContentScripts.
 */
const writePreScriptFile = async (
  pluginName: string,
  preScript: string,
  inventory?: readonly string[],
): Promise<string> => {
  const adaptersDir = getAdaptersDir();
  const contentHash = createHash('sha256').update(preScript).digest('hex').slice(0, 8);
  const baseName = `${pluginName}-prescript-${contentHash}`;

  await ensureArtifact(join(adaptersDir, `${baseName}.js`), preScript);

  const entries = inventory ?? (await listArtifacts());
  const preScriptRegex = new RegExp(`^${escapeRegex(pluginName)}-prescript-[0-9a-f]{8}\\.js$`);
  const oldFiles = entries.filter(f => preScriptRegex.test(f) && f !== `${baseName}.js`);
  await Promise.allSettled(oldFiles.map(f => unlink(join(adaptersDir, f))));

  return `adapters/${baseName}.js`;
};

/**
 * Remove stale adapter .js files from the adapters directory that do not
 * correspond to any plugin in the current set. Called from writeAllAdapterFiles
 * (and transitively from sendSyncFull and reloadCore) before writing new adapter files.
 */
const cleanupStaleAdapterFiles = async (currentPluginNames: Set<string>): Promise<string[]> => {
  const adaptersDir = getAdaptersDir();
  const entries = await listArtifacts();

  // Strip the content hash suffix (-[0-9a-f]{8}) from hashed filenames
  // to recover the plugin name for staleness checks. Also strips the
  // -prescript infix so pre-script files for known plugins are not deleted.
  const stripHash = (name: string): string => {
    const withoutHash = name.replace(/-[0-9a-f]{8}$/, '');
    return withoutHash.replace(/-prescript$/, '');
  };

  const staleFiles = entries.filter(f => {
    if (f.endsWith('.js.tmp') || f.endsWith('.js.map.tmp')) return false;
    if (f.startsWith(EXEC_FILE_PREFIX)) return false; // Managed by cleanupStaleExecFiles

    // Match adapter .js files (hashed: plugin-name-a1b2c3d4.js)
    if (f.endsWith('.js')) {
      const baseName = f.slice(0, -3); // strip '.js'
      const pluginName = stripHash(baseName);
      return !currentPluginNames.has(pluginName);
    }

    // Match adapter .js.map source map files
    if (f.endsWith('.js.map')) {
      const baseName = f.slice(0, -7); // strip '.js.map'
      const pluginName = stripHash(baseName);
      return !currentPluginNames.has(pluginName);
    }

    return false;
  });

  if (staleFiles.length === 0) return entries;

  const results = await Promise.allSettled(staleFiles.map(f => unlink(join(adaptersDir, f))));
  let deleted = 0;
  for (const [i, result] of results.entries()) {
    if (result.status === 'rejected') {
      const fileName = staleFiles[i] ?? 'unknown';
      log.warn(`Failed to delete stale adapter file ${fileName}:`, result.reason);
    } else {
      deleted++;
    }
  }
  log.info(`Cleaned up ${deleted} stale adapter file(s)`);
  return entries;
};

// ---------------------------------------------------------------------------
// Dynamic exec file helpers — write/delete/cleanup for browser_execute_script
// ---------------------------------------------------------------------------

/**
 * Returns true if `code` is syntactically valid as a JavaScript expression —
 * i.e., it can be placed in `(async () => (CODE))()` without a SyntaxError.
 * Detection runs in Node.js via vm.Script so no browser eval is needed.
 */
const isExpression = (code: string): boolean => {
  try {
    // eslint-disable-next-line no-new
    new Script(`(async () => (${code}))()`);
    return true;
  } catch (e) {
    if (e instanceof SyntaxError) return false;
    throw e;
  }
};

/**
 * Write a dynamic exec script to the adapters/ directory.
 * Wraps the user's code in an IIFE that evaluates it expression-first
 * (Chrome DevTools console / Node REPL semantics) and captures the result
 * into namespaced keys on globalThis.__openTabs for the extension to read back.
 * Each execution uses keys derived from its UUID (`__execResult_<uuid>` and
 * `__execAsync_<uuid>`) so concurrent executions on the same tab do not collide.
 *
 * Two-path evaluation (detection is server-side via vm.Script, not browser eval):
 * 1. Expression path — user code is syntactically valid as an expression (no
 *    `return`, no multi-statement body). Inlined as `(async () => (CODE))()`.
 *    Returns bare values, IIFEs, `await EXPR`, object literals directly.
 * 2. Statement path — code contains statements (`return`, multi-statement
 *    bodies, `throw`, etc.). Inlined as `(async function() { CODE })()`.
 *    Top-level `return` and `await` both work.
 *
 * Neither path uses eval or new Function in the generated browser code, so
 * both paths work on pages with a strict Content-Security-Policy that blocks
 * `unsafe-eval`. The file itself is injected via chrome.scripting.executeScript
 * ({ files, world: 'MAIN' }), which bypasses page CSP for the file injection.
 *
 * The __startedKey sentinel is set synchronously before the try block so the
 * extension-side poller can distinguish "IIFE hasn't executed yet" from
 * "async result pending".
 *
 * Returns the filename (relative to adapters/) for the extension to inject.
 */
const writeExecFile = async (state: ServerState, execId: string, code: string): Promise<string> => {
  await ensureAdaptersDir(state);
  const filename = `${EXEC_FILE_PREFIX}${execId}.js`;
  const finalPath = join(getAdaptersDir(), filename);

  const resultKey = `__execResult_${execId}`;
  const asyncKey = `__execAsync_${execId}`;
  const startedKey = `__execStarted_${execId}`;

  // Choose the wrapper shape based on server-side syntax detection.
  // Expression path: (async () => (CODE))()  — returns the expression value.
  // Statement path:  (async function() { CODE })()  — supports return/await.
  const useExpression = isExpression(code);

  const wrapped = [
    '(function() {',
    '  var __ot = globalThis.__openTabs = globalThis.__openTabs || {};',
    `  var __resultKey = ${JSON.stringify(resultKey)};`,
    `  var __asyncKey = ${JSON.stringify(asyncKey)};`,
    `  var __startedKey = ${JSON.stringify(startedKey)};`,
    '  __ot[__startedKey] = true;',
    '  try {',
    useExpression ? '    (async () => (' : '    (async function() {',
    code,
    useExpression ? '    ))().then(' : '    })().then(',
    '      function(v) { __ot[__resultKey] = { value: v }; },',
    '      function(e) { __ot[__resultKey] = { error: e instanceof Error ? e.message : String(e) }; }',
    '    );',
    '  } catch (e) {',
    '    __ot[__resultKey] = { error: e instanceof Error ? e.message : String(e) };',
    '  }',
    '})();',
  ].join('\n');

  await atomicWrite(finalPath, wrapped);
  return filename;
};

/** Delete a dynamic exec script file. Fire-and-forget — logs on failure. */
const deleteExecFile = async (filename: string): Promise<void> => {
  try {
    await unlink(join(getAdaptersDir(), filename));
  } catch {
    log.warn(`Failed to delete exec file: ${filename}`);
  }
};

/**
 * Remove stale __exec-*.js files from the adapters directory.
 * Called on server startup to clean up leftovers from crashed sessions.
 */
const cleanupStaleExecFiles = async (): Promise<void> => {
  const adaptersDir = getAdaptersDir();
  let entries: string[];
  try {
    entries = await readdir(adaptersDir);
  } catch {
    return;
  }

  const staleExecFiles = entries.filter(
    f => f.startsWith(EXEC_FILE_PREFIX) && (f.endsWith('.js') || f.endsWith('.js.tmp')),
  );
  if (staleExecFiles.length === 0) return;

  const results = await Promise.allSettled(staleExecFiles.map(f => unlink(join(adaptersDir, f))));
  const deleted = results.filter(r => r.status === 'fulfilled').length;
  log.info(`Cleaned up ${deleted} stale exec file(s)`);
};

export {
  ADAPTER_WRITE_TIMEOUT_MS,
  cleanupStaleAdapterFiles,
  cleanupStaleExecFiles,
  deleteExecFile,
  EXEC_FILE_PREFIX,
  ensureAdaptersDir,
  ensurePluginArtifacts,
  timeoutRace,
  writeAdapterFile,
  writeExecFile,
  writePreScriptFile,
};
