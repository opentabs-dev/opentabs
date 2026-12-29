import { defineTool } from '@opentabs-dev/plugin-sdk';
import { z } from 'zod';
import { flooApi } from '../floo-api.js';
import { appSchema, mapApp } from './schemas.js';

export const getApp = defineTool({
  name: 'get_app',
  displayName: 'Get App',
  description: 'Get details of a specific Floo app by ID or slug.',
  summary: 'Get Floo app details',
  icon: 'folder',
  group: 'Apps',
  input: z.object({
    app: z.string().describe('App ID or slug'),
  }),
  output: appSchema,
  handle: async params => {
    const data = await flooApi<Record<string, unknown>>(`/apps/${encodeURIComponent(params.app)}`);
    const app = (data.app as Record<string, unknown>) ?? data;
    return mapApp(app);
  },
});
