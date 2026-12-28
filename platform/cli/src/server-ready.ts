import type { ChildProcess } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { DEFAULT_HOST } from '@opentabs-dev/shared';

/** Probe the small public health response before sending credentials or starting another process. */
export const isOpenTabsRunning = async (port: number): Promise<boolean> => {
  try {
    const response = await fetch(`http://${DEFAULT_HOST}:${port}/health`, {
      redirect: 'error',
      signal: AbortSignal.timeout(1000),
    });
    await response.body?.cancel();
    return response.ok && response.headers.has('x-opentabs-version');
  } catch {
    return false;
  }
};

export const waitForServer = async (port: number, child: ChildProcess): Promise<boolean> => {
  const deadline = Date.now() + 15_000;
  let interval = 50;
  while (Date.now() < deadline && child.exitCode === null && child.signalCode === null) {
    if (await isOpenTabsRunning(port)) return child.exitCode === null && child.signalCode === null;
    await delay(interval);
    interval = Math.min(interval * 2, 500);
  }
  return false;
};
