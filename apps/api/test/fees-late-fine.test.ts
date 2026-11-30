import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Fees slice 7: late fines and waivers (rules in docs/modules/fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let acc: string;
let yearId: string;
let start: string;
let tuition: string;
const kids: Record<string, string> = {};
const FLAG = 'fees.late_fine';

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) =>
  Math.round(
    (new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86_400_000,
  );
const TODAY = todayIst();

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const dues = async (name: string, token = acc) => {
  const res = await api('GET', `/fees/students/${kids[name]}/dues`, token);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
const pay = async (name: string, amountPaise: number) => {
  const res = await api('POST', '/fees/payments', acc, {
    studentId: kids[name],
    yearId,
    amountPaise,
    mode: 'cash',
    idempotencyKey: randomUUID(),
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
};
const setFlag = async (on: boolean) => {
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key: FLAG } },
    data: { enabled: on },
  });
  await t.ctx.registry.reload();
};

const RULE = {
  kind: 'per_day',
  amountPaise: 1_000,
  graceDays: 5,
  capPaise: null,
  exemptKinds: ['rte'],
};

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;

  start = addDays(TODAY, -150);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(start, 364),
    makeCurrent: true,
  });
  yearId = year.json().id;
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '5', sections: ['A'] }],
  });
  const cls = (await api('GET', '/academics/classes', admin)).json().data[0];
  let roll = 1;
  for (const name of ['Asha', 'Bilal', 'Divya']) {
    const res = await api('POST', '/students', admin, {
      admittedOn: '2020-04-01',
      student: { firstName: name, gender: 'female', dob: '2015-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9000055555', relation: 'mother' }],
      enrollment: { sectionId: cls.sections[0].id, rollNo: roll++ },
    });
    kids[name] = res.json().id;
  }
  tuition = (
    await api('POST', '/fees/heads', acc, { name: 'Tuition fee', frequency: 'monthly' })
  ).json().id;
  await api('PUT', `/fees/structures/${cls.id}`, acc, {
    items: [{ headId: tuition, amountPaise: 200_000 }],
  });
  const mk = async (name: string, dueOn: string) =>
    (await api('POST', '/fees/installments', acc, { yearId, name, dueOn })).json().id as string;
  const t1 = await mk('Term 1', addDays(start, 10));
  const t2 = await mk('Term 2', addDays(TODAY, 30));
  await api('PUT', `/fees/plan/${tuition}`, acc, {
    yearId,
    installments: [
      { installmentId: t1, periods: 6 },
      { installmentId: t2, periods: 6 },
    ],
  });
  // Bilal: RTE, applied at once.
  await api('PUT', '/fees/settings', principal, {
    concessionApproval: false,
    concessionStacking: 'stack',
  });
  await api('POST', '/fees/concessions', acc, {
    studentId: kids.Bilal,
    yearId,
    kind: 'rte',
    mode: 'percent',
    value: 2_500,
    headIds: [tuition],
    reason: 'RTE quota seat',
  });
  for (const id of [t1, t2])
    expect((await api('POST', `/fees/installments/${id}/raise`, acc)).statusCode).toBe(200);
  // Raised on time (at the start of the year), so lateness counts from the due date.
  await t.db.feeDue.updateMany({ data: { raisedAt: new Date(`${start}T09:00:00+05:30`) } });
});
afterAll(async () => {
  await setFlag(false);
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: late fine', () => {
  const lateDays = () => daysBetween(addDays(addDays(start, 10), 5), TODAY);

  it('only the principal sets the rule; a cap below one fine is refused', async () => {
    const base = { concessionApproval: false, concessionStacking: 'stack' };
    expect((await api('PUT', '/fees/settings', acc, { ...base, lateFine: RULE })).statusCode).toBe(
      403,
    );
    expect(
      (
        await api('PUT', '/fees/settings', principal, {
          ...base,
          lateFine: { ...RULE, capPaise: 500 },
        })
      ).statusCode,
    ).toBe(400);
    const ok = await api('PUT', '/fees/settings', principal, { ...base, lateFine: RULE });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().lateFine).toMatchObject({ kind: 'per_day', graceDays: 5 });
    // Leaving the rule out keeps it.
    const kept = await api('PUT', '/fees/settings', principal, base);
    expect(kept.json().lateFine).toMatchObject({ amountPaise: 1_000 });
  });

  it('nothing runs while the flag is off', async () => {
    const d = await dues('Asha');
    expect(d.dues[0].fine.status).toBe('none');
    expect(d.owedTodayPaise).toBe(2_400_000);
  });

  it('with the flag on an overdue installment shows a running fine; future ones and RTE students none', async () => {
    await setFlag(true);
    const d = await dues('Asha');
    expect(d.dues[0].fine).toMatchObject({
      status: 'running',
      daysLate: lateDays(),
      paise: 1_000 * lateDays(),
    });
    expect(d.dues[1].fine.status).toBe('none');
    expect(d.owedTodayPaise).toBe(2_400_000 + 1_000 * lateDays());
    expect((await dues('Bilal')).dues[0].fine.status).toBe('none');
  });

  it('a waiver before it is charged comes off; only the principal waives', async () => {
    const dueId = (await dues('Asha')).dues[0].id;
    const url = `/fees/students/${kids.Asha}/dues/${dueId}/fine-waivers`;
    expect((await api('POST', url, acc, { amountPaise: 100, reason: 'Kind' })).statusCode).toBe(
      403,
    );
    expect((await api('POST', url, principal, { reason: 'No amount' })).statusCode).toBe(400);
    const res = await api('POST', url, principal, { amountPaise: 35_000, reason: 'Was unwell' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().dues[0].fine).toMatchObject({
      status: 'running',
      paise: 1_000 * lateDays() - 35_000,
      waivedPaise: 35_000,
    });
  });

  it('paying the installment off charges the fine and the same payment pays it', async () => {
    const fine = 1_000 * lateDays() - 35_000;
    const p = await pay('Asha', 1_200_000 + fine);
    expect(p.allocations).toEqual([
      expect.objectContaining({ installment: 'Term 1', kind: 'dues', amountPaise: 1_200_000 }),
      expect.objectContaining({ installment: 'Term 1', kind: 'fine', amountPaise: fine }),
    ]);
    expect(p.creditPaise).toBe(0);
    const d = await dues('Asha');
    expect(d.dues[0].fine).toMatchObject({ status: 'charged', paise: fine, outstandingPaise: 0 });
    expect(d.ledger.map((e: { kind: string }) => e.kind)).toEqual([
      'due',
      'due',
      'payment',
      'fine',
    ]);
    expect(d.balancePaise).toBe(1_200_000);
  });

  it('a part payment leaves the fine running; the payoff charges it; waiving all after clears it', async () => {
    await pay('Divya', 600_000);
    let d = await dues('Divya');
    expect(d.dues[0]).toMatchObject({ outstandingPaise: 600_000, fine: { status: 'running' } });

    const last = await pay('Divya', 600_000);
    expect(last.allocations).toHaveLength(1);
    d = await dues('Divya');
    const fine = 1_000 * lateDays();
    expect(d.dues[0].fine).toMatchObject({
      status: 'charged',
      paise: fine,
      outstandingPaise: fine,
    });
    expect(d.owedTodayPaise).toBe(1_200_000 + fine);

    const res = await api(
      'POST',
      `/fees/students/${kids.Divya}/dues/${d.dues[0].id}/fine-waivers`,
      principal,
      { all: true, reason: 'Fee was delayed by the bank' },
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().dues[0].fine).toMatchObject({ outstandingPaise: 0 });
    expect(res.json().ledger.at(-1)).toMatchObject({ kind: 'waiver', amountPaise: -fine });

    // Cancelling the payoff receipt re-opens Term 1: the fine is withdrawn and runs again,
    // still fully waived.
    const c = await api('POST', `/fees/payments/${last.id}/cancel`, principal, {
      reason: 'Cheque mistaken as cash',
    });
    expect(c.statusCode, c.body).toBe(200);
    d = await dues('Divya');
    expect(d.dues[0]).toMatchObject({
      outstandingPaise: 600_000,
      fine: { status: 'running', paise: 0, waivedAll: true },
    });
  });

  it('turning the flag off stops running fines (charged ones stay)', async () => {
    await setFlag(false);
    expect((await dues('Divya')).dues[0].fine.status).toBe('none');
    expect((await dues('Asha')).dues[0].fine.status).toBe('charged');
  });
});
