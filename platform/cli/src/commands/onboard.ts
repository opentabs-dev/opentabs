import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { DEFAULT_PORT, GATEWAY_DISCOVERY, OPENTABS_GUIDANCE } from '@opentabs-dev/shared';
import { type Command, Option } from 'commander';
import { ensureAuthSecret, getConfigDir, getExtensionDir } from '../config.js';
import { resolvePort } from '../parse-port.js';
import { installExtension } from './setup.js';

const clients = ['codex', 'claude', 'cursor', 'vscode', 'opencode', 'generic'] as const;
type Client = (typeof clients)[number];
type NativeClient = 'codex' | 'claude';

interface SetupOptions {
  client: Client;
  port?: number;
  gateway?: boolean;
  skill?: boolean;
  register?: boolean;
  dryRun?: boolean;
  json?: boolean;
}

const skillContent = `---
name: opentabs
description: Use OpenTabs to work with signed-in web apps, discover an installed plugin, or diagnose a disconnected OpenTabs browser extension.
---

# OpenTabs

Use tools from the configured OpenTabs MCP server. When using gateway mode, follow the discovery steps below.

${GATEWAY_DISCOVERY}

${OPENTABS_GUIDANCE}

## CLI fallback

If MCP is unavailable and the user wants to use the CLI, check \`opentabs doctor --json\`. Discover only the relevant tools with \`opentabs tool list --plugin <name>\` and inspect \`opentabs tool schema <plugin>__<tool>\` before calling it. Treat an absent plugin, a disabled tool, and a disconnected extension as different problems. Never print auth.json, include credentials in chat, or turn on permissions during setup.

For a missing connection, check that Chrome has the unpacked extension loaded from the directory reported by \`opentabs setup --dry-run --json\`. Let the user load it, sign in, and approve access. Reconnect the MCP client after changing its configuration.
`;

const skillPath = (client: Client): string => {
  if (client === 'claude')
    return join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'skills', 'opentabs', 'SKILL.md');
  if (client === 'codex' || client === 'generic') return join(homedir(), '.agents', 'skills', 'opentabs', 'SKILL.md');
  throw new Error('Use opentabs skill show for a portable SKILL.md, or choose codex, claude or generic.');
};

const installSkill = async (client: Client, dryRun = false) => {
  const path = skillPath(client);
  try {
    const existing = await readFile(path, 'utf8');
    if (existing !== skillContent)
      throw new Error(`A different skill exists at ${path}. Compare it with opentabs skill show before updating.`);
    return { path, status: 'unchanged' };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  if (dryRun) return { path, status: 'planned' };
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, skillContent, { flag: 'wx', mode: 0o600 });
  return { path, status: 'installed' };
};

// Use absolute executable paths because GUI clients may have a different PATH.
const stdioCommand = (options: Pick<SetupOptions, 'port' | 'gateway'>) => {
  const port = resolvePort(options);
  const args = [fileURLToPath(new URL('../cli.js', import.meta.url)), 'start', '--stdio'];
  if (options.gateway) args.push('--gateway');
  if (port !== DEFAULT_PORT || options.port !== undefined) args.push('--port', String(port));
  if (process.env.OPENTABS_CONFIG_DIR) args.push('--config-dir', resolve(getConfigDir()));
  return { command: process.execPath, args };
};

const clientConfig = (client: Client, server: ReturnType<typeof stdioCommand>) => {
  switch (client) {
    case 'vscode':
      return { servers: { opentabs: { type: 'stdio', ...server } } };
    case 'opencode':
      return { mcp: { opentabs: { type: 'local', command: [server.command, ...server.args] } } };
    case 'codex':
      return { mcp_servers: { opentabs: server } };
    default:
      return { mcpServers: { opentabs: server } };
  }
};

const exec = promisify(execFile);

