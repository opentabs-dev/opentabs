import { defineTool } from '@opentabs-dev/plugin-sdk';
import { z } from 'zod';
import { flooApi } from '../floo-api.js';
import { deploySchema, mapDeploy } from './schemas.js';

export const listDeploys = defineTool({
  name: 'list_deploys',
  displayName: 'List Deploys',
  description: 'List deploys for a Floo app. Returns deploy statuses, URLs, and timestamps.',
  summary: 'List Floo app deploys',
  icon: 'rocket',
  group: 'Deploys',
  input: z.object({
    app: z.string().describe('App ID or slug'),
    limit: z.number().optional().describe('Maximum number of deploys to return (default 20, max 100)'),
  }),
  output: z.object({
    deploys: z.array(deploySchema).describe('List of deploys'),
    count: z.number().describe('Number of deploys returned'),
  }),
  handle: async params => {
    const data = await flooApi<Record<string, unknown>>(`/apps/${encodeURIComponent(params.app)}/deploys`, {
      query: {
        limit: params.limit ?? 20,
      },
    });
    const deploys = Array.isArray(data.deploys)
      ? (data.deploys as Record<string, unknown>[])
      : Array.isArray(data)
        ? (data as unknown as Record<string, unknown>[])
        : [];
    return {
      deploys: deploys.map(d => mapDeploy(d)),
      count: deploys.length,
    };
  },
});
