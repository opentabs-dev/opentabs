/**
 * MCP server factory.
 * Creates a low-level Server instance and registers tools dynamically from
 * discovered plugins and built-in browser tools.
 *
 * Uses the low-level Server API (not McpServer) because plugin manifests provide
 * raw JSON Schema objects for tool input/output — McpServer.registerTool() requires
 * Zod schemas and cannot accept pre-computed JSON Schema. The Server class deprecation
 * message acknowledges this: "Only use Server for advanced use cases."
 *
 * The Server import uses dynamic import() to avoid a static import of the deprecated
 * Server class. The awaited module is typed through a generic constructor signature
 * rather than referencing the deprecated class name directly.
 *
 * Hot reload:
 *   `registerMcpHandlers` is separated from `createMcpServer` so that existing
 *   MCP sessions can have their tools/list and tools/call handler logic refreshed
 *   on hot reload. After each hot reload re-evaluates this module, calling
 *   `registerMcpHandlers(server, state)` on each existing session replaces the
 *   old handler closures with new ones that reference the fresh module imports
 *   (dispatchToExtension, sendInvocationStart, etc.).
 */

import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { OPENTABS_GUIDANCE } from '@opentabs-dev/shared';
import { z } from 'zod';
import { log } from './logger.js';
import type { DispatchCallbacks, RequestHandlerExtra } from './mcp-tool-dispatch.js';
import {
  handleBrowserToolCall,
  handlePluginInspect,
  handlePluginMarkReviewed,
  handlePluginToolCall,
} from './mcp-tool-dispatch.js';
import type { CachedBrowserTool, ServerState, ToolLookupEntry } from './state.js';
import { getToolPermission, prefixedToolName } from './state.js';
import { version } from './version.js';

/**
 * The Server constructor type, extracted without directly referencing the
 * deprecated Server class name in a static import or type-only import.
 * Loaded via dynamic import() at runtime, typed through a generic constructor
 * signature to avoid referencing the deprecated class name.
 */

/** Shape of the dynamically imported server module */
interface ServerModuleShape {
  Server: new (
    serverInfo: { name: string; version: string },
    options: {
      capabilities: {
        tools: { listChanged: boolean };
        logging: Record<string, never>;
      };
      instructions?: string;
    },
  ) => McpServerInstance;
}

/** The instantiated MCP server with the methods we use */
interface McpServerInstance {
  setRequestHandler: (
    schema: unknown,
    handler: (
      request: { params: { name: string; arguments?: Record<string, unknown>; uri?: string } },
      extra: RequestHandlerExtra,
    ) => unknown,
  ) => void;
  connect: (transport: unknown) => Promise<void>;
  sendToolListChanged: () => Promise<void>;
  sendLoggingMessage: (params: { level: string; logger?: string; data?: unknown }) => Promise<void>;
}

/**
 * Dynamically import the MCP SDK Server constructor.
 *
 * Each call performs a fresh dynamic import(). On hot reload, module-level
 * caches reset on every re-evaluation, so caching here would be misleading —
 * it would appear to persist but actually reset to null on each reload. The
 * dynamic import is fast (resolved from the module cache by the runtime) and
 * only runs once per server creation or reload cycle.
 */
const getServerCtor = async (): Promise<ServerModuleShape['Server']> => {
  const mod = (await import('@modelcontextprotocol/sdk/server/index.js')) as ServerModuleShape;
  return mod.Server;
};

/**
 * Rebuild cached browser tool JSON schemas on state.
 * Called after state.browserTools changes (during reload).
 * Plugin tool lookups are handled by the immutable registry.
 */
const rebuildCachedBrowserTools = (state: ServerState): void => {
  state.cachedBrowserTools = state.browserTools.map((bt): CachedBrowserTool => {
    const schema = z.toJSONSchema(bt.input) as Record<string, unknown>;
    delete schema.$schema;
    const properties = schema.properties as Record<string, unknown> | undefined;
    if (properties && Object.hasOwn(properties, 'tabId')) {
      properties.browserConnectionId = {
        type: 'string',
        minLength: 1,
        description: 'Target a specific browser profile using connectionId from browser_list_tabs.',
      };
    }
    return {
      name: bt.name,
      description: bt.description,
      ...(bt.summary ? { summary: bt.summary } : {}),
      ...(bt.icon ? { icon: bt.icon } : {}),
      ...(bt.group ? { group: bt.group } : {}),
      inputSchema: schema,
      tool: bt,
    };
  });
};

/**
 * Platform tools: always available, bypass permission checks, not shown in the side panel.
 * These are infrastructure tools used by AI agents for platform-level operations.
 */
