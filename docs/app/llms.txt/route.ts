import { allDocs } from 'content-collections';
import { setupPrompt } from '@/lib/setup';

export const dynamic = 'force-static';

export function GET() {
  const pages = allDocs.map(doc => `- [${doc.title}](https://opentabs.dev${doc.url}): ${doc.description}`).sort();
  return new Response(
    [
      '# OpenTabs',
      '> A local MCP server and Chrome extension for working with signed-in web apps.',
      '## Setup for a local agent',
      setupPrompt('auto'),
      '## Optional Agent Skill',
      'Use opentabs skill show to inspect the runtime Skill. Install with opentabs skill install --client codex or --client claude. The separate build-plugin skill is for plugin authors.',
      '## Documentation',
      pages.join('\n'),
      '',
    ].join('\n\n'),
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
  );
}
