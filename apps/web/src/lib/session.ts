import type { GoogleSignIn, LoginBody, OtpVerify, SignInResult, TokenResponse } from '@usms/shared';
import { apiUrl } from './address';
import { readJson } from './api-error';

/** The ways a sign-in finishes, by endpoint. */
export interface SignInBodies {
  login: LoginBody;
  google: GoogleSignIn;
  'otp/verify': OtpVerify;
  'two-step': { challenge: string; code: string };
}

/**
 * How this device stays signed in. The access token is kept in memory by `api.ts` either way; what
 * differs is the refresh token: an httpOnly cookie on the website, secure storage in the phone app
 * (`app-session.ts`, ADR-030).
 */
export interface SessionTransport {
  /**
   * `refresh` answers null only when the session has really ended and throws when the server can't
   * be reached. The website's cookie can't tell the two apart.
   */
  certain?: boolean;
  /** Every API request passes through, before the access token is added. */
  prepare: (req: Request) => Request;
  signIn: <K extends keyof SignInBodies>(kind: K, body: SignInBodies[K]) => Promise<SignInResult>;
  /** A new access token, or null when nobody is signed in any more. */
  refresh: () => Promise<TokenResponse | null>;
  signOut: () => Promise<void>;
}

export const postJson = (path: string, body?: object, init: RequestInit = {}) =>
  fetch(apiUrl(path), {
    method: 'POST',
    ...init,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers as Record<string, string> | undefined),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

/** The website: the browser keeps the refresh cookie and JS never sees it. */
export const cookieSession: SessionTransport = {
  prepare: (req) => req,
  signIn: async (kind, body) =>
    readJson<SignInResult>(
      await postJson(`/api/v1/auth/${kind}`, body, { credentials: 'include' }),
    ),
  refresh: async () => {
    const res = await postJson('/api/v1/auth/refresh', undefined, { credentials: 'include' });
    return res.ok ? ((await res.json()) as TokenResponse) : null;
  },
  signOut: async () => {
    await postJson('/api/v1/auth/logout', undefined, { credentials: 'include' });
  },
};

let current: SessionTransport = cookieSession;
export const session = () => current;
/** The phone app calls this once, before anything else runs. */
export function setSession(t: SessionTransport) {
  current = t;
}
