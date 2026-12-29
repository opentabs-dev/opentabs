import { ToolError, getAuthCache, parseRetryAfterMs, setAuthCache, waitUntil } from '@opentabs-dev/plugin-sdk';

// --- Auth ---

/**
 * Floo session authentication:
 *
 * - The plugin runs in a getfloo.com tab and calls the Floo API at
 *   https://api.getfloo.com/v1 with `credentials: 'include'`, so the
 *   browser sends the user's existing Floo session cookies automatically.
 *   No API key or token is read, stored, or sent by the plugin itself.
 * - Because the session cookies are HttpOnly, readiness is detected by
 *   probing the API: a successful `GET /apps` response is cached in the
 *   auth cache, and a 401/403 response clears it.
 */
interface FlooAuth {
  authenticated: boolean;
}

let probeInFlight: Promise<boolean> | null = null;

const probeAuth = async (): Promise<boolean> => {
  try {
    const response = await fetch('https://api.getfloo.com/v1/apps?limit=1', {
      method: 'GET',
      credentials: 'include',
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) {
      setAuthCache('floo', { authenticated: true } satisfies FlooAuth);
      return true;
    }
    return false;
  } catch {
    return false;
  }
};

export const isFlooAuthenticated = (): boolean => getAuthCache<FlooAuth>('floo')?.authenticated === true;

export const waitForFlooAuth = (): Promise<boolean> => {
  if (!probeInFlight) {
    probeInFlight = probeAuth().finally(() => {
      probeInFlight = null;
    });
  }
  return waitUntil(() => isFlooAuthenticated(), { interval: 500, timeout: 5000 }).then(
    () => true,
    () => false,
  );
};

// --- API caller ---

type QueryValue = string | number | boolean | undefined;

export const flooApi = async <T>(
  endpoint: string,
  options: {
    method?: string;
    body?: Record<string, unknown>;
    query?: Record<string, QueryValue | QueryValue[]>;
  } = {},
): Promise<T> => {
  let url = `https://api.getfloo.com/v1${endpoint}`;
  if (options.query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options.query)) {
      if (Array.isArray(value)) {
        for (const v of value) {
          if (v !== undefined) params.append(key, String(v));
        }
      } else if (value !== undefined) {
        params.append(key, String(value));
      }
    }
    const qs = params.toString();
    if (qs) url += `?${qs}`;
  }

  const headers: Record<string, string> = {};
  let fetchBody: string | undefined;

  if (options.body) {
    headers['Content-Type'] = 'application/json';
    fetchBody = JSON.stringify(options.body);
  }

  const method = options.method ?? 'GET';
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: fetchBody,
      credentials: 'include',
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw ToolError.timeout(`API request timed out: ${endpoint}`);
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ToolError('Request was aborted', 'aborted');
    }
    throw new ToolError(`Network error: ${err instanceof Error ? err.message : String(err)}`, 'network_error', {
      category: 'internal',
      retryable: true,
    });
  }

  if (!response.ok) {
    const errorBody = (await response.text().catch(() => '')).substring(0, 512);

    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After');
      const retryMs = retryAfter !== null ? parseRetryAfterMs(retryAfter) : undefined;
      throw ToolError.rateLimited(`Rate limited: ${endpoint} — ${errorBody}`, retryMs);
    }
    if (response.status === 401 || response.status === 403) {
      throw ToolError.auth(`Auth error (${response.status}): ${errorBody} — please log in to Floo.`);
    }
    if (response.status === 404) {
      throw ToolError.notFound(`Not found: ${endpoint} — ${errorBody}`);
    }
    throw ToolError.internal(`API error (${response.status}): ${endpoint} — ${errorBody}`);
  }

  if (response.status === 204) return {} as T;
  const text = await response.text();
  if (!text) return {} as T;
  return JSON.parse(text) as T;
};
