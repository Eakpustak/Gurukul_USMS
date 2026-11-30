import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import {
  allowParentPasswords,
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Fees slice 1: fee heads and class fee structures (docs/modules/fees.md). */
let t: TestApp;
let admin: string;
let accountant: string;
let office: string;
let teacher: string;
let parent: string;
let yearId: string;
let class5: string;
let class6: string;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();

const api = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const head = async (name: string, frequency: string, refundable = false) => {
  const res = await api('POST', '/fees/heads', accountant, { name, frequency, refundable });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
};

beforeAll(async () => {
  t = await createTestApp();
  await setModule(t, 'fees', true);
  await resetSchoolData(t.db);
  await allowParentPasswords(t);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
  parent = (await login(t.app, (await createUser(t.db, 'parent')).email)).token;

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 200),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  yearId = year.json().id;
  const setup = await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [
      { name: '6', sections: ['A'] },
      { name: '5', sections: ['A'] },
    ],
  });
  expect(setup.statusCode, setup.body).toBeLessThan(300);
  const classes = (await api('GET', '/academics/classes', admin)).json().data;
  class5 = classes.find((c: { name: string }) => c.name === '5').id;
  class6 = classes.find((c: { name: string }) => c.name === '6').id;
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: heads', () => {
  it('the accountant adds heads; names are unique in any case; audited', async () => {
    const id = await head('Tuition fee', 'monthly');
    const dup = await api('POST', '/fees/heads', accountant, {
      name: '  TUITION   fee ',
      frequency: 'annual',
    });
    expect(dup.statusCode).toBe(400);
    expect(dup.json().errors[0].path).toBe('name');
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'fees.head.create', entityId: id },
    });
    expect(audit?.after).toMatchObject({ name: 'Tuition fee', frequency: 'monthly' });
  });

  it('checks the input', async () => {
    for (const body of [
      { name: 'X', frequency: 'monthly' },
      { name: 'Bus', frequency: 'weekly' },
      { frequency: 'monthly' },
    ])
      expect((await api('POST', '/fees/heads', accountant, body)).statusCode).toBe(400);
  });

  it('office and principal can read; only accountant and admin can change; others are kept out', async () => {
    expect((await api('GET', '/fees/heads', office)).statusCode).toBe(200);
    expect(
      (await api('POST', '/fees/heads', office, { name: 'Lab', frequency: 'annual' })).statusCode,
    ).toBe(403);
    expect((await api('GET', '/fees/heads', teacher)).statusCode).toBe(403);
    expect((await api('GET', '/fees/heads', parent)).statusCode).toBe(403);
    expect((await api('GET', '/fees/structures', teacher)).statusCode).toBe(403);
  });
});

