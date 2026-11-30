import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { googleKeys } from '../src/modules/core-auth/services/google.js';
import { hashPassword } from '../src/modules/core-auth/index.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  TEST_GOOGLE_CLIENT_ID,
  TEST_SCHOOL,
  type TestApp,
} from './helpers.js';

/**
 * Google sign-in for staff and parents, and password sign-in with a mobile number
 * (docs/modules/core-auth.md §parent sign-in, §Google).
 */
let t: TestApp;
let admin: string;
let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
const realKeys = googleKeys.get;

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: token ? bearer(token) : {},
    payload,
  });

/** A Google-style ID token signed with the test key. */
const googleToken = (claims: Record<string, unknown>, opts: { aud?: string; iss?: string } = {}) =>
  new SignJWT({ email_verified: true, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setIssuer(opts.iss ?? 'https://accounts.google.com')
    .setAudience(opts.aud ?? TEST_GOOGLE_CLIENT_ID)
    .setSubject('1234567890')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);

const setSignIn = (body: object) => api('PUT', '/settings/sign-in', admin, body);

/** A fresh 10-digit mobile per call (the test database is shared across runs). */
let seq = 0;
const freshPhone = () => `7${String(Date.now()).slice(-7)}${String(++seq).padStart(2, '0')}`;

async function parentLogin(phone: string, email: string | null, password?: string) {
  const school = (await t.db.school.findFirstOrThrow({ where: { slug: TEST_SCHOOL } })).id;
  const role = await t.db.role.findFirstOrThrow({ where: { key: 'parent', schoolId: school } });
  return t.db.user.create({
    data: {
      schoolId: school,
      name: 'Test parent',
      phone,
      email,
      passwordHash: password ? await hashPassword(password) : null,
      mustChangePassword: Boolean(password),
      roles: { create: { roleId: role.id, schoolId: school } },
    },
  });
}

beforeAll(async () => {
  t = await createTestApp();
  await t.db.authSettings.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
  googleKeys.get = createLocalJWKSet({ keys: [jwk] });
});
afterAll(async () => {
  googleKeys.get = realKeys;
  await t.db.authSettings.deleteMany();
  await t.close();
});
beforeEach(async () => {
  await t.db.authSettings.deleteMany();
});

describe('Google sign-in', () => {
  it('is off until the school switches it on; only then the sign-in page offers it', async () => {
    expect((await api('GET', '/auth/methods')).json().google).toBeNull();
    const settings = await api('GET', '/settings/sign-in', admin);
    expect(settings.json()).toEqual({
      parentMethods: ['phone_otp'],
      google: false,
      googleAvailable: true,
    });
    const staff = await createUser(t.db, 'teacher');
    const off = await api('POST', '/auth/google', undefined, {
      credential: await googleToken({ email: staff.email }),
    });
    expect(off.statusCode).toBe(503);

    const on = await setSignIn({ parentMethods: ['phone_otp'], google: true });
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json().google).toBe(true);
    expect((await api('GET', '/auth/methods')).json().google).toEqual({
      clientId: TEST_GOOGLE_CLIENT_ID,
    });
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'auth.sign-in.update' },
      orderBy: { at: 'desc' },
    });
    expect(audit.after).toEqual({ parentMethods: ['phone_otp'], google: true });
  });

  it('staff and parents sign in with the Google account of their login email', async () => {
    await setSignIn({ parentMethods: ['phone_otp'], google: true });
    const staff = await createUser(t.db, 'teacher');
    const res = await api('POST', '/auth/google', undefined, {
      credential: await googleToken({ email: staff.email.toUpperCase() }),
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().user.id).toBe(staff.id);
    expect(res.cookies.find((c) => c.name === 'usms_rt')).toBeDefined();
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'auth.login', actorId: staff.id },
      orderBy: { at: 'desc' },
    });
    expect(audit.after).toEqual({ method: 'google' });

    // A parent works too, even at a school whose parents otherwise use codes only.
    const parent = await parentLogin(freshPhone(), `meena.${Date.now()}@example.in`);
    const p = await api('POST', '/auth/google', undefined, {
      credential: await googleToken({ email: parent.email }),
    });
    expect(p.statusCode, p.body).toBe(200);
    expect(p.json().user.roles).toEqual(['parent']);
  });

  it('a first Google sign-in retires an unused temporary password', async () => {
    await setSignIn({ parentMethods: ['email_password'], google: true });
    const email = `ravi.${Date.now()}@example.in`;
    const parent = await parentLogin(freshPhone(), email, 'temp-pass-1234');
    const res = await api('POST', '/auth/google', undefined, {
      credential: await googleToken({ email }),
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().user.mustChangePassword).toBe(false);
    const row = await t.db.user.findUniqueOrThrow({ where: { id: parent.id } });
    expect(row.passwordHash).toBeNull();
    expect(
      (await api('POST', '/auth/login', undefined, { email, password: 'temp-pass-1234' }))
        .statusCode,
    ).toBe(401);
  });

  it('refuses unknown emails, unverified emails, disabled logins and foreign tokens', async () => {
    await setSignIn({ parentMethods: ['phone_otp'], google: true });
    const tryToken = async (credential: string) =>
      (await api('POST', '/auth/google', undefined, { credential })).statusCode;

    expect(await tryToken(await googleToken({ email: 'nobody@example.in' }))).toBe(401);
    const staff = await createUser(t.db, 'teacher');
    expect(await tryToken(await googleToken({ email: staff.email, email_verified: false }))).toBe(
      401,
    );
    expect(await tryToken(await googleToken({ email: staff.email }, { aud: 'someone-else' }))).toBe(
      401,
    );
    expect(
      await tryToken(await googleToken({ email: staff.email }, { iss: 'https://evil.example' })),
    ).toBe(401);
    // Signed by a key that isn't Google's.
    const stranger = await generateKeyPair('RS256');
    const forged = await new SignJWT({ email: staff.email, email_verified: true })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer('https://accounts.google.com')
      .setAudience(TEST_GOOGLE_CLIENT_ID)
      .setSubject('1')
      .setExpirationTime('5m')
      .sign(stranger.privateKey);
    expect(await tryToken(forged)).toBe(401);

    await t.db.user.update({ where: { id: staff.id }, data: { status: 'disabled' } });
    expect(await tryToken(await googleToken({ email: staff.email }))).toBe(401);
  });
});

