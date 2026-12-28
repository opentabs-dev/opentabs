/** Forward newline-delimited MCP messages over a shared local HTTP server. */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { DEFAULT_HOST, DEFAULT_PORT, toErrorMessage } from '@opentabs-dev/shared';
import { getConfigDir, readAuthSecret } from '../config.js';
import { isOpenTabsRunning } from '../server-ready.js';

type Log = (message: string) => void;
type Message = Record<string, unknown>;

const startBackgroundServer = async (port: number): Promise<void> => {
  const cli = process.argv[1];
  if (!cli) throw new Error('Cannot locate the OpenTabs CLI.');
  // The launcher exits once the detached server is healthy and its PID is recorded.
  const launcher = spawn(process.execPath, [cli, 'start', '--background', '--port', String(port)], {
    stdio: 'ignore',
    windowsHide: true,
    timeout: 20_000,
  });
  const [code] = await once(launcher, 'close');
  // A second client can win the race to start the shared server.
  if (code !== 0 && !(await isOpenTabsRunning(port))) {
    throw new Error(`Could not start OpenTabs on port ${port}. Check the port and run opentabs doctor.`);
  }
};

const writeMessage = async (message: Message): Promise<void> => {
  if (!process.stdout.write(`${JSON.stringify(message)}\n`)) await once(process.stdout, 'drain');
};

const parseMessage = (data: string): Message => {
  const value: unknown = JSON.parse(data);
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    !('jsonrpc' in value) ||
    value.jsonrpc !== '2.0'
  ) {
    throw new Error('Expected a JSON-RPC 2.0 message');
  }
  return value as Message;
};

/** Decode one SSE event at a time, preserving progress while a tool call is pending. */
async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<Message> {
  const decoder = new TextDecoder();
  let partial = '';
  let fields: string[] = [];
  for await (const bytes of body) {
    const chunk = decoder.decode(bytes, { stream: true });
    const lines = (partial + chunk).split('\n');
    partial = lines.pop() ?? '';
    for (const line of lines) {
      const text = line.endsWith('\r') ? line.slice(0, -1) : line;
      if (text.startsWith('data:')) {
        fields.push(text.slice(5).replace(/^ /, ''));
      } else if (text === '' && fields.length > 0) {
        const data = fields.join('\n');
        fields = [];
        if (data.trim()) yield parseMessage(data);
      }
    }
  }
}

/** A request stream may include progress or server requests before the matching reply. */
export async function* readResponse(response: Response, id: unknown): AsyncGenerator<Message> {
  if (response.body && response.headers.get('content-type')?.includes('text/event-stream')) {
    for await (const message of readEvents(response.body)) {
      if ('method' in message) {
        yield message;
      } else if (message.id === id && ('result' in message || 'error' in message)) {
        yield message;
        return;
      }
    }
  } else if (response.body) {
    const message = parseMessage(await response.text());
    if (message.id === id && ('result' in message || 'error' in message)) {
      yield message;
      return;
    }
  }
  throw new Error('Missing MCP reply. Check whether the operation completed before retrying.');
}

const streamNotifications = async (url: string, headers: Headers, signal: AbortSignal, log: Log): Promise<void> => {
  let backoff = 1000;
  while (!signal.aborted) {
    try {
      const response = await fetch(url, { headers, signal, redirect: 'error' });
      if (response.ok && response.body) {
        backoff = 1000;
        for await (const message of readEvents(response.body)) await writeMessage(message);
      } else {
        await response.body?.cancel();
        if ([401, 403, 404, 405].includes(response.status)) {
          log(`Notification stream unavailable (HTTP ${response.status}). Reconnect the client.`);
          return;
        }
      }
    } catch {
      if (signal.aborted) return;
    }
    await delay(backoff, undefined, { signal }).catch(() => {});
    backoff = Math.min(backoff * 2, 30_000);
  }
};

const rpcError = (id: unknown, code: number, message: string) =>
  writeMessage({ jsonrpc: '2.0', id, error: { code, message } });

const runBridge = async (url: string, secret: string, log: Log): Promise<void> => {
  const headers = new Headers({
    Accept: 'application/json, text/event-stream',
    'Content-Type': 'application/json',
    Authorization: `Bearer ${secret}`,
  });
  const notifications = new AbortController();
  const inflight = new Set<Promise<void>>();
  let stream: Promise<void> | undefined;

  const forward = async (line: string) => {
    let request: Message;
    try {
      request = parseMessage(line);
    } catch {
      await rpcError(null, -32700, 'Invalid JSON-RPC input');
      return;
    }
    const needsReply = 'id' in request && 'method' in request;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: line,
        signal: AbortSignal.timeout(300_000),
        redirect: 'error',
      });
      if (!response.ok) {
        await response.body?.cancel();
        const hint = response.status === 404 || response.status === 401 ? ' Reconnect OpenTabs in the MCP client.' : '';
        throw new Error(`HTTP ${response.status}.${hint}`);
      }
      const sessionId = response.headers.get('mcp-session-id');
      if (request.method === 'initialize' && sessionId && !stream) {
        headers.set('mcp-session-id', sessionId);
        const events = new Headers(headers);
        events.set('Accept', 'text/event-stream');
        stream = streamNotifications(url, events, notifications.signal, log);
      }
      if (!needsReply) {
        await response.body?.cancel();
        return;
      }
      for await (const message of readResponse(response, request.id)) await writeMessage(message);
    } catch (err) {
      // Keep response bodies, tool arguments and session IDs out of diagnostic output.
      const reason = err instanceof SyntaxError ? 'Invalid JSON from MCP server' : toErrorMessage(err);
      log(`Request failed: ${reason}`);
      if (needsReply) await rpcError(request.id, -32603, `OpenTabs bridge: ${reason}`);
    }
  };

  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of input) {
    if (!line.trim()) continue;
    if (Buffer.byteLength(line) > 10 * 1024 * 1024) {
      await rpcError(null, -32600, 'Message exceeds the 10 MB limit');
      continue;
    }
    const pending = forward(line);
    inflight.add(pending);
    void pending.then(
      () => inflight.delete(pending),
      () => inflight.delete(pending),
    );
  }
  await Promise.allSettled(inflight);
  notifications.abort();
  await stream;
  if (headers.has('mcp-session-id')) {
    try {
      const response = await fetch(url, {
        method: 'DELETE',
        headers,
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      });
      await response.body?.cancel();
    } catch {
      log('Session cleanup failed. The server may have stopped.');
    }
  }
};

export const handleStdioBridge = async (port = DEFAULT_PORT, gateway = false): Promise<void> => {
  const dir = join(getConfigDir(), 'logs');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const file = createWriteStream(join(dir, 'stdio-bridge.log'), { flags: 'a', mode: 0o600 });
  file.on('error', () => process.stderr.write('Could not write the OpenTabs bridge log.\n'));
  const log: Log = message => {
    const line = `[stdio-bridge] ${new Date().toISOString()} ${message}\n`;
    file.write(line);
    process.stderr.write(line);
  };
  try {
    if (!(await isOpenTabsRunning(port))) await startBackgroundServer(port);
    const secret = await readAuthSecret();
    if (!secret)
      throw new Error('OpenTabs authentication unavailable. Check OPENTABS_CONFIG_DIR and run opentabs doctor.');
    await runBridge(`http://${DEFAULT_HOST}:${port}/mcp${gateway ? '/gateway' : ''}`, secret, log);
  } finally {
    file.end();
  }
};
