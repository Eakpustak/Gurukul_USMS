import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withFileLinks } from './address';
import { createAppSession, type SecureStore } from './app-session';
import { cookieSession } from './session';

const user = { id: 'u1', name: 'Asha' };
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

function memoryStore() {
  const data = new Map<string, string>();
  const store: SecureStore = {
    get: async (k) => data.get(k) ?? null,
    set: async (k, v) => void data.set(k, v),
    remove: async (k) => void data.delete(k),
  };
  return { data, store, session: () => JSON.parse(data.get('session') ?? 'null') };
}

interface Call {
  url: string;
  init: RequestInit;
  body: Record<string, string>;
  school: string | undefined;
}
let calls: Call[];
let answer: (c: Call) => Response | Promise<Response>;
const json = (body: object, status = 200) => Response.json(body, { status });

beforeEach(() => {
  calls = [];
  localStorage.clear();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const c: Call = {
      url,
      init,
      body: JSON.parse((init.body as string) ?? '{}'),
      school: (init.headers as Record<string, string>)['x-school'],
    };
    calls.push(c);
    return answer(c);
  });
});
afterEach(() => vi.unstubAllGlobals());

const signedIn = (refreshToken = 'r'.repeat(43)) =>
  json({
    accessToken: 'a1',
    expiresIn: 900,
    user,
    refreshToken,
    refreshExpiresAt: '2027-01-01T00:00:00Z',
    deviceToken: 'd'.repeat(43),
  });
const refreshed = () =>
  json({ accessToken: 'a2', expiresIn: 900, user, refreshToken: 'x', refreshExpiresAt: '' });

async function appSignedIn() {
  const m = memoryStore();
  const app = await createAppSession(m.store);
  await app.chooseSchool('dps');
  answer = () => signedIn();
  await app.transport.signIn('login', { email: 'a@b.in', password: 'p' });
  calls = [];
  return { ...m, app };
}

describe('the website', () => {
  it('signs in, refreshes and signs out with the cookie, at the same address', async () => {
    answer = () => json({ accessToken: 'a', expiresIn: 1, user });
    await cookieSession.signIn('login', { email: 'a@b.in', password: 'p' });
    expect(await cookieSession.refresh()).toMatchObject({ accessToken: 'a' });
    await cookieSession.signOut();
    expect(calls.map((c) => c.url)).toEqual([
      '/api/v1/auth/login',
      '/api/v1/auth/refresh',
      '/api/v1/auth/logout',
    ]);
    for (const c of calls) {
      expect(c.init.credentials).toBe('include');
      expect(c.school).toBeUndefined();
    }
    answer = () => json({}, 401);
    expect(await cookieSession.refresh()).toBeNull();
  });

  it('passes on what the server says when a sign-in fails', async () => {
    answer = () =>
      json({ code: 'UNAUTHENTICATED', detail: 'Email or password is incorrect.' }, 401);
    await expect(
      cookieSession.signIn('login', { email: 'a@b.in', password: 'p' }),
    ).rejects.toMatchObject({ status: 401, message: 'Email or password is incorrect.' });
  });
});

