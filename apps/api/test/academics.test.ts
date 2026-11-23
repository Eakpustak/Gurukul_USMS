import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { standardLadder } from '@usms/shared';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
  allowParentPasswords,
} from './helpers.js';

let t: TestApp;
let admin: string;
let teacher: string;
let parent: string;
let yearId: string;

beforeAll(async () => {
  t = await createTestApp();
  await setModule(t, 'academics', true);
  // Classes hang off years; start this file from a clean year table (per-run schema).
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
  await allowParentPasswords(t);
  parent = (await login(t.app, (await createUser(t.db, 'parent')).email)).token;
});
afterAll(() => t.close());

const call = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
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
      orderBy: { at: 'desc' }, // the audit log is append-only and shared by all test files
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

describe('academics — subjects', () => {
  type Subj = { id: string; code: string; name: string; classCount: number };
  type ClsS = Cls & {
    stream: string | null;
    subjects: Array<{ code: string; isOptional: boolean }>;
  };
  const classes = async () => (await list()).data as ClsS[];
  const subjects = async () => (await call('GET', '/subjects', admin)).json().data as Subj[];

  it('applies the CBSE starter by stage and stream', async () => {
    const res = await call('POST', '/subjects/starter', admin, { board: 'cbse' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.subjectsCreated).toBeGreaterThan(20);
    expect(body.links).toBeGreaterThan(100);

    const all = await classes();
    const sci11 = all.find((c) => c.label === 'Class 11 Science')!;
    const codes = Object.fromEntries(sci11.subjects.map((s) => [s.code, s.isOptional]));
    expect(codes).toMatchObject({ ENG: false, PHY: false, CHEM: false, MATH: false, BIO: true });
    expect(codes).not.toHaveProperty('ACC');
    const nursery = all.find((c) => c.label === 'Nursery')!;
    expect(nursery.subjects.map((s) => s.code)).toContain('LIT');

    const eng = (await subjects()).find((s) => s.code === 'ENG')!;
    expect(eng.classCount).toBeGreaterThan(10);
  });

  it('applying it again adds nothing', async () => {
    const res = await call('POST', '/subjects/starter', admin, { board: 'cbse' });
    expect(res.json()).toMatchObject({ subjectsCreated: 0, links: 0 });
  });

  it('rejects a duplicate code or name', async () => {
    const dupCode = await call('POST', '/subjects', admin, { code: 'eng', name: 'Spoken English' });
    expect(dupCode.statusCode).toBe(409);
    expect(dupCode.json().detail).toBe('Code ENG is already used by English.');
    const dupName = await call('POST', '/subjects', admin, { code: 'ENG2', name: 'english' });
    expect(dupName.statusCode).toBe(409);
  });

  it('sets a class subject list (audited) and deleting a subject unlinks it', async () => {
    const add = await call('POST', '/subjects', admin, {
      code: 'yoga',
      name: 'Yoga',
      kind: 'co_scholastic',
    });
    expect(add.statusCode).toBe(201);
    expect(add.json()).toMatchObject({ code: 'YOGA', kind: 'co_scholastic', classCount: 0 });

    const c8 = (await classes()).find((c) => c.label === 'Class 8')!;
    const ids = Object.fromEntries((await subjects()).map((s) => [s.code, s.id]));
    const put = await call('PUT', `/classes/${c8.id}/subjects`, admin, {
      subjects: [
        { subjectId: ids.ENG, isOptional: false },
        { subjectId: ids.MATH },
        { subjectId: add.json().id, isOptional: true },
      ],
    });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json().subjects.map((s: { code: string }) => s.code)).toEqual([
      'ENG',
      'MATH',
      'YOGA',
    ]);
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'academics.class.subjects', entityId: c8.id },
    });
    expect((audit?.after as { subjects: string[] }).subjects).toEqual([
      'ENG',
      'MATH',
      'YOGA (optional)',
    ]);

    expect((await call('DELETE', `/subjects/${add.json().id}`, admin)).statusCode).toBe(204);
    const after = (await classes()).find((c) => c.label === 'Class 8')!;
    expect(after.subjects.map((s) => s.code)).toEqual(['ENG', 'MATH']);
  });

  it('rejects linking a subject that does not exist', async () => {
    const c8 = (await classes()).find((c) => c.label === 'Class 8')!;
    const res = await call('PUT', `/classes/${c8.id}/subjects`, admin, {
      subjects: [{ subjectId: '01890000-0000-7000-8000-000000000000' }],
    });
    expect(res.statusCode).toBe(400);
  });

  it('teacher can read subjects but not change them', async () => {
    expect((await call('GET', '/subjects', teacher)).statusCode).toBe(200);
    expect(
      (await call('POST', '/subjects', teacher, { code: 'XX', name: 'Nope' })).statusCode,
    ).toBe(403);
  });
});

describe('academics — quick setup per class', () => {
  it('creates only the chosen classes, each with its own sections', async () => {
    const res = await call('POST', '/classes/quick-setup', admin, {
      classes: [
        { name: 'Play Group', sections: [] },
        { name: '9', sections: ['A', 'B', 'C', 'D'] }, // exists already → skipped untouched
        { name: 'KG', sections: ['Rose', 'Lily'] },
      ],
      sections: ['A'],
    });
    expect(res.json()).toEqual({ created: 2, skipped: 1 });
    const all = (await list()).data as Cls[];
    const by = (l: string) => all.find((c) => c.label === l)!.sections.map((s) => s.name);
    expect(by('Play Group')).toEqual([]);
    expect(by('KG')).toEqual(['LILY', 'ROSE']);
    expect(by('Class 9')).toEqual(['A', 'B']); // unchanged
  });
});
