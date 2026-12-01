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

/** Fees slice 17: bank statement reconciliation (docs/modules/fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let acc: string;
let yearId: string;
const kids = {} as Record<'Asha' | 'Bilal', string>;
const pays = {} as Record<'card1' | 'card2' | 'upiMissing', string>;

const TODAY = todayIst();
const D = TODAY.split('-').reverse().join('/'); // DD/MM/YYYY like a bank export
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const api = (method: 'GET' | 'POST', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const pay = async (studentId: string, amountPaise: number, mode: string, extra: object = {}) => {
  const r = await api('POST', '/fees/payments', acc, {
    studentId,
    yearId,
    amountPaise,
    mode,
    idempotencyKey: randomUUID(),
    ...extra,
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().id as string;
};
const statement = (lines: string[]) =>
  Buffer.from(
    [
      'Account Name,EakPustak School',
      'Account Number,XXXX4321',
      '',
      'Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance',
      ...lines,
      ',,** End of statement **,,,,',
    ].join('\n'),
  ).toString('base64');
const upload = (file: string, name = 'statement.csv', token = acc) =>
  api('POST', '/fees/reconciliation/statements', token, { fileName: name, file });
const view = async (status = 'unmatched') =>
  (await api('GET', `/fees/reconciliation?status=${status}`, acc)).json();
const FIRST = statement([
  `${D},${D},UPI/412345678901/ASHA FEES,412345678901,,"5,000.00",`,
  `${D},${D},BY CASH DEP SLIP778,,,"1,000.00",`,
  `${D},${D},CARD SETTLEMENT BATCH 0042,,,"4,950.00",`,
  `${D},${D},SB INTEREST,,,12.00,`,
  `${D},${D},CHQ DEP 000123 SBI,000123,,"2,500.00",`,
  `${D},${D},NEFT UNKNOWN SENDER,N123,,999.00,`,
  `${D},${D},ATM WDL,,"2,000.00",,`,
]);

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;

  const start = addDays(TODAY, -60);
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
    classes: [{ name: '8', sections: ['A'] }],
  });
  const cls = (await api('GET', '/academics/classes', admin)).json().data[0];
  let roll = 1;
  for (const name of ['Asha', 'Bilal'] as const) {
    const res = await api('POST', '/students', admin, {
      admittedOn: '2020-04-01',
      student: { firstName: name, gender: 'female', dob: '2012-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9876566666', relation: 'mother' }],
      enrollment: { sectionId: cls.sections[0].id, rollNo: roll++ },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
  }
  // Money in today: UPI, cash (banked), two card swipes, a cheque that cleared, a UPI the bank
  // statement won't show.
  await pay(kids.Asha, 500_000, 'upi', { reference: '412345678901' });
  await pay(kids.Asha, 100_000, 'cash');
  const out = await api('POST', '/fees/cashbook/cash-outs', acc, {
    kind: 'bank_deposit',
    amountPaise: 100_000,
    note: 'Slip 778',
  });
  expect(out.statusCode, out.body).toBe(200);
  pays.card1 = await pay(kids.Bilal, 300_000, 'card', { reference: 'CARD-A1' });
  pays.card2 = await pay(kids.Bilal, 200_000, 'card', { reference: 'CARD-B2' });
  const chq = await pay(kids.Bilal, 250_000, 'cheque', { reference: '000123', bankName: 'SBI' });
  expect((await api('POST', `/fees/payments/${chq}/clear`, acc)).statusCode).toBe(200);
  pays.upiMissing = await pay(kids.Bilal, 10_000, 'upi', { reference: 'ZZZ999999' });
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: bank reconciliation', () => {
  it('only the accountant uploads; credits kept, matched by reference and amount', async () => {
    expect((await upload(FIRST, 'statement.csv', principal)).statusCode).toBe(403);
    const res = await upload(FIRST);
    expect(res.statusCode, res.body).toBe(200);
    // UPI (UTR), cash deposit (slip no.) and cheque (cheque no.) matched on their own.
    expect(res.json()).toEqual({ added: 6, duplicates: 0, skipped: 2, autoMatched: 3 });
    expect((await upload(FIRST)).statusCode).toBe(409);
    const v = await view();
    expect(v.period).toEqual({ from: TODAY, to: TODAY });
    expect(
      v.lines
        .map((l: { amountPaise: number }) => l.amountPaise)
        .sort((a: number, b: number) => a - b),
    ).toEqual([1_200, 99_900, 495_000]);
    expect(v.counts).toMatchObject({ unmatched: 3, matched: 3, explained: 0 });
  });

  it('an overlapping download keeps each credit once', async () => {
    const res = await upload(
      statement([`${D},${D},SB INTEREST,,,12.00,`, `${D},${D},UPI/77/LATE,77,,100.00,`]),
      'statement-2.csv',
    );
    expect(res.json()).toMatchObject({ added: 1, duplicates: 1 });
  });

  it('a card batch matches several swipes, short by the bank charges', async () => {
    const line = (await view()).lines.find(
      (l: { amountPaise: number }) => l.amountPaise === 495_000,
    );
    const one = await api('POST', `/fees/reconciliation/lines/${line.id}/match`, acc, {
      items: [{ kind: 'receipt', id: pays.card1 }],
    });
    expect(one.statusCode).toBe(400);
    expect(one.json().detail).toMatch(/add up to ₹3,000/);
    const ok = await api('POST', `/fees/reconciliation/lines/${line.id}/match`, acc, {
      items: [
        { kind: 'receipt', id: pays.card1 },
        { kind: 'receipt', id: pays.card2 },
      ],
    });
    expect(ok.statusCode, ok.body).toBe(200);
    const matched = (await view('matched')).lines.find((l: { id: string }) => l.id === line.id);
    expect(matched).toMatchObject({ status: 'matched', chargesPaise: 5_000, autoMatched: false });
    expect(matched.matches).toHaveLength(2);
    // Far short of a card swipe is not "charges"; and a receipt is found only once.
    const other = (await view()).lines.find(
      (l: { amountPaise: number }) => l.amountPaise === 99_900,
    );
    expect(
      (
        await api('POST', `/fees/reconciliation/lines/${other.id}/match`, acc, {
          items: [{ kind: 'receipt', id: pays.card1 }],
        })
      ).statusCode,
    ).toBe(400);
  });

  it('lines and receipts that will never match are explained with a note', async () => {
    const interest = (await view()).lines.find(
      (l: { amountPaise: number }) => l.amountPaise === 1_200,
    );
    const e = await api('POST', `/fees/reconciliation/lines/${interest.id}/explain`, acc, {
      note: 'Bank interest, not fees',
    });
    expect(e.statusCode, e.body).toBe(200);

    let v = await view();
    expect(v.counts.missing).toBe(1);
    expect(v.expected.find((i: { id: string }) => i.id === pays.upiMissing)).toMatchObject({
      kind: 'receipt',
      status: 'unmatched',
      amountPaise: 10_000,
    });
    const ex = await api('POST', '/fees/reconciliation/items/explain', acc, {
      kind: 'receipt',
      id: pays.upiMissing,
      note: 'Paid to old account',
    });
    expect(ex.statusCode, ex.body).toBe(200);
    v = await view();
    expect(v.counts.missing).toBe(0);
    expect(v.expected.find((i: { id: string }) => i.id === pays.upiMissing)).toMatchObject({
      status: 'explained',
      note: 'Paid to old account',
    });
  });

  it('a match can be undone; the principal can read but not change', async () => {
    const line = (await view('matched')).lines.find(
      (l: { chargesPaise: number }) => l.chargesPaise > 0,
    );
    expect(
      (await api('POST', `/fees/reconciliation/lines/${line.id}/reopen`, principal)).statusCode,
    ).toBe(403);
    expect(
      (await api('POST', `/fees/reconciliation/lines/${line.id}/reopen`, acc)).statusCode,
    ).toBe(200);
    const back = (await view()).lines.find((l: { id: string }) => l.id === line.id);
    expect(back).toMatchObject({ status: 'unmatched', chargesPaise: 0 });
    const p = (await api('GET', '/fees/reconciliation?status=all', principal)).json();
    expect(p.canResolve).toBe(false);
    expect(p.lines.length).toBe(7);
  });
});
