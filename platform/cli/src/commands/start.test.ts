import { describe, expect, test } from 'vitest';
import { getMcpClientConfigs } from './start.js';

describe('getMcpClientConfigs', () => {
  const mcpUrl = 'http://127.0.0.1:9515/mcp';

  test('includes Antigravity config with Authorization header when secret is provided', () => {
    const configs = getMcpClientConfigs(mcpUrl, 'test-secret-123');
    const antigravity = configs.find(c => c.label === 'Antigravity');

    expect(antigravity).toEqual({
      label: 'Antigravity',
      file: '~/.gemini/config/mcp_config.json',
      json: {
        mcpServers: {
          opentabs: {
            url: mcpUrl,
            headers: { Authorization: 'Bearer test-secret-123' },
          },
        },
      },
    });
  });

  test('omits headers from Antigravity config when secret is null', () => {
    const configs = getMcpClientConfigs(mcpUrl, null);
    const antigravity = configs.find(c => c.label === 'Antigravity');

    expect(antigravity).toEqual({
      label: 'Antigravity',
      file: '~/.gemini/config/mcp_config.json',
      json: {
        mcpServers: {
          opentabs: {
            url: mcpUrl,
          },
        },
      },
    });
  });
});
