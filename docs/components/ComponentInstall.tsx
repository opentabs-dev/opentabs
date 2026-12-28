'use client';

import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { CopyButton } from './CopyButton';

/**
 * Tokenizes a shell command string into spans matching the Dracula-soft Shiki
 * theme colors used by rehype-pretty-code for fenced ```bash blocks.
 *
 * Color mapping (from Dracula-soft):
 *   #62E884 — command name (first word)
 *   #E7EE98 — arguments / subcommands
 *   #BF9EEE — flags (tokens starting with -)
 */
const DRACULA_CMD = '#62E884';
const DRACULA_ARG = '#E7EE98';
const DRACULA_FLAG = '#BF9EEE';

const highlightCommand = (command: string): ReactNode[] => {
  const tokens = command.split(/(\s+)/);
  const nodes: ReactNode[] = [];
  let isFirstWord = true;

  for (const [i, token] of tokens.entries()) {
    if (/^\s+$/.test(token)) {
      nodes.push(
        <span key={i} style={{ color: DRACULA_ARG }}>
          {token}
        </span>,
      );
      continue;
    }
    if (isFirstWord) {
      nodes.push(
        <span key={i} style={{ color: DRACULA_CMD }}>
          {token}
        </span>,
      );
      isFirstWord = false;
    } else if (token.startsWith('-')) {
      nodes.push(
        <span key={i} style={{ color: DRACULA_FLAG }}>
          {token}
        </span>,
      );
    } else {
      nodes.push(
        <span key={i} style={{ color: DRACULA_ARG }}>
          {token}
        </span>,
      );
    }
  }
  return nodes;
};

export const CliCommand = ({
  npmCommand,
  yarnCommand,
  pnpmCommand,
}: {
  npmCommand: string;
  yarnCommand?: string;
  pnpmCommand?: string;
}) => {
  const [selectedIndex, setSelectedIndex] = useState(0);

  const isNpx = npmCommand.includes('npx');
  const resolvedPnpm =
    pnpmCommand ?? (isNpx ? npmCommand.replace('npx', 'pnpm dlx') : npmCommand.replace('npm', 'pnpm'));
  const resolvedYarn =
    yarnCommand ?? (isNpx ? npmCommand.replace('npx', 'yarn dlx') : npmCommand.replace('npm install', 'yarn add'));

  const commands = [npmCommand, resolvedPnpm, resolvedYarn];

  return (
    <div className="relative my-2">
      <TabGroup className="bg-code-bg rounded-(--radius)" selectedIndex={selectedIndex} onChange={setSelectedIndex}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
          <TabList className="flex space-x-1 text-sm">
            <Tab className="data-selected:text-code-fg relative min-h-11 cursor-pointer border-[#62E884] bg-transparent px-2 py-1 text-[#adb7dd] focus-visible:outline-2 data-selected:border-b-2">
              npm
            </Tab>
            <Tab className="data-selected:text-code-fg relative min-h-11 cursor-pointer border-[#62E884] bg-transparent px-2 py-1 text-[#adb7dd] focus-visible:outline-2 data-selected:border-b-2">
              pnpm
            </Tab>
            <Tab className="data-selected:text-code-fg relative min-h-11 cursor-pointer border-[#62E884] bg-transparent px-2 py-1 text-[#adb7dd] focus-visible:outline-2 data-selected:border-b-2">
              yarn
            </Tab>
          </TabList>
          <CopyButton key={selectedIndex} text={commands[selectedIndex] ?? ''} />
        </div>
        <TabPanels className="text-code-fg p-4 text-sm wrap-anywhere">
          <TabPanel>
            <code className="font-mono">{highlightCommand(npmCommand)}</code>
          </TabPanel>
          <TabPanel>
            <code className="font-mono">{highlightCommand(resolvedPnpm)}</code>
          </TabPanel>
          <TabPanel>
            <code className="font-mono">{highlightCommand(resolvedYarn)}</code>
          </TabPanel>
        </TabPanels>
      </TabGroup>
    </div>
  );
};