describe('fees: class structures', () => {
  let tuition: string;
  let admission: string;
  let caution: string;
  let exam: string;

  beforeAll(async () => {
    const heads = (await api('GET', '/fees/heads', accountant)).json().data;
    tuition = heads.find((h: { name: string }) => h.name === 'Tuition fee').id;
    admission = await head('Admission fee', 'once');
    caution = await head('Caution money', 'once', true);
    exam = await head('Exam fee', 'half_yearly');
  });

  it('lists every class of the current year, in ladder order, empty at first', async () => {
    const res = await api('GET', '/fees/structures', office);
    expect(res.statusCode, res.body).toBe(200);
    const s = res.json();
    expect(s.year.id).toBe(yearId);
    expect(s.classes.map((c: { label: string }) => c.label)).toEqual(['Class 5', 'Class 6']);
    expect(s.classes[0]).toMatchObject({ items: [], yearlyPaise: 0, updatedAt: null });
    expect(s.canManage).toBe(false);
    expect((await api('GET', '/fees/structures', accountant)).json().canManage).toBe(true);
  });

  it('saves a class in paise with the yearly total, audited before/after', async () => {
    const res = await api('PUT', `/fees/structures/${class5}`, accountant, {
      items: [
        { headId: tuition, amountPaise: 150_050 },
        { headId: admission, amountPaise: 500_000 },
        { headId: exam, amountPaise: 75_000 },
      ],
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().yearlyPaise).toBe(150_050 * 12 + 500_000 + 75_000 * 2);

    const s = (await api('GET', '/fees/structures', office)).json();
    const c5 = s.classes.find((c: { classId: string }) => c.classId === class5);
    expect(c5.items).toHaveLength(3);
    expect(c5.yearlyPaise).toBe(150_050 * 12 + 500_000 + 75_000 * 2);

    // Change one amount, drop one head.
    await api('PUT', `/fees/structures/${class5}`, accountant, {
      items: [
        { headId: tuition, amountPaise: 160_000 },
        { headId: exam, amountPaise: 75_000 },
      ],
    });
    const audits = await t.db.auditLog.findMany({
      where: { action: 'fees.structure.update', entityId: class5 },
      orderBy: { at: 'asc' },
    });
    expect(audits).toHaveLength(2);
    expect((audits[1]!.before as { items: unknown[] }).items).toHaveLength(3);
    expect((audits[1]!.after as { items: unknown[] }).items).toHaveLength(2);
  });

  it('saving the same structure again is a no-op (no audit entry)', async () => {
    const body = {
      items: [
        { headId: exam, amountPaise: 75_000 },
        { headId: tuition, amountPaise: 160_000 },
      ],
    };
    expect((await api('PUT', `/fees/structures/${class5}`, accountant, body)).statusCode).toBe(200);
    expect(
      await t.db.auditLog.count({ where: { action: 'fees.structure.update', entityId: class5 } }),
    ).toBe(2);
  });

  it('rejects fractions, zero, too much, a head twice and unknown heads or classes', async () => {
    const bad = [
      [{ headId: tuition, amountPaise: 100.5 }],
      [{ headId: tuition, amountPaise: 0 }],
      [{ headId: tuition, amountPaise: 100_000_001 }],
      [
        { headId: tuition, amountPaise: 100 },
        { headId: tuition, amountPaise: 200 },
      ],
      [{ headId: '0190a4a0-0000-7000-8000-000000000001', amountPaise: 100 }],
    ];
    for (const items of bad)
      expect(
        (await api('PUT', `/fees/structures/${class6}`, accountant, { items })).statusCode,
        JSON.stringify(items),
      ).toBe(400);
    expect(
      (
        await api('PUT', '/fees/structures/0190a4a0-0000-7000-8000-000000000002', accountant, {
          items: [],
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await api('PUT', `/fees/structures/${class6}`, office, {
          items: [{ headId: tuition, amountPaise: 100 }],
        })
      ).statusCode,
    ).toBe(403);
  });

  it('a head in use can be archived but not deleted; archived heads stay on their classes only', async () => {
    const del = await api('DELETE', `/fees/heads/${exam}`, accountant);
    expect(del.statusCode).toBe(409);
    expect(del.json().detail).toContain('Archive');

    const arch = await api('PATCH', `/fees/heads/${exam}`, accountant, { active: false });
    expect(arch.statusCode, arch.body).toBe(200);
    expect(arch.json()).toMatchObject({ active: false, classCount: 1 });

    // Class 5 still charges it and can be saved with it…
    expect(
      (
        await api('PUT', `/fees/structures/${class5}`, accountant, {
          items: [
            { headId: tuition, amountPaise: 160_000 },
            { headId: exam, amountPaise: 80_000 },
          ],
        })
      ).statusCode,
    ).toBe(200);
    // …but it can't be added to Class 6.
    const add = await api('PUT', `/fees/structures/${class6}`, accountant, {
      items: [{ headId: exam, amountPaise: 80_000 }],
    });
    expect(add.statusCode).toBe(400);
    expect(add.json().errors[0].path).toBe('items.0.headId');

    // Still a column this year, because Class 5 charges it.
    const s = (await api('GET', '/fees/structures', accountant)).json();
    expect(s.heads.map((h: { id: string }) => h.id)).toContain(exam);
  });

  it('an unused head can be deleted; an emptied class has no structure', async () => {
    expect((await api('DELETE', `/fees/heads/${caution}`, accountant)).statusCode).toBe(200);
    const empty = await api('PUT', `/fees/structures/${class5}`, accountant, { items: [] });
    expect(empty.json()).toMatchObject({ items: [], yearlyPaise: 0, updatedAt: null });
    expect(await t.db.feeStructure.count({ where: { classId: class5 } })).toBe(0);
    // Archived and unused now → no longer a column.
    const s = (await api('GET', '/fees/structures', accountant)).json();
    expect(s.heads.map((h: { id: string }) => h.id)).not.toContain(exam);
    expect(s.heads.map((h: { id: string }) => h.id)).not.toContain(caution);
  });

  it('deleting a class takes its structure with it', async () => {
    await api('PUT', `/fees/structures/${class6}`, accountant, {
      items: [{ headId: tuition, amountPaise: 120_000 }],
    });
    const res = await api('DELETE', `/academics/classes/${class6}`, admin);
    expect(res.statusCode, res.body).toBeLessThan(300);
    expect(await t.db.feeStructure.count({ where: { classId: class6 } })).toBe(0);
  });

  it('an unknown year is 404', async () => {
    expect(
      (await api('GET', '/fees/structures?yearId=0190a4a0-0000-7000-8000-000000000003', office))
        .statusCode,
    ).toBe(404);
  });
});
