import { type FSWatcher, readdirSync, statSync, watch } from 'node:fs';
import { join, relative } from 'node:path';

interface WatchOptions {
  recursive?: boolean;
  signal?: AbortSignal;
  directoriesOnly?: boolean;
}

// Snapshot only when the OS cannot deliver native events. Ignore symlinks and
// keep the previous baseline across temporary filesystem errors during a build.
const snapshot = (root: string, options: WatchOptions): Map<string, string> | undefined => {
  const files = new Map<string, string>();
  try {
    for (const entry of readdirSync(root, { recursive: options.recursive ?? false, withFileTypes: true })) {
      if (options.directoriesOnly) {
        if (entry.isDirectory()) files.set(entry.name, '');
        continue;
      }
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      const st = statSync(path, { throwIfNoEntry: false });
      if (st) files.set(relative(root, path), `${st.ino}:${st.size}:${st.mtimeMs}`);
    }
    return files;
  } catch {
    return undefined;
  }
};

/** Watch build inputs even when the OS runs out of file watchers. */
export function watchDirectory(
  root: string,
  options: WatchOptions,
  changed: (name: string) => void,
): { close: () => void } {
  let watcher: FSWatcher | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;
  const close = () => {
    closed = true;
    options.signal?.removeEventListener('abort', close);
    watcher?.close();
    clearInterval(timer);
  };
  const fallback = (err: unknown) => {
    if (closed || timer) return;
    watcher?.close();
    watcher = undefined;
    console.warn(`[watch] Polling ${root} once per second: ${err instanceof Error ? err.message : String(err)}`);
    let previous = snapshot(root, options) ?? new Map<string, string>();
    timer = setInterval(() => {
      const next = snapshot(root, options);
      if (!next) return;
      for (const [name, stamp] of next) if (previous.get(name) !== stamp) changed(name);
      for (const name of previous.keys()) if (!next.has(name)) changed(name);
      previous = next;
    }, 1000);
  };
  if (options.signal?.aborted) return { close };
  options.signal?.addEventListener('abort', close, { once: true });
  try {
    watcher = watch(root, { recursive: options.recursive ?? false }, (_, name) => {
      if (name && !closed) changed(name);
    });
    watcher.on('error', fallback);
  } catch (err) {
    fallback(err);
  }
  return { close };
}
