import { defineTool } from '@opentabs-dev/plugin-sdk';
import { z } from 'zod';
import { flooApi } from '../floo-api.js';
import { deploySchema, mapDeploy } from './schemas.js';

export const deployApp = defineTool({
  name: 'deploy_app',
  displayName: 'Deploy App',
  description: 'Trigger a new deploy of a Floo app from its current source. Returns the created deploy.',
  summary: 'Deploy a Floo app',
  icon: 'rocket',
  group: 'Deploys',
  input: z.object({
    app: z.string().describe('App ID or slug'),
  }),
  output: deploySchema,
  handle: async params => {
    const data = await flooApi<Record<string, unknown>>(`/apps/${encodeURIComponent(params.app)}/deploys`, {
      method: 'POST',
      body: {},
    });
    const deploy = (data.deploy as Record<string, unknown>) ?? data;
    return mapDeploy(deploy);
  },
});
