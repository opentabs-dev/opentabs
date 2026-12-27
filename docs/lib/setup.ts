export const clients = {
  auto: 'My AI client',
  codex: 'Codex',
  claude: 'Claude Code',
  cursor: 'Cursor',
  vscode: 'VS Code',
  opencode: 'OpenCode',
} as const;

export type Client = keyof typeof clients;

export const installCommand = 'npm install -g @opentabs-dev/cli && opentabs start';

export function setupPrompt(client: Client, skill = false): string {
  const target = client === 'auto' ? 'my current local AI client' : clients[client];
  const register = (name: 'codex' | 'claude') =>
    `opentabs setup --client ${name} --register${skill ? ' --skill' : ''} --json`;
  const setup =
    client === 'codex' || client === 'claude'
      ? `Run ${register(client)}.`
      : client === 'auto'
        ? `For Codex run ${register('codex')}. For Claude Code run ${register('claude')}. For other clients use opentabs setup --json and adapt the stdio entry to the client’s format.`
        : `Run opentabs setup --client ${client} --json and merge the returned entry into my user configuration.`;
  const portableSkill = skill && client !== 'codex' && client !== 'claude';
  return [
    `Set up OpenTabs for ${target} on this computer. Check Node.js 22.22+ and Chrome. If opentabs is missing, run npm install -g @opentabs-dev/cli. Confirm the target client if unclear.`,
    `Preserve existing MCP connections, permissions and custom skills. Check opentabs --help first. If setup is available, preview with --dry-run before applying changes. ${setup}`,
    'If setup is unavailable, configure a local stdio MCP server named opentabs with command "opentabs" and args ["start","--stdio"]. Never print secrets or paste credentials into chat.',
    ...(portableSkill
      ? [
          'For clients without built-in Skill installation through setup, inspect opentabs skill show if supported and save its output as opentabs/SKILL.md in the client’s user skills folder if compatible.',
        ]
      : []),
    'If needed, start the local server with opentabs start --background, keeping its output private. Guide me through Developer mode and Load unpacked at chrome://extensions using the reported extension path or ~/.opentabs/extension.',
    'After I reconnect the client, check opentabs doctor and MCP tools/list. Report what you verified and any remaining steps. Leave my tabs and tool permissions untouched.',
  ].join('\n\n');
}
