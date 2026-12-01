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

/** Fees slice 16: opening balances imported through Data tools (docs/modules/fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let acc: string;
const kids = {} as Record<'Asha' | 'Bilal' | 'Chitra', string>;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const api = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const HEAD = 'Admission No,Amount,Note';
const upload = (lines: string[], onDuplicate = 'skip') =>
  api('POST', '/data/imports', acc, {
    entity: 'fee_opening_balances',
    fileName: 'opening.csv',
    file: Buffer.from([HEAD, ...lines].join('\n')).toString('base64'),
    onDuplicate,
  });
const commit = (id: string, key: string) =>
  api('POST', `/data/imports/${id}/commit`, acc, { idempotencyKey: key });
const dues = async (studentId: string) =>
  (await api('GET', `/fees/students/${studentId}/dues`, acc)).json();

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees', 'data-tools']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(start, 364),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '7', sections: ['A'] }],
  });
  const cls = (await api('GET', '/academics/classes', admin)).json().data[0];
  let roll = 1;
  for (const name of ['Asha', 'Bilal', 'Chitra'] as const) {
    const res = await api('POST', '/students', admin, {
      admissionNo: `OB-${roll}`,
      admittedOn: '2020-04-01',
      student: { firstName: name, gender: 'female', dob: '2013-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9876555555', relation: 'mother' }],
      enrollment: { sectionId: cls.sections[0].id, rollNo: roll++ },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
  }
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: opening balances', () => {
  let batchId: string;

  it('the import checks every row; nothing changes on commit but a batch to approve', async () => {
    const adm = async (id: string) =>
      (await api('GET', `/students/${id}`, admin)).json().admissionNo;
    const [a, b] = [await adm(kids.Asha), await adm(kids.Bilal)];
    const job = await upload([
      `${a},"4,500",Register p.14`,
      `${b},-1200,`,
      'NOPE-9,100,',
      `${a},10,`, // same student twice
      `${await adm(kids.Chitra)},0,`, // zero
    ]);
    expect(job.statusCode, job.body).toBe(201);
    expect(job.json().summary).toEqual({ total: 5, create: 2, skip: 0, error: 3 });
    const done = await commit(job.json().id, 'opening-1');
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json().result).toEqual({ created: 2, skipped: 0 });
    expect((await dues(kids.Asha)).dues).toEqual([]);

    const list = (await api('GET', '/fees/opening-balances', principal)).json();
    expect(list.canApprove).toBe(true);
    const batch = list.data[0];
    batchId = batch.id;
    expect(batch).toMatchObject({
      status: 'pending',
      dueOn: TODAY,
      owedPaise: 450_000,
      creditPaise: 120_000,
    });
    expect(batch.rows.map((r: { amountPaise: number }) => r.amountPaise)).toEqual([
      450_000, -120_000,
    ]);
  });

  it('a student waiting in a batch is skipped by the next import', async () => {
    const adm = (await api('GET', `/students/${kids.Asha}`, admin)).json().admissionNo;
    const job = (await upload([`${adm},999,`])).json();
    expect(job.summary).toMatchObject({ skip: 1, create: 0 });
  });

  it('the accountant sets the due date; only someone else approves', async () => {
    expect(
      (await api('PATCH', `/fees/opening-balances/${batchId}`, acc, { dueOn: addDays(TODAY, 400) }))
        .statusCode,
    ).toBe(400);
    const due = addDays(TODAY, 10);
    const p = await api('PATCH', `/fees/opening-balances/${batchId}`, acc, { dueOn: due });
    expect(p.json().dueOn).toBe(due);
    expect(
      (await api('POST', `/fees/opening-balances/${batchId}/decide`, acc, { decision: 'approve' }))
        .statusCode,
    ).toBe(403);
  });

  it('approved: owed becomes an Opening balance due (never fined), credit becomes credit', async () => {
    const res = await api('POST', `/fees/opening-balances/${batchId}/decide`, principal, {
      decision: 'approve',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe('approved');
    expect(res.json().rows.map((r: { status: string }) => r.status)).toEqual([
      'applied',
      'applied',
    ]);

    const asha = await dues(kids.Asha);
    expect(asha.dues).toEqual([
      expect.objectContaining({
        kind: 'opening',
        installment: expect.objectContaining({
          id: null,
          name: 'Opening balance',
          dueOn: addDays(TODAY, 10),
        }),
        totalPaise: 450_000,
        outstandingPaise: 450_000,
        fine: expect.objectContaining({ status: 'none' }),
      }),
    ]);
    expect(asha.ledger.at(-1)).toMatchObject({ kind: 'opening', amountPaise: 450_000 });
    const bilal = await dues(kids.Bilal);
    expect(bilal).toMatchObject({ creditPaise: 120_000, balancePaise: -120_000 });
    // Not receipts.
    expect((await api('GET', `/fees/payments?studentId=${kids.Bilal}`, acc)).json().data).toEqual(
      [],
    );
  });

  it('once per student and year: a later import skips or refuses them', async () => {
    const adm = (await api('GET', `/students/${kids.Asha}`, admin)).json().admissionNo;
    expect((await upload([`${adm},100,`])).json().summary).toMatchObject({ skip: 1 });
    expect((await upload([`${adm},100,`], 'reject')).json().summary).toMatchObject({ error: 1 });
  });

  it('a declined or withdrawn batch changes nothing', async () => {
    const adm = (await api('GET', `/students/${kids.Chitra}`, admin)).json().admissionNo;
    const job = (await upload([`${adm},300,`])).json();
    await commit(job.id, 'opening-2');
    const id = (await api('GET', '/fees/opening-balances', acc)).json().data[0].id;
    const w = await api('POST', `/fees/opening-balances/${id}/cancel`, acc);
    expect(w.json().status).toBe('cancelled');
    expect((await dues(kids.Chitra)).dues).toEqual([]);
    // Withdrawn: Chitra can come in again.
    const again = (await upload([`${adm},300,`])).json();
    expect(again.summary).toMatchObject({ create: 1 });
  });
});
