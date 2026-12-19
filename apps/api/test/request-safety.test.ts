import { afterAll, beforeAll, expect, it } from 'vitest';
import { bearer, createTestApp, createUser, login, type TestApp } from './helpers.js';

/** Found in the security review of 2026-12-19 (docs/mobile-security.md). */
let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t?.close());

it('a caller can’t choose the address its limits are counted on', async () => {
  const u = await createUser(t.db, 'teacher');
  const { token } = await login(t.app, u.email);
  const from = async (forwarded: string) => {
    await t.app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: { ...bearer(token), 'x-forwarded-for': forwarded },
      remoteAddress: '172.18.0.5',
      payload: { theme: 'dark' },
    });
    const row = await t.db.auditLog.findFirstOrThrow({
      where: { actorId: u.id },
      orderBy: { at: 'desc' },
    });
    return row.ip;
  };
  expect(await from('203.0.113.9')).toBe('203.0.113.9');
  // What our proxies add comes last; anything before it was typed by the caller.
  expect(await from('1.2.3.4, 203.0.113.9')).toBe('203.0.113.9');
  expect(await from('1.2.3.4, 203.0.113.9, 172.18.0.1')).toBe('203.0.113.9');
});

it('answers aren’t kept on the phone or computer unless a route says so', async () => {
  const { token } = await login(t.app, (await createUser(t.db, 'teacher')).email);
  const get = (url: string) => t.app.inject({ url: `/api/v1${url}`, headers: bearer(token) });
  expect((await get('/me')).headers['cache-control']).toBe('no-store');
  expect((await get('/no-such-page')).headers['cache-control']).toBe('no-store');
});
