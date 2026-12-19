import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { todayIst } from '@usms/shared';
import { totpCode } from '../src/platform/auth/totp.js';
import { smsOutbox } from '../src/modules/core-auth/index.js';
import { fakeRazorpay } from './fakes/razorpay.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  PASSWORD,
  resetSchoolData,
  setModule,
  TEST_SCHOOL,
  type TestApp,
} from './helpers.js';

/**
 * Phase 3 exit check (docs/PHASES.md): a full month of fees, through the same endpoints the
 * counter, the parent app and the accountant use, with the clock moved one school day at a time.
 * Two collectors take every offline mode, parents pay by UPI online (Razorpay stand-in, the real
 * adapter), each day's cash is banked or carried and every book is closed; then the month's bank
 * statement is uploaded and reconciled. The collection report, the student ledgers, the day books
 * and the bank must agree to the paisa.
 */
let t: TestApp;
const users = {} as Record<'admin' | 'principal' | 'acc' | 'office', { email: string }>;
const tok = {} as Record<'admin' | 'principal' | 'acc' | 'office', string>;
/** Authenticator secrets of the roles that need two-step sign-in. */
const secrets: Partial<Record<keyof typeof users, string>> = {};
let yearId: string;
const kids: string[] = [];
const PHONES = (i: number) => `98700${String(10000 + i)}`;
const NAMES = [
  'Aarav',
  'Bina',
  'Chirag',
  'Diya',
  'Eshan',
  'Farah',
  'Gopal',
  'Hema',
  'Ishaan',
  'Jaya',
  'Kabir',
  'Lata',
];

/** Fake test-only gateway keys (see fakes/razorpay.ts). */
const KEYS = {
  keyId: 'rzp_test_PhaseThree01',
  keySecret: ['phase3', 'fixture', 'only'].join('-'),
  webhookSecret: ['phase3', 'hook', 'fixture'].join('-'),
};
const rzp = fakeRazorpay(KEYS);

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const DAYS = 30;
const day = (i: number) => addDays(TODAY, i - (DAYS - 1));
const bankDate = (iso: string) => iso.split('-').reverse().join('/');

const TUITION = 500_050; // ₹5,000.50 per half year
const LAB = 123_457; // ₹1,234.57 per half year
const T1 = TUITION + LAB;

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });

async function signIn(k: keyof typeof users): Promise<string> {
  const secret = secrets[k];
  if (!secret) return (await login(t.app, users[k].email)).token;
  const first = await api('POST', '/auth/login', undefined, {
    email: users[k].email,
    password: PASSWORD,
  });
  const second = await api('POST', '/auth/two-step', undefined, {
    challenge: first.json().challenge,
    code: totpCode(secret, Math.floor(Date.now() / 30_000)),
  });
  expect(second.statusCode, second.body).toBe(200);
  return second.json().accessToken;
}

/** Morning of a school day (IST); the last day runs on the real clock. */
async function goTo(i: number) {
  if (i === DAYS - 1) vi.useRealTimers();
  else vi.setSystemTime(new Date(`${day(i)}T10:00:00+05:30`));
  // Access tokens last 15 minutes: everyone signs in again each day.
  for (const k of Object.keys(users) as Array<keyof typeof users>) tok[k] = await signIn(k);
}

async function parentLogin(phone: string) {
  await t.db.otpChallenge.deleteMany();
  smsOutbox.length = 0;
  await api('POST', '/auth/otp/request', undefined, { phone });
  const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
  const v = await api('POST', '/auth/otp/verify', undefined, { phone, code });
  expect(v.statusCode, v.body).toBe(200);
  return v.json().accessToken as string;
}

const setFlag = async (key: string, enabled: boolean) => {
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key } },
    data: { enabled },
  });
  await t.ctx.registry.reload();
};

type Who = 'acc' | 'office';
type CounterMode = 'cash' | 'upi' | 'card' | 'cheque' | 'bank_transfer';
type Ev =
  | { who: Who; s: number; mode: CounterMode; amt: number; ref?: string; cancel?: true }
  | { who: 'parent'; s: number; via: 'callback' | 'webhook'; upTo: 'first' | 'last' };

