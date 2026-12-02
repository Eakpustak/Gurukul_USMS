import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GRADE_PRESETS, todayIst } from '@usms/shared';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Exams slice 4: grade scales and the pass rule (docs/modules/exams.md §13 (5)–(6)). */
let t: TestApp;
let admin: string;
let office: string;
let teacher: string;
let acc: string;
const api = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const eight = GRADE_PRESETS[0]!;
const simple = GRADE_PRESETS[1]!;

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'exams']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  const start = addDays(todayIst(), -30);
  const y = Number(start.slice(0, 4));
  await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(start, 360),
    makeCurrent: true,
  });
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [
      { name: '1', sections: ['A'] },
      { name: '2', sections: ['A'] },
      { name: '9', sections: ['A'] },
    ],
  });
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('exams: grading', () => {
  let senior: string;
  let primary: string;

  it('starts empty with the default pass rule; teachers read, accountants can’t', async () => {
    const res = await api('GET', '/exams/grading', teacher);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      scales: [],
      classNames: ['1', '2', '9'],
      rules: { overallPassPercent: 33, compartmentMaxPapers: 2 },
      canManage: false,
    });
    expect((await api('GET', '/exams/grading', acc)).statusCode).toBe(403);
    expect(
      (await api('POST', '/exams/grade-scales', teacher, { name: 'X', bands: eight.bands }))
        .statusCode,
    ).toBe(403);
  });

  it('the first scale becomes the default; bands are kept highest first; audited', async () => {
    const res = await api('POST', '/exams/grade-scales', office, {
      name: 'Senior',
      bands: [...eight.bands].reverse(),
      classNames: ['9'],
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ isDefault: true, classNames: ['9'] });
    expect(res.json().bands.map((b: { grade: string }) => b.grade)).toEqual([
      'A1',
      'A2',
      'B1',
      'B2',
      'C1',
      'C2',
      'D',
      'E',
    ]);
    senior = res.json().id;
    expect(
      await t.db.auditLog.count({
        where: { action: 'exams.grade_scale.create', entityId: senior },
      }),
    ).toBe(1);
  });

  it('a class in one scale only; names unique in any case; bands must start at 0 %', async () => {
    let res = await api('POST', '/exams/grade-scales', office, {
      name: 'Primary',
      bands: simple.bands,
      classNames: ['1', '2', '9'],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0]).toMatchObject({ path: 'classNames' });
    expect(res.json().errors[0].message).toMatch(/Class 9 already uses Senior/);
    res = await api('POST', '/exams/grade-scales', office, {
      name: 'SENIOR',
      bands: simple.bands,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0].path).toBe('name');
    res = await api('POST', '/exams/grade-scales', office, {
      name: 'Primary',
      bands: [
        { minPercent: 50, grade: 'A' },
        { minPercent: 20, grade: 'B' },
      ],
    });
    expect(res.statusCode).toBe(400);
    res = await api('POST', '/exams/grade-scales', office, {
      name: 'Primary',
      bands: simple.bands,
      classNames: ['1', '2'],
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().isDefault).toBe(false);
    primary = res.json().id;
  });

  it('the default moves, never disappears; the default can’t be removed while others exist', async () => {
    const body = { name: 'Senior', bands: eight.bands, classNames: ['9'], isDefault: false };
    let res = await api('PUT', `/exams/grade-scales/${senior}`, office, body);
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0].path).toBe('isDefault');
    expect((await api('DELETE', `/exams/grade-scales/${senior}`, office)).statusCode).toBe(409);
    res = await api('PUT', `/exams/grade-scales/${primary}`, office, {
      name: 'Primary',
      bands: simple.bands,
      classNames: ['1', '2'],
      isDefault: true,
    });
    expect(res.statusCode, res.body).toBe(200);
    const scales = (await api('GET', '/exams/grading', office)).json().scales;
    expect(scales.map((s: { name: string; isDefault: boolean }) => [s.name, s.isDefault])).toEqual([
      ['Primary', true],
      ['Senior', false],
    ]);
    expect((await api('DELETE', `/exams/grade-scales/${senior}`, office)).statusCode).toBe(200);
    expect(
      await t.db.auditLog.count({
        where: { action: 'exams.grade_scale.delete', entityId: senior },
      }),
    ).toBe(1);
  });

  it('the pass rule is a school setting; saving the same again changes nothing', async () => {
    expect(
      (
        await api('PUT', '/exams/grading/rules', teacher, {
          overallPassPercent: 40,
          compartmentMaxPapers: 1,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await api('PUT', '/exams/grading/rules', office, {
          overallPassPercent: 101,
          compartmentMaxPapers: 1,
        })
      ).statusCode,
    ).toBe(400);
    const rulesAudit = () =>
      t.db.auditLog.count({ where: { action: 'exams.grading_rules.update' } });
    const before = await rulesAudit();
    const body = { overallPassPercent: 40, compartmentMaxPapers: 1 };
    const res = await api('PUT', '/exams/grading/rules', office, body);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual(body);
    await api('PUT', '/exams/grading/rules', office, body);
    expect(await rulesAudit()).toBe(before + 1);
    expect((await api('GET', '/exams/grading', teacher)).json().rules).toEqual(body);
  });
});
