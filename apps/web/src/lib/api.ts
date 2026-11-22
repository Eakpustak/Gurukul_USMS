import { createApiClient } from '@usms/api-client';
import type { Problem, TokenResponse } from '@usms/shared';

/**
 * Access token lives in memory only (never localStorage). The refresh token is an
 * httpOnly cookie the browser sends to /api/v1/auth/* — JS never sees it.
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

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Partial<Problem> & Record<string, unknown>,
  ) {
    super(problem.detail ?? problem.title ?? `Request failed (${status})`);
    this.name = 'ApiError';
  }
  get code() {
    return this.problem.code;
  }
  get requestId() {
    return this.problem.requestId;
  }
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
  const res = await fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include' });
  if (!res.ok) return null;
  const body = (await res.json()) as TokenResponse;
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

async function authFetch(input: Request): Promise<Response> {
  const retry = input.clone();
  const withAuth = (req: Request) => {
    if (accessToken) req.headers.set('Authorization', `Bearer ${accessToken}`);
    return req;
  };
  const res = await fetch(withAuth(input));
  if (res.status !== 401 || new URL(input.url).pathname.startsWith('/api/v1/auth/')) return res;
  await refreshSession();
  if (!accessToken) return res;
  return fetch(withAuth(retry));
}

export const api = createApiClient({
  baseUrl: import.meta.env.VITE_API_URL ?? '',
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
  return data as T;
}
