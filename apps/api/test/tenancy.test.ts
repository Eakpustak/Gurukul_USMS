import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/modules/core-auth/index.js';
import { provisionSchool } from '../src/provision.js';
import { tenant } from '../src/platform/tenant.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  PASSWORD,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Many schools, one deployment (ADR-020): nothing of one school is visible to another. */

let t: TestApp;
let schoolB: string;
let adminA: string;
let adminB: string;
let studentA: string;

const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
  headers: Record<string, string> = {},
) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { ...bearer(token), ...headers },
    payload,
  });

/** A year, Class 8 with section A, and one admitted student, through the API. */
async function setUpSchool(token: string) {
  await api('POST', '/academic-years', token, {
    label: '2026-27',
    startDate: '2026-04-01',
    endDate: '2027-03-31',
  });
  await api('POST', '/academics/classes/quick-setup', token, {
    classes: [{ name: '8', sections: ['A'] }],
  });
  const sectionId = (await api('GET', '/academics/classes', token)).json().data[0].sections[0].id;
  const res = await api('POST', '/students', token, {
    student: {
      firstName: 'Aarav',
      lastName: 'Sharma',
      gender: 'male',
      dob: '2014-06-10',
    },
    admissionNo: 'A-1',
    guardians: [{ name: 'Rohit Sharma', phone: '+91 98765 43210', relation: 'father' }],
    enrollment: { sectionId, rollNo: 1 },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
}

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  schoolB = await provisionSchool(t.db, t.ctx.registry, { slug: 'other', name: 'Other School' });
  for (const key of ['academics', 'students']) {
    await setModule(t, key, true);
    await t.db.moduleState.update({
      where: { schoolId_key: { schoolId: schoolB, key } },
      data: { enabled: true },
    });
  }
  await t.ctx.registry.reload();
  adminA = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  const b = await createUser(t.db, 'super_admin', schoolB);
  adminB = (await login(t.app, b.email, PASSWORD, 'other')).token;
  studentA = await setUpSchool(adminA);
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('tenancy — API', () => {
  it('another school sees none of the students, and the same admission no. is free there', async () => {
    expect((await api('GET', '/students', adminB)).json().data).toHaveLength(0);
    expect((await api('GET', `/students/${studentA}`, adminB)).statusCode).toBe(404);
    expect(
      (await api('PATCH', `/students/${studentA}`, adminB, { firstName: 'X' })).statusCode,
    ).toBe(404);
    const studentB = await setUpSchool(adminB);
    expect(studentB).not.toBe(studentA);
    const listA = (await api('GET', '/students', adminA)).json().data;
    expect(listA.map((s: { id: string }) => s.id)).toEqual([studentA]);
  });

  it('search, audit and roles stay inside the school', async () => {
    const found = (await api('GET', '/search?q=Aarav', adminA)).json();
    const ids = JSON.stringify(found);
    expect(ids).toContain(studentA);
    const audit = (await api('GET', '/audit-logs?entity=student', adminB)).json();
    expect(JSON.stringify(audit)).not.toContain(studentA);
    const rolesA = (await api('GET', '/roles', adminA)).json().data;
    const rolesB = (await api('GET', '/roles', adminB)).json().data;
    const idsA = new Set(rolesA.map((r: { id: string }) => r.id));
    expect(rolesB.length).toBe(rolesA.length);
    expect(rolesB.some((r: { id: string }) => idsA.has(r.id))).toBe(false);
  });

  it('module toggles are per school', async () => {
    await t.db.moduleState.update({
      where: { schoolId_key: { schoolId: schoolB, key: 'students' } },
      data: { enabled: false },
    });
    await t.ctx.registry.reload();
    expect((await api('GET', '/students', adminB)).json().code).toBe('MODULE_DISABLED');
    expect((await api('GET', '/students', adminA)).statusCode).toBe(200);
    await t.db.moduleState.update({
      where: { schoolId_key: { schoolId: schoolB, key: 'students' } },
      data: { enabled: true },
    });
    await t.ctx.registry.reload();
  });
});

describe('tenancy — sign-in', () => {
  it('the same email is a separate account per school', async () => {
    const email = `same.${Date.now()}@test.local`;
    for (const schoolId of [t.schoolId, schoolB]) {
      const role = await t.db.role.findFirstOrThrow({ where: { schoolId, key: 'teacher' } });
      await t.db.user.create({
        data: {
          schoolId,
          email,
          name: schoolId === schoolB ? 'In B' : 'In A',
          passwordHash: await hashPassword(PASSWORD),
          roles: { create: { roleId: role.id, schoolId } },
        },
      });
    }
    expect((await login(t.app, email)).body.user.name).toBe('In A');
    expect((await login(t.app, email, PASSWORD, 'other')).body.user.name).toBe('In B');
  });

  it("refuses a token at another school's address, and unknown schools", async () => {
    const res = await api('GET', '/me', adminA, undefined, { 'x-school': 'other' });
    expect(res.statusCode).toBe(401);
    const unknown = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'x-school': 'nope' },
      payload: { email: 'x@test.local', password: PASSWORD },
    });
    expect(unknown.statusCode).toBe(401);
  });

  it('a suspended school cannot sign in or use its tokens', async () => {
    await t.db.school.update({ where: { id: schoolB }, data: { status: 'suspended' } });
    t.ctx.schools.invalidate();
    try {
      expect((await api('GET', '/me', adminB)).statusCode).toBe(401);
    } finally {
      await t.db.school.update({ where: { id: schoolB }, data: { status: 'active' } });
      t.ctx.schools.invalidate();
    }
    expect((await api('GET', '/me', adminB)).statusCode).toBe(200);
  });
});

