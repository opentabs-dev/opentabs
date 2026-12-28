/**
 * Type foundation for browser tools.
 * Browser tools run chrome.* APIs via the extension's background script,
 * bypassing the plugin adapter/tab lifecycle entirely.
 *
 * Hot reload atomicity invariant:
 *   Browser tool handlers are replaced atomically on each hot reload via
 *   `state.browserTools = browserTools` in reload.ts. Consumers (mcp-setup.ts)
 *   read from `state.browserTools` at call time inside the tools/call handler,
 *   so they always see the latest definitions. Never cache the browserTools
 *   array or individual handler references outside of a single request scope.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import type { z } from 'zod';
import type { ServerState } from '../state.js';

/** Keep nested browser operations on the requested profile across async calls. */
export const browserProfile = new AsyncLocalStorage<string>();

/** A browser tool definition with Zod input schema and a handler */
interface BrowserToolDefinition<TInput extends z.ZodObject = z.ZodObject> {
  name: string;
  description: string;
  /** Short human-readable summary for the UI. Falls back to description if omitted. */
  summary?: string;
  /** Lucide icon name (kebab-case) displayed in the side panel. Defaults to 'globe' if omitted. */
  icon?: string;
  /** Logical group name for displaying this tool in the side panel (e.g. 'Tabs', 'Network'). */
  group?: string;
  input: TInput;
  handler: (args: z.infer<TInput>, state: ServerState) => Promise<unknown>;
}

/** Type-safe factory for defining browser tools */
const defineBrowserTool = <TInput extends z.ZodObject>(
  config: BrowserToolDefinition<TInput>,
): BrowserToolDefinition<TInput> => config;

export type { BrowserToolDefinition };
export { defineBrowserTool };
