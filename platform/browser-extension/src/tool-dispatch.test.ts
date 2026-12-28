import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { MAX_INPUT_SIZE, PLUGINS_META_KEY, SCRIPT_TIMEOUT_MS } from './constants.js';
import type { PluginMeta } from './extension-messages.js';
import { sendToServer } from './messaging.js';
import { invalidatePluginCache } from './plugin-storage.js';
import { getPluginLink, handleToolDispatch, notifyDispatchProgress } from './tool-dispatch.js';

vi.mock('./messaging.js', () => ({ sendToServer: vi.fn() }));

const plugin: PluginMeta = {
  name: 'test-plugin',
  version: '1.0.0',
  displayName: 'Test Plugin',
  urlPatterns: ['*://example.com/*'],
  permission: 'auto',
  tools: [],
};
const request = { plugin: plugin.name, tool: 'sample', input: {} };
const query = vi.fn(async () => []);
const get = vi.fn(async (id: number) => ({ id, url: 'https://example.com/', status: 'complete' }));
type Injection = { world: string; func: (...args: unknown[]) => Promise<unknown>; args?: unknown[] };
const executeScript = vi.fn(async ({ world, func, args }: Injection) => {
  if (world === 'MAIN' && args?.length === 4) return [{ result: await func(...args) }];
  return [];
});

beforeEach(() => {
  vi.clearAllMocks();
  invalidatePluginCache();
  vi.stubGlobal('chrome', {
    tabs: { query, get },
    storage: { local: { get: async () => ({ [PLUGINS_META_KEY]: { [plugin.name]: plugin } }) } },
    scripting: { executeScript },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('getPluginLink', () => {
  test('uses the local source path when present', () => {
    expect(getPluginLink({ ...plugin, sourcePath: '/plugins/local' })).toBe('/plugins/local');
  });
  test('expands a short plugin name to its npm package', () => {
    expect(getPluginLink(plugin)).toBe('https://npmjs.com/package/@opentabs-dev/opentabs-plugin-test-plugin');
  });
});

describe('handleToolDispatch', () => {
  test.each([
    ['plugin', { tool: request.tool }],
    ['plugin', { ...request, plugin: '' }],
    ['tool', { plugin: request.plugin }],
    ['input', { ...request, input: [] }],
    ['input', { ...request, input: 'text' }],
    ['input', { ...request, input: 42 }],
  ] as const)('rejects invalid %s (case %#)', async (key, params) => {
    await handleToolDispatch(params, 42);
    expect(sendToServer).toHaveBeenCalledExactlyOnceWith({
      jsonrpc: '2.0',
      id: 42,
      error: { code: -32602, message: expect.stringContaining(key) },
    });
  });

  test('rejects oversized input before dispatch', async () => {
    await handleToolDispatch({ ...request, input: { value: 'x'.repeat(MAX_INPUT_SIZE) } }, 1);
    expect(sendToServer).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.objectContaining({ code: -32602 }) }),
    );
    expect(executeScript).not.toHaveBeenCalled();
  });

  test('reports plugins missing from storage', async () => {
    await handleToolDispatch({ ...request, plugin: 'missing' }, 'test');
    expect(sendToServer).toHaveBeenCalledWith({
      jsonrpc: '2.0',
      id: 'test',
      error: { code: -32603, message: expect.stringContaining('missing') },
    });
  });

  test.each(['31', NaN, Infinity, 0, -1, 1.5, null])('rejects invalid tabId %s without auto-selecting', async tabId => {
    await handleToolDispatch({ ...request, tabId }, 1);
    expect(query).not.toHaveBeenCalled();
    expect(sendToServer).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.objectContaining({ code: -32602 }) }),
    );
  });

  test('never falls back when a targeted tab is gone', async () => {
    get.mockRejectedValueOnce(new Error('No tab with id 999'));
    await handleToolDispatch({ ...request, tabId: 999 }, 1);
    expect(get).toHaveBeenCalledWith(999);
    expect(query).not.toHaveBeenCalled();
    expect(sendToServer).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.objectContaining({ code: -32001 }) }),
    );
  });

  test('finds matching tabs when no target is supplied', async () => {
    await handleToolDispatch(request, 2);
    expect(query).toHaveBeenCalled();
    expect(sendToServer).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.objectContaining({ code: -32001 }) }),
    );
  });

  test('runs the adapter refinement before calling the handler', async () => {
    const handle = vi.fn();
    const input = z
      .object({ from: z.string(), to: z.string() })
      .refine(x => x.from !== x.to, 'Choose different targets');
    const adapter = Object.freeze({ isReady: () => true, tools: [{ name: request.tool, input, handle }] });
    vi.stubGlobal('__openTabs', { adapters: { [plugin.name]: adapter } });
    await handleToolDispatch({ ...request, tabId: 1, input: { from: 'a', to: 'a' } }, 'validation');
    expect(handle).not.toHaveBeenCalled();
    expect(sendToServer).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: -32602, message: 'Choose different targets' }),
      }),
    );
  });

  test('progress extends only the matching dispatch timeout and clears timers on completion', async () => {
    vi.useFakeTimers();
    const handle = () => new Promise(resolve => setTimeout(() => resolve('ok'), SCRIPT_TIMEOUT_MS + 500));
    const adapter = Object.freeze({ isReady: () => true, tools: [{ name: request.tool, handle }] });
    vi.stubGlobal('__openTabs', { adapters: { [plugin.name]: adapter } });
    const calls = ['first', 'second'].map(id =>
      handleToolDispatch({ ...request, tabId: 1, __opentabs_dispatchId: id }, `request-${id}`),
    );
    await vi.advanceTimersByTimeAsync(1000);
    notifyDispatchProgress('first');
    await vi.advanceTimersByTimeAsync(SCRIPT_TIMEOUT_MS);
    await Promise.all(calls);
    expect(sendToServer).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'request-second',
        error: expect.objectContaining({ message: expect.stringContaining('timed out') }),
      }),
    );
    expect(sendToServer).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'request-first', result: { output: 'ok' } }),
    );
    notifyDispatchProgress('first');
    expect(vi.getTimerCount()).toBe(0);
  });
});
