import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { standardLadder } from '@usms/shared';
import { bearer, createTestApp, createUser, login, setModule, type TestApp } from './helpers.js';

let t: TestApp;
let admin: string;
let teacher: string;
let parent: string;
let yearId: string;

beforeAll(async () => {
  t = await createTestApp();
  await setModule(t, 'academics', true);
  // Classes hang off years; start this file from a clean year table (per-run schema).
  await t.db.schoolClass.deleteMany();
  await t.db.academicYear.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
  parent = (await login(t.app, (await createUser(t.db, 'parent')).email)).token;
});
afterAll(() => t.close());

const call = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1/academics${url}`, headers: bearer(token), payload });

type Cls = { id: string; label: string; sections: Array<{ id: string; name: string }> };
const list = async (token = admin) => (await call('GET', '/classes', token)).json();

describe('academics — before a year exists', () => {
  it('lists nothing (not an error) and refuses to create', async () => {
    expect(await list()).toEqual({ year: null, data: [] });
    const res = await call('POST', '/classes', admin, { name: '1' });
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toContain('academic year');
  });
});

describe('academics — quick setup', () => {
  beforeAll(async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/academic-years',
      headers: bearer(admin),
      payload: { label: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31' },
    });
    yearId = res.json().id;
  });

  it('creates Nursery → 12 with streams in 11–12, sections A and B, in ladder order', async () => {
    const res = await call('POST', '/classes/quick-setup', admin, {
      classes: standardLadder({}),
      sections: ['a', 'B'],
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ created: 19, skipped: 0 });

    const body = await list();
    expect(body.year).toEqual({ id: yearId, label: '2026-27' });
    const labels = body.data.map((c: Cls) => c.label);
    expect(labels.slice(0, 4)).toEqual(['Nursery', 'LKG', 'UKG', 'Class 1']);
    expect(labels.slice(-3)).toEqual(['Class 12 Arts', 'Class 12 Commerce', 'Class 12 Science']);
    expect(body.data[0].sections.map((s: { name: string }) => s.name)).toEqual(['A', 'B']);

    const audit = await t.db.auditLog.findFirst({
      where: { action: 'academics.class.quick_setup' },
    });
    expect((audit?.after as { classes: string[] }).classes).toHaveLength(19);
  });

  it('is idempotent — running it again skips what exists', async () => {
    const res = await call('POST', '/classes/quick-setup', admin, {
      classes: standardLadder({}),
    });
    expect(res.json()).toEqual({ created: 0, skipped: 19 });
  });
});

describe('academics — classes and sections', () => {
  const find = async (label: string) =>
    ((await list()).data as Cls[]).find((c) => c.label === label)!;

  it('rejects a duplicate class, even typed differently ("class 8")', async () => {
    const res = await call('POST', '/classes', admin, { name: 'class 8' });
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toBe('Class 8 already exists this year.');
  });

  it('adds, renames and deletes a section, each audited', async () => {
    const c8 = await find('Class 8');
    const add = await call('POST', `/classes/${c8.id}/sections`, admin, {
      name: 'c',
      capacity: 40,
    });
    expect(add.statusCode).toBe(201);
    expect(add.json()).toMatchObject({ name: 'C', capacity: 40 });

    const dup = await call('POST', `/classes/${c8.id}/sections`, admin, { name: 'C' });
    expect(dup.statusCode).toBe(409);

    const ren = await call('PATCH', `/sections/${add.json().id}`, admin, { name: 'D' });
    expect(ren.json().name).toBe('D');

    expect((await call('DELETE', `/sections/${add.json().id}`, admin)).statusCode).toBe(204);
    const actions = (
      await t.db.auditLog.findMany({
        where: { entity: 'section', entityId: add.json().id },
        select: { action: true },
      })
    ).map((a) => a.action);
    expect(actions.sort()).toEqual([
      'academics.section.create',
      'academics.section.delete',
      'academics.section.update',
    ]);
  });

  it('deleting a class removes its sections', async () => {
    const ukg = await find('UKG');
    expect((await call('DELETE', `/classes/${ukg.id}`, admin)).statusCode).toBe(204);
    expect(await t.db.section.count({ where: { classId: ukg.id } })).toBe(0);
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'academics.class.delete', entityId: ukg.id },
    });
    expect((audit?.before as { label: string }).label).toBe('UKG');
  });

  it('rejects an unknown stream', async () => {
    const res = await call('POST', '/classes', admin, { name: '11', stream: 'biology' });
    expect(res.statusCode).toBe(400);
  });
});

describe('academics — permissions', () => {
  it('teacher can view classes but not change them; parent can do neither', async () => {
    expect((await call('GET', '/classes', teacher)).statusCode).toBe(200);
    const res = await call('POST', '/classes', teacher, { name: 'UKG' });
    expect(res.statusCode).toBe(403);
    expect(res.json().required).toBe('academics:class:manage');
    expect((await call('GET', '/classes', parent)).statusCode).toBe(403);
  });
});
