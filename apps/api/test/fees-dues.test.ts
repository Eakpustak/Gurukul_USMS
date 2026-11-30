import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import { tenant } from '../src/platform/tenant.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Fees slice 4: raised dues and the student ledger (rules in docs/modules/fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let accountant: string;
let office: string;
let teacher: string;
let yearId: string;
let start: string;
let classId: string;
let sectionId: string;
let tuition: string;
let admission: string;
let i1: string;
let i2: string;
let i3: string;
const kids: Record<string, string> = {};

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();

const api = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const admit = async (name: string, roll: number, admittedOn: string) => {
  const res = await api('POST', '/students', admin, {
    admittedOn,
    student: { firstName: name, gender: 'female', dob: '2015-01-01' },
    guardians: [{ name: `Parent of ${name}`, phone: '9000055555', relation: 'mother' }],
    enrollment: { sectionId, rollNo: roll },
  });
  expect(res.statusCode, res.body).toBe(201);
  kids[name] = res.json().id;
};

const preview = async (id: string) => {
  const res = await api('GET', `/fees/installments/${id}/raise`, accountant);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
const lineOf = (p: { toRaise: Array<{ studentId: string; lines: unknown[] }> }, name: string) =>
  p.toRaise.find((d) => d.studentId === kids[name]);
const skipOf = (p: { skipped: Array<{ studentId: string; reason: string }> }, name: string) =>
  p.skipped.find((d) => d.studentId === kids[name])?.reason;

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;

  start = addDays(TODAY, -150);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(start, 364),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  yearId = year.json().id;
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '5', sections: ['A'] }],
  });
  const cls = (await api('GET', '/academics/classes', admin)).json().data[0];
  classId = cls.id;
  sectionId = cls.sections[0].id;

  await admit('Asha', 1, '2020-04-01'); // existing student
  await admit('Bilal', 2, addDays(start, 60)); // joined mid-year
  await admit('Chitra', 3, addDays(start, -10)); // new this year, left later
  await admit('Divya', 4, addDays(start, -5)); // new this year
  await t.db.student.update({
    where: { id: kids.Chitra },
    data: { status: 'left', leftOn: new Date(`${addDays(start, 90)}T00:00:00Z`) },
  });

  for (const [name, frequency] of [
    ['Tuition fee', 'monthly'],
    ['Admission fee', 'once'],
  ]) {
    const res = await api('POST', '/fees/heads', accountant, { name, frequency });
    if (name === 'Tuition fee') tuition = res.json().id;
    else admission = res.json().id;
  }
  await api('PUT', `/fees/structures/${classId}`, accountant, {
    items: [
      { headId: tuition, amountPaise: 200_000 },
      { headId: admission, amountPaise: 500_000 },
    ],
  });
  const mk = async (name: string, days: number) =>
    (
      await api('POST', '/fees/installments', accountant, {
        yearId,
        name,
        dueOn: addDays(start, days),
      })
    ).json().id as string;
  i1 = await mk('Term 1', 10);
  i2 = await mk('Term 2', 120);
  i3 = await mk('Term 3', 240);
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: raising dues', () => {
  it('is refused while a charged head is not fully placed', async () => {
    await api('PUT', `/fees/plan/${tuition}`, accountant, {
      yearId,
      installments: [
        { installmentId: i1, periods: 4 },
        { installmentId: i2, periods: 4 },
        { installmentId: i3, periods: 4 },
      ],
    });
    // Admission fee not placed yet.
    const p = await preview(i1);
    expect(p.blockedBy).toEqual([{ headId: admission, name: 'Admission fee' }]);
    const res = await api('POST', `/fees/installments/${i1}/raise`, accountant);
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toContain('Admission fee');
    await api('PUT', `/fees/plan/${admission}`, accountant, {
      yearId,
      installments: [{ installmentId: i1, periods: 1 }],
    });
  });

  it('previews who owes what: existing students skip one-time heads; late joiners are skipped', async () => {
    const p = await preview(i1);
    expect(p.blockedBy).toEqual([]);
    expect(lineOf(p, 'Asha')).toMatchObject({
      classLabel: 'Class 5 A',
      totalPaise: 800_000,
      lines: [
        { headId: tuition, periods: 4, amountPaise: 200_000, offPaise: 0, totalPaise: 800_000 },
      ],
    });
    expect(lineOf(p, 'Divya')).toMatchObject({ totalPaise: 800_000 + 500_000 });
    expect(lineOf(p, 'Chitra')).toMatchObject({ totalPaise: 800_000 + 500_000 }); // left later
    expect(skipOf(p, 'Bilal')).toBe('joined_after');
    expect(p.totalPaise).toBe(800_000 * 3 + 500_000 * 2);
  });

  it('only the accountant raises; office and principal read dues; teachers are kept out', async () => {
    expect((await api('POST', `/fees/installments/${i1}/raise`, office)).statusCode).toBe(403);
    expect((await api('GET', `/fees/installments/${i1}/raise`, principal)).statusCode).toBe(403);
    expect((await api('GET', `/fees/students/${kids.Asha}/dues`, office)).statusCode).toBe(200);
    expect((await api('GET', `/fees/students/${kids.Asha}/dues`, teacher)).statusCode).toBe(403);
  });

  it('raises fixed dues with a ledger entry each, audited; raising again adds nobody', async () => {
    const res = await api('POST', `/fees/installments/${i1}/raise`, accountant);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ raised: 3, totalPaise: 800_000 * 3 + 500_000 * 2 });

    const again = await api('POST', `/fees/installments/${i1}/raise`, accountant);
    expect(again.json()).toMatchObject({ raised: 0, totalPaise: 0 });
    const p = await preview(i1);
    expect(p).toMatchObject({ toRaise: [], raisedCount: 3 });
    expect(skipOf(p, 'Asha')).toBe('raised');

    const plan = (await api('GET', '/fees/plan', accountant)).json();
    expect(plan.installments[0]).toMatchObject({ id: i1, raisedCount: 3 });
    expect(await t.db.feeLedgerEntry.count({ where: { refType: 'fee_due' } })).toBe(3);
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'fees.dues.raise', entityId: i1 },
    });
    expect(audit?.after).toMatchObject({ students: 3, totalPaise: 800_000 * 3 + 500_000 * 2 });
  });

  it('a late joiner pays the admission fee in their first installment; a leaver is skipped after leaving', async () => {
    // Asha gets a 50 % tuition concession, applied at once.
    await api('PUT', '/fees/settings', principal, {
      concessionApproval: false,
      concessionStacking: 'stack',
    });
    const c = await api('POST', '/fees/concessions', accountant, {
      studentId: kids.Asha,
      yearId,
      kind: 'merit',
      mode: 'percent',
      value: 5000,
      headIds: [tuition],
      reason: 'Topper',
    });
    expect(c.statusCode, c.body).toBe(201);

    const p = await preview(i2);
    expect(lineOf(p, 'Bilal')).toMatchObject({ totalPaise: 800_000 + 500_000 });
    expect(skipOf(p, 'Chitra')).toBe('left');
    expect(lineOf(p, 'Asha')).toMatchObject({
      totalPaise: 400_000,
      lines: [{ amountPaise: 200_000, offPaise: 100_000, periods: 4, totalPaise: 400_000 }],
    });
    const res = await api('POST', `/fees/installments/${i2}/raise`, accountant);
    expect(res.json()).toMatchObject({ raised: 3 });

    // Bilal's admission fee isn't charged again later.
    expect(lineOf(await preview(i3), 'Bilal')).toMatchObject({ totalPaise: 800_000 });
  });

  it('raised dues never change when fees change; the ledger shows the running balance', async () => {
    await api('PUT', `/fees/structures/${classId}`, accountant, {
      items: [
        { headId: tuition, amountPaise: 250_000 },
        { headId: admission, amountPaise: 500_000 },
      ],
    });
    const res = await api('GET', `/fees/students/${kids.Asha}/dues`, office);
    expect(res.statusCode, res.body).toBe(200);
    const d = res.json();
    expect(d.dues.map((x: { totalPaise: number }) => x.totalPaise)).toEqual([800_000, 400_000]);
    expect(d.ledger.map((e: { balancePaise: number }) => e.balancePaise)).toEqual([
      800_000, 1_200_000,
    ]);
    expect(d.balancePaise).toBe(1_200_000);
    expect(d.ledger[0].description).toContain('Term 1 dues');
    // The next installment uses the new amount.
    expect(lineOf(await preview(i3), 'Asha')).toMatchObject({
      lines: [{ amountPaise: 250_000, offPaise: 125_000 }],
    });
  });

  it('an installment or head with raised dues can not be deleted; the app can not edit dues', async () => {
    expect((await api('DELETE', `/fees/installments/${i1}`, accountant)).statusCode).toBe(409);
    expect((await api('DELETE', `/fees/heads/${admission}`, accountant)).statusCode).toBe(409);
    await expect(
      tenant.run(
        t.schoolId,
        () => t.db.$executeRaw`UPDATE fees_ledger_entries SET amount_paise = 0`,
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      tenant.run(t.schoolId, () => t.db.$executeRaw`DELETE FROM fees_dues`),
    ).rejects.toThrow(/permission denied/);
  });
});