describe('tenancy — database guarantees', () => {
  it('row-level security hides other schools, and no school means no rows', async () => {
    const inB = await tenant.run(schoolB, () =>
      t.db.student.findMany({ select: { id: true, schoolId: true } }),
    );
    expect(inB.length).toBe(1);
    expect(inB.every((s) => s.schoolId === schoolB)).toBe(true);
    const none = await tenant.enter({ schoolId: null }, () => t.db.student.count());
    expect(none).toBe(0);
    const raw = await tenant.run(
      schoolB,
      () =>
        t.db.$queryRaw<
          Array<{ n: bigint }>
        >`SELECT count(*) AS n FROM students WHERE id = ${studentA}::uuid`,
    );
    expect(Number(raw[0]!.n)).toBe(0);
  });

  it("can't write into another school or into platform tables", async () => {
    await expect(
      tenant.run(schoolB, () =>
        t.db.subject.create({ data: { schoolId: t.schoolId, code: 'HACK', name: 'Hack' } }),
      ),
    ).rejects.toThrow();
    await expect(
      tenant.run(schoolB, () =>
        t.db.student.update({ where: { id: studentA }, data: { firstName: 'X' } }),
      ),
    ).rejects.toThrow();
    await expect(
      tenant.run(schoolB, () => t.db.$executeRaw`UPDATE schools SET name = 'x'`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      tenant.run(schoolB, () => t.db.$executeRaw`DELETE FROM audit_log`),
    ).rejects.toThrow(/permission denied/);
  });

  it('inserts take the school from the context', async () => {
    const s = await tenant.run(schoolB, () =>
      t.db.subject.create({ data: { code: 'CTX', name: 'Context' } }),
    );
    expect(s.schoolId).toBe(schoolB);
    await t.db.subject.delete({ where: { id: s.id } });
  });

  it('same-tick findUnique calls from two schools are never merged', async () => {
    // Prisma batches findUnique calls made in one tick; that batch must not cross schools.
    for (let i = 0; i < 5; i++) {
      const [a, b] = await Promise.all([
        tenant.run(t.schoolId, () => t.db.student.findUnique({ where: { id: studentA } })),
        tenant.run(schoolB, () => t.db.student.findUnique({ where: { id: studentA } })),
      ]);
      expect(a?.id).toBe(studentA);
      expect(b).toBeNull();
    }
  });

  it('connections go back to the pool without a school set', async () => {
    await tenant.run(schoolB, () => t.db.student.count());
    const rows = await Promise.all(
      Array.from(
        { length: 12 },
        () =>
          t.db.$queryRaw<Array<{ role: string; school: string | null }>>`
          SELECT current_user AS role, nullif(current_setting('app.school_id', true), '') AS school`,
      ),
    );
    for (const r of rows) {
      expect(r[0]!.role).not.toBe('usms_app');
      expect(r[0]!.school).toBeNull();
    }
  });
});

describe('tenancy — schema contract', () => {
  /** Platform tables: the only ones without a school. Everything else must be isolated. */
  const PLATFORM = new Set([
    'schools',
    'permissions',
    '_prisma_migrations',
    'platform_operators',
    'platform_sessions',
    'platform_audit_log',
    'platform_services',
    'platform_app_versions',
    'platform_billing_products',
    'platform_billing_plans',
    'platform_billing_plan_addons',
    'platform_billing_settings',
    'platform_billing_invoices',
    'platform_billing_payments',
    'platform_billing_extensions',
    'platform_messaging_plans',
    'platform_messaging_credits',
    'platform_messaging_usage',
  ]);

  it('every table has school_id, row-level security and the isolation policy', async () => {
    const rows = await t.db.$queryRaw<
      Array<{ table: string; has_school: boolean; rls: boolean; policy: boolean }>
    >`
      SELECT c.relname AS table,
             EXISTS (SELECT 1 FROM pg_attribute a
                     WHERE a.attrelid = c.oid AND a.attname = 'school_id' AND a.attnotnull) AS has_school,
             c.relrowsecurity AS rls,
             EXISTS (SELECT 1 FROM pg_policy p
                     WHERE p.polrelid = c.oid AND p.polname = 'school_isolation') AS policy
      FROM pg_class c
      WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r'`;
    const missing = rows
      .filter((r) => !PLATFORM.has(r.table) && !(r.has_school && r.rls && r.policy))
      .map((r) => r.table);
    expect(missing, 'tables missing school_id / RLS / policy (ADR-020)').toEqual([]);
    expect(rows.length).toBeGreaterThan(25);
  });
});