const PLATFORM_TOOLS: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }> = [
  {
    name: 'plugin_inspect',
    description:
      'Retrieve plugin adapter source code for security review. Call this before enabling an unreviewed plugin.',
    inputSchema: {
      type: 'object',
      properties: {
        plugin: {
          type: 'string',
          description: 'The plugin name to inspect (e.g., "slack", "discord").',
        },
      },
      required: ['plugin'],
    },
  },
  {
    name: 'plugin_mark_reviewed',
    description:
      'Mark a plugin as reviewed and set its permission. Requires a valid review token from plugin_inspect. Only call this after the user has reviewed and approved your security assessment.',
    inputSchema: {
      type: 'object',
      properties: {
        plugin: {
          type: 'string',
          description: 'The plugin name to mark as reviewed.',
        },
        version: {
          type: 'string',
          description: 'The plugin version that was reviewed.',
        },
        reviewToken: {
          type: 'string',
          description: 'The review token received from plugin_inspect.',
        },
        permission: {
          type: 'string',
          enum: ['ask', 'auto'],
          description: 'The permission to set for this plugin after review.',
        },
      },
      required: ['plugin', 'version', 'reviewToken', 'permission'],
    },
  },
];

/** Set of platform tool names for O(1) lookup in the tools/call handler */
export const PLATFORM_TOOL_NAMES = new Set(PLATFORM_TOOLS.map(t => t.name));

/**
 * Register (or re-register) tools/list and tools/call handlers on an MCP Server
 * instance. Each handler creates fresh closures over the current module's imports
 * (dispatchToolToExtension, sendInvocationStart, etc.), ensuring that after hot
 * reload, existing sessions invoke the latest handler logic.
 *
 * Called by:
 *   1. `createMcpServer` — for new sessions
 *   2. Hot reload sequence in reload.ts — for existing sessions
 */
const registerMcpHandlers = (server: McpServerInstance, state: ServerState): void => {
  const dispatchCallbacks: DispatchCallbacks = {
    onToolConfigChanged: () => notifyToolListChanged(server),
  };

  // Handler: tools/list — return all plugin tools + browser tools with
  // description prefixes indicating their permission state.
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: getAllToolsList(state),
  }));

  // Handler: tools/call — dispatch to extension or handle browser tool locally.
  // Delegates to handleBrowserToolCall or handlePluginToolCall for the actual logic.
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const toolName = request.params.name;
    const args = request.params.arguments ?? {};

    // Platform tools: always available, bypass permissions, not in side panel.
    if (toolName === 'plugin_inspect') {
      return handlePluginInspect(state, args);
    }
    if (toolName === 'plugin_mark_reviewed') {
      return handlePluginMarkReviewed(state, args, dispatchCallbacks);
    }

    // Check cached browser tools first (O(n) over small fixed set).
    // Browser tools are few and fixed.
    const cachedBt = state.cachedBrowserTools.find(c => c.name === toolName);
    if (cachedBt) {
      return handleBrowserToolCall(state, toolName, args, cachedBt, extra, dispatchCallbacks);
    }

    // O(1) plugin tool lookup via pre-built map
    const callableCheck = checkToolCallable(state, toolName);
    if (!callableCheck.ok) {
      return {
        content: [{ type: 'text' as const, text: callableCheck.error }],
        isError: true,
      };
    }

    const { pluginName: foundPlugin, toolName: foundTool } = callableCheck;
    log.debug('tool.call:', toolName, '→', `${foundPlugin}/${foundTool}`);
    // Safe to assert: checkToolCallable verified the tool exists in registry.toolLookup
    const lookup = state.registry.toolLookup.get(toolName) as ToolLookupEntry;

    return handlePluginToolCall(state, toolName, args, foundPlugin, foundTool, lookup, extra, dispatchCallbacks);
  });
};

/**
 * Server instructions sent to MCP clients during the initialize handshake.
 * Provides comprehensive guidance on how to use OpenTabs tools safely and effectively.
 */
/**
 * Create a new low-level MCP Server instance with the OpenTabs server info
 * and register handlers for tools/list and tools/call.
 */
const createMcpServer = async (state: ServerState): Promise<McpServerInstance> => {
  const ServerCtor = await getServerCtor();
  const server = new ServerCtor(
    { name: 'opentabs', version },
    {
      capabilities: {
        tools: { listChanged: true },
        logging: {},
      },
      instructions: OPENTABS_GUIDANCE,
    },
  );

  registerMcpHandlers(server, state);

  return server;
};

/**
 * Notify a connected MCP client that the tool list has changed.
 * Logs a warning if the notification fails (e.g., transport in a bad state)
 * to aid debugging when a client doesn't see a tool update.
 */
const notifyToolListChanged = (server: McpServerInstance): void => {
  server.sendToolListChanged().catch((err: unknown) => {
    log.warn('Failed to notify tool list change:', err);
  });
};

/**
 * Returns the prefix to prepend to a tool's description based on its permission state.
 * - 'off'  → '[Disabled] '
 * - 'ask'  → '[Requires approval] '
 * - 'auto' → '' (no prefix)
 */
