import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SENSITIVE_VIEWS_PER_DAY } from '../src/modules/core-audit/index.js';
import {
  allowParentPasswords,
  bearer,
  createTestApp,
  createUser,
  login,
  PASSWORD,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Alerts on unusual activity (SECURITY.md §7): who is told, when, and when not. */
let t: TestApp;
let admin: { id: string; email: string };
let principal: { id: string; email: string };
let token: string;

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';
const signIn = (email: string, password = PASSWORD, device?: string) =>
  t.app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { 'user-agent': UA },
    ...(device ? { cookies: { usms_dv: device } } : {}),
    payload: { email, password },
  });
const post = (url: string, payload?: object, method: 'POST' | 'PUT' = 'POST') =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: bearer(token),
    ...(payload ? { payload } : {}),
  });
const alerts = (type: string) =>
  t.db.notification.findMany({ where: { type }, orderBy: { createdAt: 'asc' } });

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const m of ['students', 'staff', 'health']) await setModule(t, m, true);
  // Watchers left by earlier files would be told too.
  await t.db.user.updateMany({ data: { status: 'disabled' } });
  admin = await createUser(t.db, 'super_admin');
  principal = await createUser(t.db, 'principal');
  token = (await login(t.app, admin.email)).token;
});
beforeEach(async () => {
  await t.db.notification.deleteMany();
});
afterAll(() => t.close());

describe('locked sign-ins', () => {
  it('tells the Super Admin and Principal once a day when a staff login locks', async () => {
    const u = await createUser(t.db, 'teacher');
    for (let i = 0; i < 4; i++) expect((await signIn(u.email, 'nope-nope')).statusCode).toBe(401);
    expect(await alerts('security.sign-in.locked')).toHaveLength(0);
    await signIn(u.email, 'nope-nope');
    const told = await alerts('security.sign-in.locked');
    expect(told.map((n) => n.userId).sort()).toEqual([admin.id, principal.id].sort());
    expect(told[0]!.link).toBe('/audit');

    await t.db.user.update({ where: { id: u.id }, data: { lockedUntil: null } });
    for (let i = 0; i < 5; i++) await signIn(u.email, 'nope-nope');
    expect(await t.db.auditLog.count({ where: { action: 'auth.locked', entityId: u.id } })).toBe(2);
    expect(await alerts('security.sign-in.locked')).toHaveLength(2);
  });

  it('records a parent’s lock without telling the school', async () => {
    await allowParentPasswords(t);
    const p = await createUser(t.db, 'parent');
    for (let i = 0; i < 5; i++) await signIn(p.email, 'nope-nope');
    expect(await t.db.auditLog.count({ where: { action: 'auth.locked', entityId: p.id } })).toBe(1);
    expect(await alerts('security.sign-in.locked')).toHaveLength(0);
  });
});

describe('new devices', () => {
  it('tells only the person, and not for their first or a known browser', async () => {
    const u = await createUser(t.db, 'teacher');
    const first = await signIn(u.email);
    const device = first.cookies.find((c) => c.name === 'usms_dv')!;
    expect(device).toMatchObject({ httpOnly: true, path: '/api/v1/auth' });
    expect((await signIn(u.email, PASSWORD, device.value)).statusCode).toBe(200);
    expect(await alerts('security.sign-in.new-device')).toHaveLength(0);

    expect((await signIn(u.email)).statusCode).toBe(200);
    const told = await alerts('security.sign-in.new-device');
    expect(told.map((n) => n.userId)).toEqual([u.id]);
    expect(told[0]!.body).toContain('Chrome on Windows');
    // Only a hash of the cookie is stored.
    const rows = await t.db.authDevice.findMany({ where: { userId: u.id } });
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.tokenHash)).not.toContain(device.value);
  });
});

describe('sensitive records', () => {
  it('tells the school once when one person opens very many in a day', async () => {
    const nurse = await createUser(t.db, 'school_nurse');
    const nurseToken = (await login(t.app, nurse.email)).token;
    const open = () =>
      t.app.inject({ method: 'GET', url: '/api/v1/health/visits', headers: bearer(nurseToken) });
    await t.db.auditLog.createMany({
      data: Array.from({ length: SENSITIVE_VIEWS_PER_DAY - 2 }, () => ({
        schoolId: t.schoolId,
        actorId: nurse.id,
        action: 'health.profile.view',
        entity: 'health_profile',
      })),
    });
    const res = await open();
    expect(res.statusCode, res.body).toBe(200);
    expect(await alerts('security.sensitive-views')).toHaveLength(0);
    await open();
    expect(await alerts('security.sensitive-views')).toHaveLength(2);
    await open();
    expect(await alerts('security.sensitive-views')).toHaveLength(2);
  });
});

describe('role and access changes', () => {
  it('tells them about a powerful role and a changed role, not an ordinary one', async () => {
    const s = await post('/staff', { firstName: 'Lata', gender: 'female', designation: 'Clerk' });
    const id = s.json().id;
    const grant = await post(`/staff/${id}/access`, {
      email: 'lata@alerts.test',
      roles: ['teacher'],
    });
    expect(grant.statusCode, grant.body).toBeLessThan(300);
    expect(await alerts('security.role.granted')).toHaveLength(0);

    const url = `/staff/${id}/access/roles`;
    const up = await post(url, { roles: ['teacher', 'accountant'] }, 'PUT');
    expect(up.statusCode, up.body).toBe(200);
    const told = await alerts('security.role.granted');
    expect(told).toHaveLength(2);
    expect(told[0]!.title).toMatch(/^Lata is now Accountant/);
    await post(url, { roles: ['accountant'] }, 'PUT');
    expect(await alerts('security.role.granted')).toHaveLength(2);

    const role = await t.db.role.findFirstOrThrow({
      where: { schoolId: t.schoolId, key: 'teacher' },
      include: { permissions: true },
    });
    const same = role.permissions.map((g) => ({ permission: g.permissionKey, scope: g.scope }));
    const changed = await post(`/roles/${role.id}/permissions`, { grants: same }, 'PUT');
    expect(changed.statusCode, changed.body).toBe(200);
    expect(await alerts('security.role.changed')).toHaveLength(2);
  });
});
