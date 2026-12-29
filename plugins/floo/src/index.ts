import { OpenTabsPlugin } from '@opentabs-dev/plugin-sdk';
import type { ToolDefinition } from '@opentabs-dev/plugin-sdk';
import { isFlooAuthenticated, waitForFlooAuth } from './floo-api.js';
import { deployApp } from './tools/deploy-app.js';
import { getApp } from './tools/get-app.js';
import { listApps } from './tools/list-apps.js';
import { listDeploys } from './tools/list-deploys.js';

class FlooPlugin extends OpenTabsPlugin {
  readonly name = 'floo';
  readonly description = 'OpenTabs plugin for Floo';
  override readonly displayName = 'Floo';
  readonly urlPatterns = ['*://getfloo.com/*'];
  override readonly homepage = 'https://getfloo.com';
  readonly tools: ToolDefinition[] = [
    // Apps
    listApps,
    getApp,
    // Deploys
    listDeploys,
    deployApp,
  ];

  async isReady(): Promise<boolean> {
    if (isFlooAuthenticated()) return true;
    return waitForFlooAuth();
  }
}

export default new FlooPlugin();