describe('password sign-in with a mobile number', () => {
  it('parents use their mobile or email with the password; staff cannot use a mobile', async () => {
    await setSignIn({ parentMethods: ['email_password'] });
    const email = `asha.${Date.now()}@example.in`;
    const phone = freshPhone();
    await parentLogin(phone, email, 'parent-pass-1234');
    const byPhone = await api('POST', '/auth/login', undefined, {
      phone: `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`,
      password: 'parent-pass-1234',
    });
    expect(byPhone.statusCode, byPhone.body).toBe(200);
    expect(byPhone.json().user.roles).toEqual(['parent']);
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'auth.login', actorId: byPhone.json().user.id },
      orderBy: { at: 'desc' },
    });
    expect(audit.after).toEqual({ method: 'phone_password' });
    await login(t.app, email, 'parent-pass-1234');

    expect(
      (await api('POST', '/auth/login', undefined, { phone, password: 'wrong' })).statusCode,
    ).toBe(401);
    expect(
      (
        await api('POST', '/auth/login', undefined, {
          phone,
          email,
          password: 'parent-pass-1234',
        })
      ).statusCode,
    ).toBe(400);

    // A staff member with a phone on their login still signs in by email only.
    const staff = await createUser(t.db, 'teacher');
    const staffPhone = freshPhone();
    await t.db.user.update({ where: { id: staff.id }, data: { phone: staffPhone } });
    expect(
      (await api('POST', '/auth/login', undefined, { phone: staffPhone, password: 'x' }))
        .statusCode,
    ).toBe(401);
  });

  it('off when the school has no password sign-in for parents', async () => {
    await setSignIn({ parentMethods: ['phone_otp'] });
    const phone = freshPhone();
    await parentLogin(phone, null, 'parent-pass-5678');
    const res = await api('POST', '/auth/login', undefined, {
      phone,
      password: 'parent-pass-5678',
    });
    expect(res.statusCode).toBe(401);
  });
});