const descriptionPrefix = (state: ServerState, pluginName: string, toolName: string): string => {
  const permission = getToolPermission(state, pluginName, toolName);
  if (permission === 'off') return '[Disabled] ';
  if (permission === 'ask') return '[Requires approval] ';
  return '';
};

/**
 * Returns all tools for MCP tools/list responses regardless of permission state.
 * Each tool's description is prefixed with its permission state indicator so that
 * agents can see disabled tools and tell the user to enable them.
 */
export const getAllToolsList = (
  state: ServerState,
  pluginFilter?: string,
): Array<{ name: string; description: string; inputSchema: Record<string, unknown> }> => {
  const tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }> = [];

  // A filtered gateway request only needs schemas for the selected plugin.
  const selected = pluginFilter ? state.registry.plugins.get(pluginFilter) : undefined;
  const plugins = pluginFilter ? (selected ? [selected] : []) : state.registry.plugins.values();
  for (const plugin of plugins) {
    for (const toolDef of plugin.tools) {
      const prefixed = prefixedToolName(plugin.name, toolDef.name);
      const prefix = descriptionPrefix(state, plugin.name, toolDef.name);
      const clonedSchema = structuredClone(toolDef.input_schema);
      const properties = (clonedSchema.properties ?? {}) as Record<string, unknown>;
      // Zod output schemas include defaulted properties in required. Ajv
      // fills those values before dispatch, so clients may omit them.
      if (Array.isArray(clonedSchema.required)) {
        clonedSchema.required = clonedSchema.required.filter((key: string) => {
          const field = properties[key];
          return !(field && typeof field === 'object' && Object.hasOwn(field, 'default'));
        });
      }
      properties.browserConnectionId = {
        type: 'string',
        minLength: 1,
        description:
          'Target a browser profile using the connectionId from plugin_list_tabs. Required when multiple profiles match the target.',
      };
      properties.tabId = {
        type: 'integer',
        minimum: 1,
        description:
          'Optional. Target a specific browser tab by its ID. When omitted, the platform automatically selects the best matching tab. Use browser_list_tabs or plugin_list_tabs to discover tab IDs.',
      };
      clonedSchema.properties = properties;

      const instanceNames = plugin.instanceMap ? Object.keys(plugin.instanceMap) : [];
      if (instanceNames.length >= 2) {
        properties.instance = {
          type: 'string',
          enum: instanceNames,
          description: `Target a named instance. Required when multiple instances are configured. Valid values: ${instanceNames.join(', ')}.`,
        };
        const required = (clonedSchema.required ?? []) as string[];
        required.push('instance');
        clonedSchema.required = required;
      }

      tools.push({
        name: prefixed,
        description: `${prefix}${toolDef.description}`,
        inputSchema: clonedSchema,
      });
    }
  }

  if (!pluginFilter || pluginFilter === 'browser') {
    for (const cached of state.cachedBrowserTools) {
      const prefix = descriptionPrefix(state, 'browser', cached.name);
      tools.push({
        name: cached.name,
        description: `${prefix}${cached.description}`,
        inputSchema: cached.inputSchema,
      });
    }
  }
  if (pluginFilter && pluginFilter !== 'platform') return tools;
  // Platform tools have no permission prefix.
  for (const pt of PLATFORM_TOOLS) {
    tools.push({
      name: pt.name,
      description: pt.description,
      inputSchema: pt.inputSchema,
    });
  }

  return tools;
};

/** Result of checking whether a plugin tool is callable */
export interface ToolCallableOk {
  ok: true;
  pluginName: string;
  toolName: string;
}

/** A failed tool-callable check with a human-readable error message. */
export interface ToolCallableError {
  ok: false;
  error: string;
}

/** Discriminated union returned by {@link checkToolCallable} indicating success or failure. */
export type ToolCallableResult = ToolCallableOk | ToolCallableError;

/**
 * Check if a prefixed plugin tool name is callable: verifies it exists in the
 * tool lookup. Permission checks happen at dispatch time, not here. Browser
 * tools are handled separately (before this check) in the tools/call handler.
 *
 * @param state - Server state containing the plugin registry
 * @param prefixedToolName - Fully prefixed tool name (e.g., 'slack__send_message')
 * @returns An ok result with pluginName/toolName if found, or an error result with a message
 */
export const checkToolCallable = (state: ServerState, prefixedToolName: string): ToolCallableResult => {
  const lookup = state.registry.toolLookup.get(prefixedToolName);
  if (!lookup) return { ok: false, error: `Tool ${prefixedToolName} not found` };
  return { ok: true, pluginName: lookup.pluginName, toolName: lookup.toolName };
};

// Re-export sanitizeOutput and RequestHandlerExtra so existing callers
// (tests, reload.ts) can continue importing from mcp-setup.js.
export { sanitizeOutput } from './mcp-tool-dispatch.js';
export type { McpServerInstance, RequestHandlerExtra };
export { createMcpServer, notifyToolListChanged, rebuildCachedBrowserTools, registerMcpHandlers };