/** The month's collections, by day index. */
const SCHEDULE: Record<number, Ev[]> = {
  0: [{ who: 'acc', s: 0, mode: 'cash', amt: T1 }],
  1: [{ who: 'office', s: 1, mode: 'cash', amt: T1 }],
  2: [{ who: 'acc', s: 3, mode: 'upi', amt: T1, ref: '512000000003' }],
  3: [{ who: 'acc', s: 2, mode: 'cash', amt: 300_000 }],
  4: [
    { who: 'acc', s: 5, mode: 'card', amt: T1, ref: 'CARD-D04-A' },
    { who: 'office', s: 6, mode: 'card', amt: T1, ref: 'CARD-D04-B' },
  ],
  5: [{ who: 'office', s: 4, mode: 'upi', amt: T1, ref: '512000000005' }],
  6: [{ who: 'acc', s: 8, mode: 'cheque', amt: T1, ref: '700111' }],
  9: [{ who: 'office', s: 9, mode: 'bank_transfer', amt: T1, ref: 'NEFTUTR900009' }],
  10: [{ who: 'acc', s: 2, mode: 'cash', amt: T1 - 300_000 }],
  11: [{ who: 'parent', s: 10, via: 'callback', upTo: 'first' }],
  12: [{ who: 'acc', s: 7, mode: 'card', amt: T1, ref: 'CARD-D12-A' }],
  // Taken twice by mistake; the principal cancels it the same day.
  14: [{ who: 'office', s: 1, mode: 'cash', amt: T1, cancel: true }],
  15: [{ who: 'parent', s: 11, via: 'webhook', upTo: 'last' }],
  // Paid ahead: s11 owes nothing, so this is advance credit.
  20: [{ who: 'acc', s: 11, mode: 'cash', amt: 25_075 }],
  29: [
    // Pays off what is left of Term 2 after the part payment on day 25.
    { who: 'acc', s: 5, mode: 'upi', amt: T1 - (50_001 + 25), ref: '512000000029' },
    { who: 'office', s: 6, mode: 'cash', amt: 200_000 },
  ],
};
// Second-half part payments, a few every day.
for (let d = 16; d <= 28; d++) {
  const ev: Ev =
    d % 2
      ? { who: 'acc', s: d % 10, mode: 'cash', amt: 50_001 + d }
      : {
          who: 'office',
          s: d % 10,
          mode: 'upi',
          amt: 50_001 + d,
          ref: `51300000${d}`.padEnd(12, '7'),
        };
  (SCHEDULE[d] ??= []).push(ev);
}
/** Cheques and transfers wait to clear; they count (and reach the bank) on the day they clear. */
const CLEARS_AFTER: Partial<Record<CounterMode, number>> = { cheque: 2, bank_transfer: 1 };
const waiting: Array<{
  id: string;
  on: number;
  who: Who;
  mode: string;
  amt: number;
  line: string;
  ref: string;
}> = [];
const CHARGES = (paise: number) => Math.floor(paise * 0.02);

/** What actually happened, kept by the test to check the app against. */
const log = {
  receipts: [] as Array<{ id: string; day: number; mode: string; amt: number; fee: number }>,
  cancelled: [] as string[],
  bankLines: [] as Array<{ day: number; narration: string; ref: string; paise: number }>,
  cardBatches: [] as Array<{ line: string; ids: string[] }>,
  onlinePayments: [] as Array<{ id: string; day: number; total: number }>,
  deposits: 0,
  slip: 800,
};