describe('the phone app', () => {
  it('keeps the tokens in secure storage only, and says which school', async () => {
    const { data, session } = await appSignedIn();
    expect(session()).toEqual({ token: 'r'.repeat(43) });
    expect(data.get('device')).toBe('d'.repeat(43));
    expect(localStorage).toHaveLength(0);
  });

  it('never hands the refresh token to the rest of the app', async () => {
    const { app } = await appSignedIn();
    answer = () => signedIn();
    const res = await app.transport.signIn('login', { email: 'a@b.in', password: 'p' });
    expect(JSON.stringify(res)).not.toContain('r'.repeat(43));
    expect(calls[0]).toMatchObject({ school: 'dps', body: { deviceToken: 'd'.repeat(43) } });
    expect(calls[0]!.init.credentials).toBe('omit');
  });

  it('keeps nothing while an authenticator code is still needed', async () => {
    const m = memoryStore();
    const app = await createAppSession(m.store);
    answer = () => json({ twoStepNeeded: true, challenge: 'c' });
    expect(await app.transport.signIn('login', { email: 'a@b.in', password: 'p' })).toHaveProperty(
      'challenge',
    );
    expect(m.session()).toBeNull();
  });

  it('puts the school on every request, without cookies', async () => {
    const { app } = await appSignedIn();
    const req = app.transport.prepare(
      new Request('https://api.test/x', { method: 'POST', body: '{}', credentials: 'include' }),
    );
    expect(req.headers.get('x-school')).toBe('dps');
    expect(req.credentials).toBe('omit');
    expect(await req.text()).toBe('{}');
  });

  it('saves the next token before asking, and repeats the same pair after a lost answer', async () => {
    const { app, session, store } = await appSignedIn();
    let savedWhenAsked: unknown;
    answer = () => {
      savedWhenAsked = session();
      throw new TypeError('Failed to fetch');
    };
    await expect(app.transport.refresh()).rejects.toThrow('Failed to fetch');
    const first = calls[0]!.body;
    expect(first.nextToken).toMatch(TOKEN);
    expect(savedWhenAsked).toEqual({ token: first.refreshToken, next: first.nextToken });

    // The app was closed in between: a new start reads the same storage.
    const again = await createAppSession(store);
    answer = refreshed;
    expect(await again.transport.refresh()).toMatchObject({ accessToken: 'a2' });
    expect(calls[1]!.body).toEqual(first);
    expect(calls[1]!.school).toBe('dps');
    expect(session()).toEqual({ token: first.nextToken });

    await again.transport.refresh();
    expect(calls[2]!.body.refreshToken).toBe(first.nextToken);
    expect(calls[2]!.body.nextToken).not.toBe(first.nextToken);
  });

  it('a busy server doesn’t sign anyone out; a refused token does', async () => {
    const { app, session } = await appSignedIn();
    answer = () => json({ detail: 'Busy' }, 503);
    await expect(app.transport.refresh()).rejects.toThrow('Busy');
    expect(session()).not.toBeNull();
    answer = () => json({}, 401);
    expect(await app.transport.refresh()).toBeNull();
    expect(session()).toBeNull();
    calls = [];
    expect(await app.transport.refresh()).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('a refresh on its way can’t bring back a session that was signed out', async () => {
    const { app, session } = await appSignedIn();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    answer = async (c) => {
      if (c.url.endsWith('/refresh')) await gate;
      return c.url.endsWith('/refresh') ? refreshed() : json({ ok: true });
    };
    const refresh = app.transport.refresh();
    const out = app.transport.signOut();
    release();
    await Promise.all([refresh, out]);
    expect(session()).toBeNull();
    // What the server ended is the newest token, not the one it had replaced.
    expect(calls[1]!.body.refreshToken).toBe(calls[0]!.body.nextToken);
  });

  it('signs out on the phone even without a connection', async () => {
    const { app, session, data } = await appSignedIn();
    answer = () => {
      throw new TypeError('Failed to fetch');
    };
    await app.transport.signOut();
    expect(session()).toBeNull();
    expect(data.has('device')).toBe(true);
  });

  it('another school ends the session at the old one first', async () => {
    const { app, session, data } = await appSignedIn();
    answer = () => json({ ok: true });
    await app.chooseSchool('dps');
    expect(calls).toHaveLength(0);
    await app.chooseSchool('other');
    expect(calls[0]).toMatchObject({ url: '/api/v1/auth/mobile/logout', school: 'dps' });
    expect(session()).toBeNull();
    expect(app.school()).toBe('other');
    expect(data.get('school')).toBe('other');
  });
});

describe('links to files', () => {
  const data = {
    photoUrl: '/api/v1/files/1?s=2&sig=x',
    list: [{ url: '/api/v1/files/3' }, null, 4],
    link: '/students/1',
    text: 'See /api/v1/files/3',
  };
  it('stay as they are on the website', () => {
    expect(withFileLinks(data, '')).toBe(data);
  });
  it('get the API’s address in the app, and nothing else changes', () => {
    expect(withFileLinks(data, 'https://g.test')).toEqual({
      ...data,
      photoUrl: 'https://g.test/api/v1/files/1?s=2&sig=x',
      list: [{ url: 'https://g.test/api/v1/files/3' }, null, 4],
    });
  });
});
