import type { MobileSignInResult, MobileToken, SignInResult } from '@usms/shared';
import { readJson } from './api-error';
import { postJson, type SessionTransport } from './session';

/** The phone's own secure storage (Keystore on Android). Never localStorage. */
export interface SecureStore {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
}

const SCHOOL = 'school';
const SESSION = 'session';
const DEVICE = 'device';
/** One value, so the pair is saved or not saved as a whole. */
interface Saved {
  token: string;
  /** Sent, but not answered yet: ask again with exactly this one. */
  next?: string;
}

/** 32 random bytes as base64url, as the API expects. */
function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Sign-in for the phone app (docs/mobile-api.md): tokens in the body, the school on every request,
 * never a cookie. The next refresh token is saved before it is asked for, so a lost answer or a
 * closed app is picked up where it was instead of looking like a stolen token.
 */
export async function createAppSession(store: SecureStore) {
  let school = await store.get(SCHOOL);

  // One at a time: a refresh still on its way must not bring back a session just signed out.
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const p = last.then(job, job);
    last = p.catch(() => undefined);
    return p;
  };
  const post = (path: string, body: object) =>
    postJson(`/api/v1/auth/mobile/${path}`, body, {
      credentials: 'omit',
      headers: school ? { 'x-school': school } : {},
    });
  const saved = async (): Promise<Saved | null> => {
    try {
      const s = JSON.parse((await store.get(SESSION)) ?? 'null') as Saved | null;
      return typeof s?.token === 'string' ? s : null;
    } catch {
      return null;
    }
  };
  const save = (s: Saved) => store.set(SESSION, JSON.stringify(s));

  /** Forgets the session first; telling the server may fail without a connection. */
  const end = async () => {
    const s = await saved();
    await store.remove(SESSION);
    if (s) await post('logout', { refreshToken: s.token }).catch(() => undefined);
  };

  const transport: SessionTransport = {
    certain: true,
    prepare(req) {
      const r = new Request(req, { credentials: 'omit' });
      if (school) r.headers.set('x-school', school);
      return r;
    },
    signIn: (kind, body) =>
      inTurn(async (): Promise<SignInResult> => {
        const deviceToken = (await store.get(DEVICE)) ?? undefined;
        const res = await readJson<MobileSignInResult>(await post(kind, { ...body, deviceToken }));
        if ('challenge' in res) return res;
        await store.set(DEVICE, res.deviceToken);
        await save({ token: res.refreshToken });
        // The refresh token stays here: the rest of the app has no use for it.
        return { accessToken: res.accessToken, expiresIn: res.expiresIn, user: res.user };
      }),
    refresh: () =>
      inTurn(async () => {
        const s = await saved();
        if (!s) return null;
        const next = s.next ?? newToken();
        if (!s.next) await save({ token: s.token, next });
        const res = await post('refresh', { refreshToken: s.token, nextToken: next });
        if (res.status === 401) {
          await store.remove(SESSION);
          return null;
        }
        // A busy server or a paused connection doesn't sign anyone out.
        const r = await readJson<MobileToken>(res);
        await save({ token: next });
        return { accessToken: r.accessToken, expiresIn: r.expiresIn, user: r.user };
      }),
    signOut: () => inTurn(end),
  };

  return {
    transport,
    school: () => school,
    /** Another school means another login: the session here ends first. */
    chooseSchool: (slug: string | null) =>
      inTurn(async () => {
        if (slug === school) return;
        await end();
        school = slug;
        if (slug) await store.set(SCHOOL, slug);
        else await store.remove(SCHOOL);
      }),
  };
}
