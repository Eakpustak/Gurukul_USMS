import { createApiClient } from '@usms/api-client';
import type { TokenResponse } from '@usms/shared';
import { apiBase, apiUrl, withFileLinks } from './address';
import { ApiError } from './api-error';
import { session } from './session';

export { ApiError };

/**
 * Access token lives in memory only (never localStorage). The refresh token is kept by the
 * session transport (`session.ts`): an httpOnly cookie on the website — JS never sees it.
 */
let accessToken: string | null = null;
const listeners = new Set<(t: string | null) => void>();
export const getAccessToken = () => accessToken;
export function setAccessToken(t: string | null) {
  accessToken = t;
  for (const l of listeners) l(t);
}
export function onTokenChange(fn: (t: string | null) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// Cross-tab: share fresh tokens so two tabs don't race the rotating refresh cookie.
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('usms-auth') : null;
let sharedAt = 0;
channel?.addEventListener('message', (e: MessageEvent<{ type: string; token?: string | null }>) => {
  if (e.data.type === 'token') {
    sharedAt = Date.now();
    setAccessToken(e.data.token ?? null);
  }
});
export function shareToken(token: string | null) {
  channel?.postMessage({ type: 'token', token });
}

let inflight: Promise<TokenResponse | null> | null = null;

async function doRefresh(): Promise<TokenResponse | null> {
  const body = await session().refresh();
  if (!body) {
    // In the phone app this is certain (a failure throws), so the app goes to the sign-in page.
    if (session().certain) setAccessToken(null);
    return null;
  }
  setAccessToken(body.accessToken);
  shareToken(body.accessToken);
  return body;
}

/** One refresh at a time per tab, and (via Web Locks) across tabs. */
export function refreshSession(): Promise<TokenResponse | null> {
  inflight ??= (async () => {
    const started = Date.now();
    const run = async () => {
      // Another tab refreshed while we waited for the lock → reuse its token.
      if (sharedAt >= started && accessToken) return null;
      return doRefresh();
    };
    try {
      return navigator.locks ? await navigator.locks.request('usms-refresh', run) : await run();
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** A request as this device sends it, with the access token. */
export function withAuth(input: Request): Request {
  const req = session().prepare(input);
  if (accessToken) req.headers.set('Authorization', `Bearer ${accessToken}`);
  return req;
}

async function authFetch(input: Request): Promise<Response> {
  const retry = input.clone();
  const res = await fetch(withAuth(input));
  if (res.status !== 401 || new URL(input.url).pathname.startsWith('/api/v1/auth/')) return res;
  await refreshSession();
  if (!accessToken) return res;
  return fetch(withAuth(retry));
}

/** For files and streams, which the typed client can't read. `path` is under `/api/v1`. */
export const apiFetch = (path: string) => authFetch(new Request(apiUrl(`/api/v1${path}`)));

/** For the API's signed file links, which need no token. */
export const urlFetch = (url: string) => fetch(url, { credentials: 'omit' });

export const api = createApiClient({
  baseUrl: apiBase,
  fetch: authFetch,
});

/** Throws ApiError on non-2xx so TanStack Query sees a real error. */
export async function unwrap<T>(
  p: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const { data, error, response } = await p;
  if (error !== undefined || !response.ok) {
    const problem = (
      error && typeof error === 'object' ? error : { detail: response.statusText }
    ) as ApiError['problem'];
    throw new ApiError(response.status, problem);
  }
  return withFileLinks(data as T);
}