beforeAll(async () => {
  vi.stubGlobal('fetch', rzp.fetch);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${addDays(day(0), -1)}T09:00:00+05:30`));
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees']) await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  await setFlag('fees.late_fine', false);
  for (const [k, role] of [
    ['admin', 'super_admin'],
    ['principal', 'principal'],
    ['acc', 'accountant'],
    ['office', 'admin_staff'],
  ] as const) {
    users[k] = await createUser(t.db, role);
    tok[k] = (await login(t.app, users[k].email)).token;
    // The month outlasts the 14 days these roles have to set up two-step sign-in (ADR-027).
    if (role === 'admin_staff') continue;
    const { secret } = (await api('POST', '/me/two-step/setup', tok[k])).json();
    secrets[k] = secret;
    const on = await api('POST', '/me/two-step/enable', tok[k], {
      code: totpCode(secret, Math.floor(Date.now() / 30_000)),
    });
    expect(on.statusCode, on.body).toBe(200);
  }

  const start = addDays(TODAY, -120);
  const y = Number(start.slice(0, 4));
  yearId = (
    await api('POST', '/academic-years', tok.admin, {
      label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
      startDate: start,
      endDate: addDays(start, 364),
      makeCurrent: true,
    })
  ).json().id;
  await api('POST', '/academics/classes/quick-setup', tok.admin, {
    classes: [{ name: '7', sections: ['A'] }],
  });
  const cls = (await api('GET', '/academics/classes', tok.admin)).json().data[0];
  for (let i = 0; i < 12; i++) {
    const res = await api('POST', '/students', tok.admin, {
      admittedOn: '2020-04-01',
      student: { firstName: NAMES[i], gender: i % 2 ? 'male' : 'female', dob: '2014-01-01' },
      guardians: [{ name: `Parent of ${NAMES[i]}`, phone: PHONES(i), relation: 'mother' }],
      enrollment: { sectionId: cls.sections[0].id, rollNo: i + 1 },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids.push(res.json().id);
    if (i >= 10) {
      const g = res.json().guardians[0].id;
      expect((await api('POST', `/students/guardians/${g}/access`, tok.admin)).statusCode).toBe(
        200,
      );
    }
  }

  const head = async (name: string) =>
    (await api('POST', '/fees/heads', tok.acc, { name, frequency: 'half_yearly' })).json()
      .id as string;
  const tuition = await head('Tuition fee');
  const lab = await head('Lab fee');
  await api('PUT', `/fees/structures/${cls.id}`, tok.acc, {
    items: [
      { headId: tuition, amountPaise: TUITION },
      { headId: lab, amountPaise: LAB },
    ],
  });
  const inst = async (name: string, dueOn: string) =>
    (await api('POST', '/fees/installments', tok.acc, { yearId, name, dueOn })).json().id as string;
  const i1 = await inst('Term 1', day(0));
  const i2 = await inst('Term 2', addDays(TODAY, 20));
  for (const h of [tuition, lab])
    await api('PUT', `/fees/plan/${h}`, tok.acc, {
      yearId,
      installments: [
        { installmentId: i1, periods: 1 },
        { installmentId: i2, periods: 1 },
      ],
    });
  for (const id of [i1, i2]) {
    const r = await api('POST', `/fees/installments/${id}/raise`, tok.acc);
    expect(r.statusCode, r.body).toBe(200);
  }

  const gw = await api('PUT', '/fees/online/settings', tok.principal, {
    provider: 'razorpay',
    ...KEYS,
    onlineFee: { kind: 'percent', basisPoints: 150 },
  });
  expect(gw.statusCode, gw.body).toBe(200);
  await setFlag('fees.parent_view', true);
  await setFlag('fees.online_payments', true);
});

afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  // Other suites look up fee notifications across the school; leave none behind.
  await t.db.notification.deleteMany({ where: { type: { startsWith: 'fees.' } } });
  await setFlag('fees.online_payments', false);
  await setFlag('fees.parent_view', false);
  await resetSchoolData(t.db);
  await t.close();
});

async function counter(i: number, e: Extract<Ev, { mode: CounterMode }>) {
  const r = await api('POST', '/fees/payments', tok[e.who], {
    studentId: kids[e.s],
    yearId,
    amountPaise: e.amt,
    mode: e.mode,
    idempotencyKey: randomUUID(),
    ...(e.ref ? { reference: e.ref } : {}),
    ...(e.mode === 'cheque' ? { bankName: 'SBI', instrumentDate: day(i) } : {}),
  });
  expect(r.statusCode, r.body).toBe(201);
  const id = r.json().id as string;
  const after = CLEARS_AFTER[e.mode];
  if (after !== undefined)
    waiting.push({
      id,
      on: i + after,
      who: e.who,
      mode: e.mode,
      amt: e.amt,
      ref: e.ref!,
      line: e.mode === 'cheque' ? `CHQ DEP ${e.ref} SBI` : `NEFT-${e.ref}-PARENT`,
    });
  else log.receipts.push({ id, day: i, mode: e.mode, amt: e.amt, fee: 0 });
  if (e.mode === 'upi')
    log.bankLines.push({
      day: i,
      narration: `UPI/${e.ref}/SCHOOL FEES`,
      ref: e.ref!,
      paise: e.amt,
    });
  if (e.cancel) {
    const c = await api('POST', `/fees/payments/${id}/cancel`, tok.principal, {
      reason: 'Taken twice by mistake; cash handed back',
    });
    expect(c.statusCode, c.body).toBe(200);
    log.cancelled.push(id);
  }
  return id;
}

async function online(i: number, e: Extract<Ev, { who: 'parent' }>) {
  const parent = await parentLogin(PHONES(e.s));
  const studentId = kids[e.s]!;
  const opts = (await api('GET', `/fees/children/${studentId}`, parent)).json().online.options;
  const pick = e.upTo === 'first' ? opts[0] : opts.at(-1);
  const o = await api('POST', `/fees/children/${studentId}/online-orders`, parent, {
    upToDueId: pick.dueId,
    idempotencyKey: randomUUID(),
  });
  expect(o.statusCode, o.body).toBe(201);
  const order = o.json();
  const paid = rzp.pay(order.checkout.providerOrderId, { method: 'upi' });
  if (e.via === 'callback') {
    const c = await api(
      'POST',
      `/fees/children/${studentId}/online-orders/${order.orderId}/confirm`,
      parent,
      { providerPaymentId: paid.paymentId, signature: paid.signature },
    );
    expect(c.statusCode, c.body).toBe(200);
  } else {
    const w = rzp.webhook('order.paid', { payment: rzp.payments.get(paid.paymentId)! });
    const h = await t.app.inject({
      method: 'POST',
      url: `/api/v1/fees/online/webhooks/razorpay/${TEST_SCHOOL}`,
      headers: w.headers,
      payload: w.body,
    });
    expect(h.statusCode, h.body).toBe(200);
  }
  const p = await t.db.feePayment.findFirstOrThrow({
    where: { reference: paid.paymentId, status: 'paid' },
  });
  expect(p).toMatchObject({ mode: 'online', gatewayMethod: 'upi', amountPaise: pick.duesPaise });
  log.receipts.push({ id: p.id, day: i, mode: 'online', amt: p.amountPaise, fee: p.feePaise });
  log.onlinePayments.push({ id: p.id, day: i, total: p.amountPaise + p.feePaise });
}

/** Day end for one collector: bank the drawer every third day (and on the last), then close. */
async function dayEnd(i: number, who: Who) {
  let book = (await api('GET', `/fees/cashbook?day=${day(i)}`, tok[who])).json().mine;
  if ((i % 3 === 2 || i === DAYS - 1) && book.expectedPaise > 0) {
    const note = `Slip ${++log.slip}`;
    const out = await api('POST', '/fees/cashbook/cash-outs', tok[who], {
      kind: 'bank_deposit',
      amountPaise: book.expectedPaise,
      note,
    });
    expect(out.statusCode, out.body).toBe(200);
    log.bankLines.push({
      day: i,
      narration: `BY CASH DEP ${note.replace(' ', '').toUpperCase()}`,
      ref: '',
      paise: book.expectedPaise,
    });
    log.deposits += book.expectedPaise;
    book = out.json().mine;
  }
  const close = await api('POST', '/fees/cashbook/close', tok[who], {
    day: day(i),
    countedPaise: book.expectedPaise,
  });
  expect(close.statusCode, close.body).toBe(200);
  expect(close.json().mine).toMatchObject({ status: 'closed', differencePaise: 0 });
}

describe('Phase 3 exit: a full month of fees', () => {
  it('thirty school days of collection, banking and day-end closing', async () => {
    for (let i = 0; i < DAYS; i++) {
      await goTo(i);
      for (const e of SCHEDULE[i] ?? []) {
        if (e.who === 'parent') await online(i, e);
        else await counter(i, e);
      }
      // Seen in the bank: the collector marks it cleared and the receipt is numbered.
      for (const w of waiting.filter((x) => x.on === i)) {
        const c = await api('POST', `/fees/payments/${w.id}/clear`, tok[w.who]);
        expect(c.statusCode, c.body).toBe(200);
        log.receipts.push({ id: w.id, day: i, mode: w.mode, amt: w.amt, fee: 0 });
        log.bankLines.push({ day: i, narration: w.line, ref: w.ref, paise: w.amt });
      }
      for (const who of ['acc', 'office'] as const) await dayEnd(i, who);
    }

    // Card swipes settle the next day as one batch, less the bank's charges.
    const cards = new Map<number, typeof log.receipts>();
    for (const r of log.receipts.filter((x) => x.mode === 'card'))
      cards.set(r.day, [...(cards.get(r.day) ?? []), r]);
    for (const [d, rs] of cards) {
      const sum = rs.reduce((s, r) => s + r.amt, 0);
      const narration = `CARD SETTLEMENT BATCH ${String(d).padStart(4, '0')}`;
      log.bankLines.push({ day: d + 1, narration, ref: '', paise: sum - CHARGES(sum) });
      log.cardBatches.push({ line: narration, ids: rs.map((r) => r.id) });
    }
    // Razorpay settles each online payment (dues + convenience fee) the next day, less its fee.
    for (const p of log.onlinePayments)
      log.bankLines.push({
        day: p.day + 1,
        narration: `RAZORPAY SETTLEMENT ${p.id.slice(0, 8).toUpperCase()}`,
        ref: '',
        paise: p.total - CHARGES(p.total),
      });
    log.bankLines.push({ day: 25, narration: 'SB INTEREST', ref: '', paise: 4_321 });
  }, 240_000);

  it('every day book closed with no difference, and all the cash reached the bank', async () => {
    const closes = await t.db.feeCashClose.findMany();
    expect(closes).toHaveLength(DAYS * 2);
    expect(closes.every((c) => c.status === 'closed' && c.differencePaise === 0)).toBe(true);
    const cashIn = log.receipts
      .filter((r) => r.mode === 'cash' && !log.cancelled.includes(r.id))
      .reduce((s, r) => s + r.amt, 0);
    expect(log.deposits).toBe(cashIn);
    // The last close leaves nothing in either drawer.
    const last = closes.filter((c) => c.day.toISOString().slice(0, 10) === TODAY);
    expect(last.map((c) => c.countedPaise)).toEqual([0, 0]);
  });

  const net = () =>
    log.receipts.filter((r) => !log.cancelled.includes(r.id)).reduce((s, r) => s + r.amt, 0);

  it('the collection report adds up the same way by every breakdown', async () => {
    const res = await api('GET', `/fees/reports/collection?from=${day(0)}&to=${TODAY}`, tok.acc);
    expect(res.statusCode, res.body).toBe(200);
    const rep = res.json();
    expect(rep.totals).toMatchObject({ cancelledCount: 1, cancelledPaise: T1, netPaise: net() });
    const total = (b: Array<{ netPaise: number }>) => b.reduce((s, x) => s + x.netPaise, 0);
    for (const k of ['byDay', 'byMode', 'byCollector', 'byClass', 'byHead'])
      expect(total(rep[k]), k).toBe(net());
    const mode = (m: string) => rep.byMode.find((b: { key: string }) => b.key === m)?.netPaise ?? 0;
    for (const m of ['cash', 'upi', 'card', 'cheque', 'bank_transfer', 'online'])
      expect(mode(m), m).toBe(
        log.receipts
          .filter((r) => r.mode === m && !log.cancelled.includes(r.id))
          .reduce((s, r) => s + r.amt, 0),
      );
    // Every receipt and the cancellation are in the CSV rows.
    expect(
      rep.entries.reduce((s: number, e: { amountPaise: number }) => s + e.amountPaise, 0),
    ).toBe(net());
  });

  it("the students' ledgers hold exactly what was collected", async () => {
    let paid = 0;
    let credit = 0;
    for (const id of kids) {
      const d = (await api('GET', `/fees/students/${id}/dues`, tok.acc)).json();
      expect(d.pendingPaise).toBe(0);
      paid += d.dues.reduce((s: number, x: { paidPaise: number }) => s + x.paidPaise, 0);
      credit += d.creditPaise;
      expect(d.balancePaise).toBe(
        d.dues.reduce((s: number, x: { outstandingPaise: number }) => s + x.outstandingPaise, 0) -
          d.creditPaise,
      );
    }
    expect(credit).toBe(25_075);
    expect(paid + credit).toBe(net());
  });

  it('the bank statement reconciles to the paisa', async () => {
    const lines = [...log.bankLines]
      .sort((a, b) => a.day - b.day)
      .map(
        (l) =>
          `${bankDate(day(l.day))},${bankDate(day(l.day))},${l.narration},${l.ref},,${(l.paise / 100).toFixed(2)},`,
      );
    const file = Buffer.from(
      [
        'Account Name,EakPustak School',
        'Account Number,XXXX4321',
        '',
        'Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance',
        ...lines,
        ',,** End of statement **,,,,',
      ].join('\n'),
    ).toString('base64');
    const up = await api('POST', '/fees/reconciliation/statements', tok.acc, {
      fileName: 'month.csv',
      file,
    });
    expect(up.statusCode, up.body).toBe(200);
    // UPI and transfers by UTR, the cheque by number, cash deposits by slip: all on their own.
    const exact = log.bankLines.filter(
      (l) => l.ref || l.narration.startsWith('BY CASH DEP'),
    ).length;
    expect(up.json()).toMatchObject({ added: log.bankLines.length, autoMatched: exact });

    const view = async () => (await api('GET', '/fees/reconciliation?status=all', tok.acc)).json();
    const line = async (narration: string) =>
      (await view()).lines.find((l: { narration: string }) => l.narration === narration);
    for (const b of log.cardBatches) {
      const l = await line(b.line);
      const m = await api('POST', `/fees/reconciliation/lines/${l.id}/match`, tok.acc, {
        items: b.ids.map((id) => ({ kind: 'receipt', id })),
      });
      expect(m.statusCode, m.body).toBe(200);
    }
    for (const p of log.onlinePayments) {
      const l = await line(`RAZORPAY SETTLEMENT ${p.id.slice(0, 8).toUpperCase()}`);
      const m = await api('POST', `/fees/reconciliation/lines/${l.id}/match`, tok.acc, {
        items: [{ kind: 'receipt', id: p.id }],
      });
      expect(m.statusCode, m.body).toBe(200);
    }
    const interest = await line('SB INTEREST');
    expect(
      (
        await api('POST', `/fees/reconciliation/lines/${interest.id}/explain`, tok.acc, {
          note: 'Bank interest, not fees',
        })
      ).statusCode,
    ).toBe(200);

    const v = await view();
    expect(v.counts).toEqual({
      unmatched: 0,
      matched: log.bankLines.length - 1,
      explained: 1,
      missing: 0,
    });
    // Everything collected (dues + online convenience fees) = money in the bank + charges kept.
    const matched = v.lines.filter((l: { status: string }) => l.status === 'matched');
    const inBank = matched.reduce(
      (s: number, l: { amountPaise: number; chargesPaise: number }) =>
        s + l.amountPaise + l.chargesPaise,
      0,
    );
    const fees = log.receipts.reduce((s, r) => s + r.fee, 0);
    expect(fees).toBeGreaterThan(0);
    expect(inBank).toBe(net() + fees);
  });

  it('a parent who paid by UPI sees the installment paid and the receipt', async () => {
    const studentId = kids[10]!;
    const parent = await parentLogin(PHONES(10));
    const f = (await api('GET', `/fees/children/${studentId}`, parent)).json();
    expect(f.installments[0].outstandingPaise).toBe(0);
    const p = log.onlinePayments[0]!;
    const r = await api('GET', `/fees/children/${studentId}/receipts/${p.id}`, parent);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ mode: 'online', gateway: 'razorpay' });
  });
});
