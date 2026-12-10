import { defineTool } from '@opentabs-dev/plugin-sdk';
import { z } from 'zod';
import { flooApi } from '../floo-api.js';
import { appSchema, mapApp } from './schemas.js';

export const listApps = defineTool({
  name: 'list_apps',
  displayName: 'List Apps',
  description:
    'List all Floo apps in the current account. Returns app names, slugs, public URLs, and status. Supports pagination.',
  summary: 'List all Floo apps',
  icon: 'folder',
  group: 'Apps',
  input: z.object({
    limit: z.number().optional().describe('Maximum number of apps to return (default 20, max 100)'),
    search: z.string().optional().describe('Search apps by name'),
  }),
  output: z.object({
    apps: z.array(appSchema).describe('List of apps'),
    count: z.number().describe('Number of apps returned'),
  }),
  handle: async params => {
    const data = await flooApi<Record<string, unknown>>('/apps', {
      query: {
        limit: params.limit ?? 20,
        search: params.search,
      },
    });
    const apps = Array.isArray(data.apps)
      ? (data.apps as Record<string, unknown>[])
      : Array.isArray(data)
        ? (data as unknown as Record<string, unknown>[])
        : [];
    return {
      apps: apps.map(a => mapApp(a)),
      count: apps.length,
    };
  },
});
