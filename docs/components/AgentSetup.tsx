'use client';

import { BookOpen, ChevronDown, Sparkles, Terminal } from 'lucide-react';
import { useId, useState } from 'react';
import { type Client, clients, installCommand, setupPrompt } from '@/lib/setup';
import { CopyButton } from './CopyButton';

const modes = [
  { name: 'Ask your AI', value: 'ai', icon: Sparkles },
  { name: 'Terminal', value: 'manual', icon: Terminal },
  { name: 'Skill', value: 'skill', icon: BookOpen },
] as const;

export function AgentSetup() {
  const group = useId();
  const [mode, setMode] = useState<(typeof modes)[number]['value']>('ai');
  const [client, setClient] = useState<Client>('auto');
  const [skill, setSkill] = useState(false);
  const prompt = setupPrompt(client, skill);
  const skillCommand =
    client === 'auto'
      ? 'opentabs skill install'
      : client === 'claude' || client === 'codex'
        ? `opentabs skill install --client ${client}`
        : 'opentabs skill show';
  const command = mode === 'skill' ? skillCommand : installCommand;
  const selection = (
    <label className="relative inline-flex max-w-full items-center">
      <span className="sr-only">AI client</span>
      <select
        value={client}
        onChange={event => setClient(event.target.value as Client)}
        className="bg-background text-foreground border-border min-h-11 w-full cursor-pointer appearance-none border-2 py-2 pr-9 pl-3 text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2">
        {Object.entries(clients).map(([key, value]) => (
          <option key={key} value={key}>
            {value}
          </option>
        ))}
      </select>
      <ChevronDown size={16} aria-hidden className="pointer-events-none absolute right-3" />
    </label>
  );
  return (
    <div className="bg-card border-border mx-auto w-full max-w-2xl border-2 text-left shadow-md">
      <fieldset className="border-border flex border-b-2">
        <legend className="sr-only">Installation method</legend>
        {modes.map(({ name, value, icon: Icon }) => (
          <label key={value} className="border-border relative flex-1 cursor-pointer border-r-2 last:border-r-0">
            <input
              type="radio"
              className="peer sr-only"
              name={group}
              value={value}
              checked={mode === value}
              onChange={() => setMode(value)}
            />
            <span className="peer-checked:bg-primary peer-checked:text-primary-foreground hover:bg-muted peer-focus-visible:outline-foreground flex min-h-12 items-center justify-center gap-2 text-sm font-bold peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-4 sm:text-base">
              <Icon aria-hidden size={17} className="hidden sm:block" />
              {name}
            </span>
          </label>
        ))}
      </fieldset>
      <div className="p-4 sm:p-6" key={mode}>
        {mode === 'ai' ? (
          <>
            <p className="mb-4 text-base leading-relaxed">
              Paste this into an AI agent with terminal access. It sets up MCP and walks you through loading the Chrome
              extension.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              {selection}
              <CopyButton
                key={prompt}
                text={prompt}
                className="px-5 sm:ml-auto sm:min-w-52"
                label="Copy setup prompt"
              />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 text-sm">
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={skill}
                  onChange={event => setSkill(event.target.checked)}
                  className="size-4 accent-current"
                />
                Include the OpenTabs Skill
              </label>
              <details className="group contents">
                <summary className="ml-auto flex min-h-11 cursor-pointer list-none items-center gap-1 font-medium underline underline-offset-4">
                  View prompt <ChevronDown size={15} aria-hidden className="group-open:rotate-180" />
                </summary>
                <div className="bg-muted mt-2 w-full p-4 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap select-all">
                  {prompt}
                </div>
              </details>
            </div>
          </>
        ) : (
          <>
            <p className="mb-3 text-base">
              {mode === 'skill'
                ? 'Already connected? Add guidance on finding tools, choosing tabs and handling approvals. Requires a CLI with the skill command.'
                : 'Run this in a terminal with Node.js 22.22+ installed.'}
            </p>
            {mode === 'skill' && <div className="mb-3">{selection}</div>}
            <div className="bg-code-bg text-code-fg flex flex-col items-stretch gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
              <code className="font-mono text-sm wrap-anywhere select-all">{command}</code>
              <CopyButton key={command} text={command} className="shrink-0" label="Copy" />
            </div>
            <p className="text-muted-foreground mt-3 text-sm wrap-anywhere">
              {mode === 'manual'
                ? 'Load ~/.opentabs/extension in Chrome, then follow the terminal instructions to connect your AI client.'
                : skillCommand.endsWith('show')
                  ? 'Save the output as opentabs/SKILL.md in your client’s skills folder.'
                  : client === 'claude'
                    ? 'Installs in your Claude Code user skills folder.'
                    : 'Installs in ~/.agents/skills/opentabs. Restart your agent to discover it.'}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
