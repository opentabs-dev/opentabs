import { EventEmitter } from 'node:events';
import { type FSWatcher, mkdirSync, mkdtempSync, rmSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { watchDirectory } from './watch-directory.js';

vi.mock('node:fs', async original => ({ ...(await original<typeof import('node:fs')>()), watch: vi.fn() }));

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'opentabs-watch-'));
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

test('a native watcher uses no polling until an asynchronous error and stops on abort', () => {
  const watcher = Object.assign(new EventEmitter(), { close: vi.fn() });
  vi.mocked(watch).mockReturnValueOnce(watcher as unknown as FSWatcher);
  const shutdown = new AbortController();
  const changed = vi.fn();
  mkdirSync(join(root, 'nested'));
  const entry = join('nested', 'worker.js');
  writeFileSync(join(root, entry), 'initial');
  watchDirectory(root, { recursive: true, signal: shutdown.signal }, changed);
  expect(vi.getTimerCount()).toBe(0);
  watcher.emit('error', new Error('EMFILE'));
  expect(watcher.close).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(1000);
  expect(changed).not.toHaveBeenCalled();
  writeFileSync(join(root, entry), 'recompiled');
  vi.advanceTimersByTime(2000);
  expect(changed.mock.calls).toEqual([[entry]]);
  rmSync(join(root, entry));
  vi.advanceTimersByTime(1000);
  expect(changed.mock.calls).toEqual([[entry], [entry]]);
  shutdown.abort();
  expect(vi.getTimerCount()).toBe(0);
});

test('when watcher creation fails, plugin discovery tracks child directories and ignores unrelated files', () => {
  vi.mocked(watch).mockImplementationOnce(() => {
    throw new Error('ENOSPC');
  });
  const changed = vi.fn();
  const watcher = watchDirectory(root, { directoriesOnly: true }, changed);
  writeFileSync(join(root, 'unrelated.txt'), 'x');
  mkdirSync(join(root, 'my-plugin'));
  vi.advanceTimersByTime(1000);
  writeFileSync(join(root, 'my-plugin', 'index.ts'), 'x');
  vi.advanceTimersByTime(1000);
  expect(changed.mock.calls).toEqual([['my-plugin']]);
  rmSync(join(root, 'my-plugin'), { recursive: true });
  vi.advanceTimersByTime(1000);
  expect(changed.mock.calls).toEqual([['my-plugin'], ['my-plugin']]);
  watcher.close();
  expect(vi.getTimerCount()).toBe(0);
});
