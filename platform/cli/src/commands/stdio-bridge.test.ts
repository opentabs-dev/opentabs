import { expect, test } from 'vitest';
import { readResponse } from './stdio-bridge.js';

test('streams progress before completion across CRLF and split UTF-8 boundaries', async () => {
  const encoder = new TextEncoder();
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  const events = readResponse(new Response(stream.readable, { headers: { 'Content-Type': 'text/event-stream' } }), 1);
  const progress = events.next();
  const first = encoder.encode(': keep-alive\r\ndata:{"jsonrpc":"2.0",\r\ndata: "method":"进度"}\r\n\r\n');
  for (const byte of first) await writer.write(Uint8Array.of(byte));
  expect((await progress).value).toEqual({ jsonrpc: '2.0', method: '进度' });
  const result = events.next();
  await writer.write(encoder.encode('data: {"jsonrpc":"2.0","id":1,"result":{}}\n\n'));
  expect((await result).value).toMatchObject({ id: 1, result: {} });
  await writer.close();
  expect((await events.next()).done).toBe(true);
});

test.each([
  new Response(null, { status: 204 }),
  Response.json({ jsonrpc: '2.0', id: 2, result: {} }),
  new Response('data: {"jsonrpc":"2.0","method":"notifications/progress"}\n\n', {
    headers: { 'Content-Type': 'text/event-stream' },
  }),
])('fails a request when the server closes without its reply (case %$)', async response => {
  const events = readResponse(response, 1);
  if (response.headers.get('content-type') === 'text/event-stream') {
    expect((await events.next()).value).toMatchObject({ method: 'notifications/progress' });
  }
  await expect(events.next()).rejects.toThrow('Missing MCP reply');
});