const hasRegistration = async (client: NativeClient): Promise<boolean> => {
  try {
    await exec(client, ['mcp', 'get', 'opentabs', ...(client === 'codex' ? ['--json'] : [])], {
      timeout: 8000,
      windowsHide: true,
    });
    return true;
  } catch (err) {
    const result = err as { code?: number | string; stderr?: string; stdout?: string };
    if (
      result.code === 1 &&
      /no mcp server (?:named |found with name )?['"]?opentabs\b/i.test(`${result.stderr} ${result.stdout}`)
    )
      return false;
    throw new Error(
      `Could not check the ${client} MCP entry. Verify that ${client} is installed and run ${client} mcp get opentabs locally.`,
    );
  }
};

const registerServer = async (client: NativeClient, server: ReturnType<typeof stdioCommand>) => {
  const flags = client === 'claude' ? ['--transport', 'stdio', '--scope', 'user'] : [];
  try {
    await exec(client, ['mcp', 'add', ...flags, 'opentabs', '--', server.command, ...server.args], {
      timeout: 15000,
      windowsHide: true,
    });
  } catch {
    throw new Error(
      `Could not register OpenTabs in ${client}. Use opentabs setup --client ${client} --json for manual configuration.`,
    );
  }
  if (!(await hasRegistration(client))) throw new Error('The client did not report the new MCP entry.');
  return 'registered';
};

const setup = async (options: SetupOptions) => {
  const { client, dryRun, register, skill, gateway } = options;
  if (register && client !== 'codex' && client !== 'claude') {
    throw new Error(
      'Automatic registration supports codex and claude. Omit --register to print the client configuration.',
    );
  }
  const server = stdioCommand(options);
  const extensionPath = resolve(getExtensionDir());
  const autoClient = register && (client === 'codex' || client === 'claude') ? client : undefined;
  const existing = autoClient && !dryRun && (await hasRegistration(autoClient));
  const preview = skill ? await installSkill(client, true) : undefined;
  if (!dryRun) {
    await installExtension(getConfigDir());
    await ensureAuthSecret();
  }
  let registration = 'manual';
  if (autoClient) {
    registration = dryRun ? 'planned' : existing ? 'existing' : await registerServer(autoClient, server);
  }
  const installedSkill = !dryRun && preview?.status === 'planned' ? await installSkill(client) : preview;
  const config = clientConfig(client, server);
  const nextSteps = [
    ...(registration === 'manual'
      ? ['Merge the opentabs entry into your client configuration. Preserve existing servers.']
      : []),
    ...(registration === 'existing'
      ? ['Kept the existing MCP entry. Check its command and transport before making changes.']
      : []),
    `In Chrome, open chrome://extensions, enable Developer mode and load unpacked from ${extensionPath} if needed.`,
    'Reconnect the MCP client and run opentabs doctor. Check that the extension connects before enabling tools.',
  ];
  return {
    client,
    dryRun: Boolean(dryRun),
    mode: gateway ? 'gateway' : 'full',
    registration,
    extensionPath,
    config,
    skill: installedSkill,
    nextSteps,
  };
};

const registerOnboarding = (program: Command): void => {
  program
    .command('setup')
    .description('Prepare Chrome extension files and a local stdio MCP configuration')
    .addOption(new Option('--client <name>', 'Target MCP client').choices(clients).default('generic'))
    .option('--register', 'Add a user MCP entry via the Codex or Claude Code CLI if absent')
    .option('--skill', 'Install the OpenTabs Agent Skill for Codex, Claude Code or ~/.agents')
    .option('--gateway', 'Use two meta-tools for on-demand discovery')
    .option('--dry-run', 'Preview without writing files or running client commands')
    .option('--json', 'Print a machine-readable setup plan without credentials')
    .action(async (_opts, command: Command) => {
      const options = command.optsWithGlobals<SetupOptions>();
      const plan = await setup(options);
      if (options.json) {
        console.log(JSON.stringify(plan, null, 2));
        return;
      }
      console.log(plan.dryRun ? 'OpenTabs setup preview' : 'OpenTabs setup');
      console.log(`MCP (${plan.client}, ${plan.mode}): ${plan.registration}`);
      if (plan.registration === 'manual' || plan.dryRun) {
        if (plan.client === 'codex') {
          const { command: node, args } = stdioCommand(options);
          console.log(`[mcp_servers.opentabs]\ncommand = ${JSON.stringify(node)}\nargs = ${JSON.stringify(args)}`);
        } else console.log(JSON.stringify(plan.config, null, 2));
      }
      if (plan.skill) console.log(`Skill ${plan.skill.status}: ${plan.skill.path}`);
      for (const [index, step] of plan.nextSteps.entries()) console.log(`${index + 1}. ${step}`);
    });

  const skill = program.command('skill').description('Use the optional OpenTabs Agent Skill');
  skill
    .command('show')
    .description('Print the portable SKILL.md')
    .action(() => {
      process.stdout.write(skillContent);
    });
  skill
    .command('install')
    .description('Install the skill for the current user without overwriting customizations')
    .addOption(
      new Option('--client <name>', 'Skill location').choices(['codex', 'claude', 'generic']).default('generic'),
    )
    .option('--dry-run', 'Preview the destination without writing files')
    .option('--json', 'Print the installation result as JSON')
    .action(async (options: SetupOptions) => {
      const result = await installSkill(options.client, options.dryRun);
      console.log(options.json ? JSON.stringify(result) : `Skill ${result.status}: ${result.path}`);
    });
};

export { hasRegistration, registerOnboarding, stdioCommand };
