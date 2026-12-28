import { Check, Copy, KeyRound, Unplug } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DEFAULT_SERVER_PORT, SERVER_PORT_KEY } from '../../constants.js';
import type { DisconnectReason } from '../../extension-messages.js';
import { Empty } from './retro/Empty.js';
import { Loader } from './retro/Loader.js';

const CopyButton = ({ text }: { text: string }) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <button
      type="button"
      aria-label="Copy command"
      onClick={() => {
        navigator.clipboard.writeText(text);
        setCopied(true);
      }}
      className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer">
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
};

const ConnectionRefusedState = () => {
  const [port, setPort] = useState(DEFAULT_SERVER_PORT);

  useEffect(() => {
    chrome.storage.local.get(SERVER_PORT_KEY).then(
      result => {
        const stored = result[SERVER_PORT_KEY] as number | undefined;
        if (typeof stored === 'number' && stored >= 1 && stored <= 65535) {
          setPort(stored);
        }
      },
      () => {
        // Storage unavailable — keep default
      },
    );

    const onChanged = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area !== 'local' || !(SERVER_PORT_KEY in changes)) return;
      const newValue = changes[SERVER_PORT_KEY].newValue as number | undefined;
      if (typeof newValue === 'number' && newValue >= 1 && newValue <= 65535) {
        setPort(newValue);
      }
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  const command = port === DEFAULT_SERVER_PORT ? 'opentabs start' : `opentabs start --port ${port}`;

  return (
    <Empty className="border-destructive/60">
      <Empty.Content>
        <Empty.Icon className="text-destructive/60 h-10 w-10">
          <Unplug size={40} />
        </Empty.Icon>
        <Empty.Title>Cannot Reach MCP Server</Empty.Title>
        <Empty.Separator className="bg-destructive" />
        <Empty.Description>Start the MCP server:</Empty.Description>
        <div className="relative">
          <code className="border-destructive/40 bg-destructive/10 block rounded border-2 px-3 py-2 pr-9 font-mono text-sm">
            {command}
          </code>
          <CopyButton text={command} />
        </div>
        <div className="text-muted-foreground flex items-center gap-2" role="status">
          <Loader size="sm" variant="muted" />
          <span className="text-xs">Reconnecting...</span>
        </div>
      </Empty.Content>
    </Empty>
  );
};

const AuthFailedState = () => (
  <Empty className="border-destructive/60">
    <Empty.Content>
      <Empty.Icon className="text-destructive/60 h-10 w-10">
        <KeyRound size={40} />
      </Empty.Icon>
      <Empty.Title>Authentication Failed</Empty.Title>
      <Empty.Separator className="bg-destructive" />
      <Empty.Description>
        The extension&rsquo;s secret does not match the server. Reload the extension to pick up the latest secret:
      </Empty.Description>
      <div className="relative">
        <code className="border-destructive/40 bg-destructive/10 block rounded border-2 px-3 py-2 pr-9 font-mono text-sm">
          chrome://extensions/ → reload
        </code>
        <CopyButton text="chrome://extensions/" />
      </div>
    </Empty.Content>
  </Empty>
);

const DisconnectedState = ({ reason }: { reason?: DisconnectReason }) => {
  if (reason === 'auth_failed') return <AuthFailedState />;
  return <ConnectionRefusedState />;
};

const LoadingState = () => (
  <div className="flex flex-col items-center gap-3">
    <Loader size="md" />
    <span className="text-muted-foreground font-sans text-sm">Connecting...</span>
  </div>
);

export { DisconnectedState, LoadingState };
