import { importPKCS8, SignJWT } from 'jose';

/**
 * Firebase Cloud Messaging, HTTP v1. Three calls, so no SDK. The addresses are fixed here: the
 * ones in an operator's key file are never used.
 */
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TIMEOUT_MS = 10_000;

export interface FirebaseAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  /** Changes when the operator saves another key. */
  version: string;
}
export interface PushContent {
  title: string;
  body: string;
  /** The notification's id: the app asks for the rest after the tap. */
  id: string;
  school: string;
}
/** gone: the phone no longer has the app. later: try again. refused: our own mistake, don't. */
export type PushResult = 'sent' | 'gone' | 'later' | 'refused';

let access: { version: string; token: string; until: number } | null = null;

async function accessToken(a: FirebaseAccount): Promise<string> {
  if (access?.version === a.version && access.until > Date.now()) return access.token;
  const key = await importPKCS8(a.privateKey, 'RS256');
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(a.clientEmail)
    .setAudience(TOKEN_URL)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Google refused the key (${res.status})`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  access = {
    version: a.version,
    token: body.access_token,
    until: Date.now() + (body.expires_in - 300) * 1000,
  };
  return access.token;
}

const post = async (a: FirebaseAccount, body: object) =>
  fetch(`https://fcm.googleapis.com/v1/projects/${a.projectId}/messages:send`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${await accessToken(a)}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

interface FcmError {
  error?: {
    details?: Array<{ errorCode?: string; fieldViolations?: Array<{ field?: string }> }>;
  };
}

export async function sendPush(
  a: FirebaseAccount,
  token: string,
  c: PushContent,
): Promise<PushResult> {
  const res = await post(a, {
    message: {
      token,
      notification: { title: c.title, body: c.body },
      data: { n: c.id, s: c.school },
      android: {
        priority: 'HIGH',
        ttl: '86400s',
        // The same tag replaces: a repeat after a lost answer doesn't show twice.
        notification: { tag: c.id, channel_id: 'updates', visibility: 'PRIVATE' },
      },
    },
  });
  if (res.ok) return 'sent';
  const details = ((await res.json().catch(() => null)) as FcmError | null)?.error?.details ?? [];
  const code = details.find((d) => d.errorCode)?.errorCode;
  const badToken = details.some((d) => d.fieldViolations?.some((f) => f.field === 'message.token'));
  if (code === 'UNREGISTERED' || code === 'SENDER_ID_MISMATCH' || badToken) return 'gone';
  if (res.status === 401) access = null;
  if (res.status === 400) return 'refused';
  return 'later';
}

/** Asks Firebase to check a message without sending it: the key works and messaging is on. */
export async function checkFirebase(a: FirebaseAccount): Promise<void> {
  const res = await post(a, {
    validate_only: true,
    message: { topic: 'check', notification: { title: 'Check' } },
  });
  if (!res.ok) throw new Error(`Firebase answered ${res.status}`);
}
