import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/**
 * Phase 1 exit check: "every change audited". Each write the other suites don't reach is made
 * here with a known request id, and must leave an audit entry carrying that id.
 * (Run the whole suite with AUDIT_COVERAGE=<file> to list every write and whether it audited.)
 */
let t: TestApp;
let admin: string;
let sectionId: string;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** Makes the request and returns the audit actions recorded for it. */
const write = async (
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  payload?: object,
) => {
  const id = randomUUID();
  const res = await t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { ...bearer(admin), 'x-request-id': id },
    payload,
  });
  expect(res.statusCode, `${method} ${url}: ${res.body}`).toBeLessThan(300);
  const actions = (await t.db.auditLog.findMany({ where: { requestId: id } })).map((a) => a.action);
  return { body: res.json(), actions };
};

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'data-tools']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  await write('POST', '/academic-years', {
    label: '2026-27',
    startDate: '2026-04-01',
    endDate: '2027-03-31',
  });
});
afterAll(() => t.close());

describe('every change is audited', () => {
  it('classes and subjects: create and edit', async () => {
    const cls = await write('POST', '/academics/classes', { name: '6' });
    expect(cls.actions).toHaveLength(1);
    sectionId = (await write('POST', `/academics/classes/${cls.body.id}/sections`, { name: 'A' }))
      .body.id;
    expect(
      (await write('PATCH', `/academics/classes/${cls.body.id}`, { name: '6X' })).actions,
    ).toHaveLength(1);

    const sub = await write('POST', '/academics/subjects', { code: 'SCI', name: 'Science' });
    expect(sub.actions).toHaveLength(1);
    expect(
      (await write('PATCH', `/academics/subjects/${sub.body.id}`, { name: 'General Science' }))
        .actions,
    ).toHaveLength(1);
  });

  it('removing a student photo', async () => {
    const s = await write('POST', '/students', {
      student: { firstName: 'Ira', gender: 'female', dob: '2015-01-01' },
      guardians: [{ name: 'Parent', phone: '9000033333', relation: 'mother' }],
      enrollment: { sectionId },
    });
    await write('PUT', `/students/${s.body.id}/photo`, {
      fileName: 'ira.png',
      file: PNG.toString('base64'),
    });
    expect((await write('DELETE', `/students/${s.body.id}/photo`)).actions).toHaveLength(1);
  });

  it('switching off a staff login', async () => {
    const s = await write('POST', '/staff', {
      firstName: 'Lata',
      gender: 'female',
      designation: 'PRT',
    });
    await write('POST', `/staff/${s.body.id}/access`, {
      email: 'lata@school.test',
      roles: ['teacher'],
    });
    expect((await write('POST', `/staff/${s.body.id}/access/revoke`)).actions).toHaveLength(1);
  });

  it('checking and cancelling an import (uploaded rows hold personal data)', async () => {
    const file = Buffer.from(
      'Employee Code,First Name,Gender,Designation\nE-1,Om,M,Peon\n',
    ).toString('base64');
    const job = await write('POST', '/data/imports', {
      entity: 'staff',
      fileName: 'staff.csv',
      file,
      onDuplicate: 'skip',
    });
    expect(job.actions).toEqual(['data-tools.import.check']);
    const entry = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'data-tools.import.check', entityId: job.body.id },
    });
    expect(JSON.stringify(entry.after)).not.toContain('Om'); // counts, never row values
    expect((await write('POST', `/data/imports/${job.body.id}/cancel`)).actions).toEqual([
      'data-tools.import.cancel',
    ]);
  });
});
