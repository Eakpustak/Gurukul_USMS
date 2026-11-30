import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import { smsOutbox } from '../src/modules/core-auth/index.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Fees slice 8: parents see their children's fees and receipts (docs/modules/fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let acc: string;
let parent: string;
let yearId: string;
let asha: string;
let bilal: string;
let tuition: string;
const PARENT_PHONE = '9876509811';
const FLAG = 'fees.parent_view';

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: token ? bearer(token) : {},
    payload,
  });
const setFlag = async (enabled: boolean) => {
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key: FLAG } },
    data: { enabled },
  });
  await t.ctx.registry.reload();
};

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees']) await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;

  const start = addDays(TODAY, -150);
  const y = Number(start.slice(0, 4));
  yearId = (
    await api('POST', '/academic-years', admin, {
      label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
      startDate: start,
      endDate: addDays(start, 364),
      makeCurrent: true,
    })
  ).json().id;
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '5', sections: ['A'] }],
  });
  const cls = (await api('GET', '/academics/classes', admin)).json().data[0];
  const admit = async (firstName: string, phone: string, roll: number) => {
    const res = await api('POST', '/students', admin, {
      admittedOn: '2020-04-01',
      student: { firstName, lastName: 'Rao', gender: 'female', dob: '2015-01-01' },
      guardians: [{ name: `Parent of ${firstName}`, phone, relation: 'mother' }],
      enrollment: { sectionId: cls.sections[0].id, rollNo: roll },
    });
    expect(res.statusCode, res.body).toBe(201);
    return { id: res.json().id as string, guardianId: res.json().guardians[0].id as string };
  };
  const a = await admit('Asha', PARENT_PHONE, 1);
  asha = a.id;
  bilal = (await admit('Bilal', '9876509822', 2)).id;

  tuition = (
    await api('POST', '/fees/heads', acc, { name: 'Tuition fee', frequency: 'monthly' })
  ).json().id;
  await api('PUT', `/fees/structures/${cls.id}`, acc, {
    items: [{ headId: tuition, amountPaise: 200_000 }],
  });
  const t1 = (
    await api('POST', '/fees/installments', acc, {
      yearId,
      name: 'Term 1',
      dueOn: addDays(start, 10),
    })
  ).json().id;
  await api('PUT', `/fees/plan/${tuition}`, acc, {
    yearId,
    installments: [{ installmentId: t1, periods: 12 }],
  });
  await api('PUT', '/fees/settings', principal, {
    concessionApproval: false,
    concessionStacking: 'stack',
  });
  await api('POST', '/fees/concessions', acc, {
    studentId: asha,
    yearId,
    kind: 'sibling',
    mode: 'percent',
    value: 1_000,
    headIds: [tuition],
    reason: 'Brother had a hard year at home',
  });
  await api('POST', `/fees/installments/${t1}/raise`, acc);

  for (const [amountPaise, mode, extra] of [
    [500_000, 'cash', {}],
    [300_000, 'cheque', { reference: '000123', bankName: 'SBI' }],
  ] as const) {
    const r = await api('POST', '/fees/payments', acc, {
      studentId: asha,
      yearId,
      amountPaise,
      mode,
      idempotencyKey: randomUUID(),
      note: 'Paid by uncle',
      ...extra,
    });
    expect(r.statusCode, r.body).toBe(201);
  }
  const extra = await api('POST', '/fees/payments', acc, {
    studentId: asha,
    yearId,
    amountPaise: 100_000,
    mode: 'cash',
    idempotencyKey: randomUUID(),
  });
  await api('POST', `/fees/payments/${extra.json().id}/cancel`, principal, {
    reason: 'Counted twice by mistake',
  });

  expect((await api('POST', `/students/guardians/${a.guardianId}/access`, admin)).statusCode).toBe(
    200,
  );
  await t.db.otpChallenge.deleteMany();
  smsOutbox.length = 0;
  await api('POST', '/auth/otp/request', undefined, { phone: PARENT_PHONE });
  const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
  const res = await api('POST', '/auth/otp/verify', undefined, { phone: PARENT_PHONE, code });
  expect(res.statusCode, res.body).toBe(200);
  parent = res.json().accessToken;
});
afterAll(async () => {
  await setFlag(false);
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: parent view', () => {
  it('is off until the school turns it on', async () => {
    expect((await api('GET', `/fees/children/${asha}`, parent)).statusCode).toBe(403);
  });

  it("shows the child's installments with the concession as an amount only", async () => {
    await setFlag(true);
    const res = await api('GET', `/fees/children/${asha}`, parent);
    expect(res.statusCode, res.body).toBe(200);
    const f = res.json();
    expect(f.student).toEqual({ id: asha, firstName: 'Asha' });
    expect(f.installments).toEqual([
      expect.objectContaining({
        name: 'Term 1',
        grossPaise: 2_400_000,
        concessionPaise: 240_000,
        totalPaise: 2_160_000,
        paidPaise: 500_000,
        outstandingPaise: 1_660_000,
        lines: [{ name: 'Tuition fee', periods: 12, grossPaise: 2_400_000 }],
      }),
    ]);
    expect(f.pendingPaise).toBe(300_000);
    expect(f.owedTodayPaise).toBe(1_660_000);
    // Nothing that says why or what kind.
    expect(res.body).not.toContain('Brother');
    expect(res.body).not.toContain('sibling');
    expect(res.body).not.toContain('uncle');
  });

  it('lists receipts: paid, waiting to clear and cancelled (no reason)', async () => {
    const f = (await api('GET', `/fees/children/${asha}`, parent)).json();
    expect(f.receipts.map((r: { status: string }) => r.status).sort()).toEqual([
      'cancelled',
      'paid',
      'pending',
    ]);
    const cancelled = f.receipts.find((r: { status: string }) => r.status === 'cancelled');
    const one = await api('GET', `/fees/children/${asha}/receipts/${cancelled.id}`, parent);
    expect(one.statusCode, one.body).toBe(200);
    expect(one.json()).toMatchObject({ status: 'cancelled', cancelReason: null, note: null });
    expect(one.body).not.toContain('Counted twice');
    const pending = f.receipts.find((r: { status: string }) => r.status === 'pending');
    expect(
      (await api('GET', `/fees/children/${asha}/receipts/${pending.id}`, parent)).statusCode,
    ).toBe(404);
  });

  it("a parent can't see another child, or a receipt through the wrong child", async () => {
    expect((await api('GET', `/fees/children/${bilal}`, parent)).statusCode).toBe(404);
    const f = (await api('GET', `/fees/children/${asha}`, parent)).json();
    const paid = f.receipts.find((r: { status: string }) => r.status === 'paid');
    expect(
      (await api('GET', `/fees/children/${bilal}/receipts/${paid.id}`, parent)).statusCode,
    ).toBe(404);
    // Staff routes stay closed to parents.
    expect((await api('GET', `/fees/students/${asha}/dues`, parent)).statusCode).toBe(403);
    expect((await api('GET', `/fees/payments/${paid.id}/receipt`, parent)).statusCode).toBe(403);
  });
});
