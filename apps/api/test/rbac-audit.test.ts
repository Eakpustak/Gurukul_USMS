import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, createTestApp, createUser, login, type TestApp } from './helpers.js';

let t: TestApp;
let admin: string;
let teacher: string;
beforeAll(async () => {
  t = await createTestApp();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
});
afterAll(() => t.close());

const roleId = async (key: string) =>
  (await t.db.role.findFirstOrThrow({ where: { key, schoolId: t.schoolId } })).id;

describe('core.rbac', () => {
  it('lists the seeded system roles', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/v1/roles', headers: bearer(admin) });
    expect(res.statusCode).toBe(200);
    const keys = res.json().data.map((r: { key: string }) => r.key);
    expect(keys).toEqual(
      expect.arrayContaining(['super_admin', 'principal', 'teacher', 'parent', 'student']),
    );
  });

  it('denies a teacher by default (deny-by-default)', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/v1/roles',
      headers: bearer(teacher),
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().required).toBe('rbac:role:read');
  });

  it('granting a permission applies on the very next request and is audited', async () => {
    const id = await roleId('teacher');
    const res = await t.app.inject({
      method: 'PUT',
      url: `/api/v1/roles/${id}/permissions`,
      headers: bearer(admin),
      payload: { grants: [{ permission: 'rbac:role:read', scope: 'all' }] },
    });
    expect(res.statusCode).toBe(200);
    expect(
      (await t.app.inject({ method: 'GET', url: '/api/v1/roles', headers: bearer(teacher) }))
        .statusCode,
    ).toBe(200);
    // The newest: other test files change this role's permissions too.
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'rbac.role.permissions.update', entityId: id },
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
    });
    expect(audit?.after).toEqual([{ permission: 'rbac:role:read', scope: 'all' }]);
    // reset
    await t.app.inject({
      method: 'PUT',
      url: `/api/v1/roles/${id}/permissions`,
      headers: bearer(admin),
      payload: { grants: [] },
    });
  });

  it('rejects unknown permissions and edits to Super Admin', async () => {
    const bad = await t.app.inject({
      method: 'PUT',
      url: `/api/v1/roles/${await roleId('teacher')}/permissions`,
      headers: bearer(admin),
      payload: { grants: [{ permission: 'fees:ghost:read', scope: 'all' }] },
    });
    expect(bad.statusCode).toBe(400);
    const sa = await t.app.inject({
      method: 'PUT',
      url: `/api/v1/roles/${await roleId('super_admin')}/permissions`,
      headers: bearer(admin),
      payload: { grants: [] },
    });
    expect(sa.statusCode).toBe(409);
  });
});

describe('core.audit', () => {
  it('pages newest-first with a cursor', async () => {
    const p1 = await t.app.inject({
      method: 'GET',
      url: '/api/v1/audit-logs?limit=2',
      headers: bearer(admin),
    });
    expect(p1.statusCode).toBe(200);
    const body = p1.json();
    expect(body.data).toHaveLength(2);
    expect(body.page.hasMore).toBe(true);
    const p2 = await t.app.inject({
      method: 'GET',
      url: `/api/v1/audit-logs?limit=2&cursor=${body.page.nextCursor}`,
      headers: bearer(admin),
    });
    expect(p2.json().data[0].id).not.toBe(body.data[0].id);
    expect(new Date(p2.json().data[0].at) <= new Date(body.data[1].at)).toBe(true);
  });

  it('shows only who opened sensitive records when asked', async () => {
    const actions = [
      'health.profile.view',
      'privacy.copy.view',
      'payroll.run.bank_file',
      'students.student.update',
    ];
    for (const action of actions)
      await t.db.auditLog.create({ data: { schoolId: t.schoolId, action, entity: 'test_opened' } });
    const list = async (query: string) =>
      (
        await t.app.inject({
          method: 'GET',
          url: `/api/v1/audit-logs?entity=test_opened${query}`,
          headers: bearer(admin),
        })
      )
        .json()
        .data.map((r: { action: string }) => r.action)
        .sort();
    expect(await list('')).toHaveLength(4);
    expect(await list('&opened=true')).toEqual([
      'health.profile.view',
      'payroll.run.bank_file',
      'privacy.copy.view',
    ]);
    expect(await list('&opened=true&action=health')).toEqual(['health.profile.view']);
  });

  it('is append-only at the database level', async () => {
    const row = await t.db.auditLog.findFirstOrThrow();
    await expect(
      t.db.auditLog.update({ where: { id: row.id }, data: { action: 'tampered' } }),
    ).rejects.toThrow();
    await expect(t.db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow();
  });
});

describe('platform', () => {
  it('health and ready', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/health' })).json().status).toBe('ok');
    expect((await t.app.inject({ method: 'GET', url: '/ready' })).json()).toEqual({
      status: 'ready',
      checks: { db: 'ok' },
    });
  });
  it('unknown routes return problem+json 404 with a request id', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/v1/nope',
      headers: { 'x-request-id': 'test-req-12345' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND', requestId: 'test-req-12345' });
    expect(res.headers['x-request-id']).toBe('test-req-12345');
  });
});
