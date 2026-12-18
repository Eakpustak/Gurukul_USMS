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

/**
 * Phase 8 exit check (docs/PHASES.md): a month-end payroll run with payslips, and the
 * income-vs-expense view, through the same endpoints the school's people use.
 *
 * This month at Green Valley: Class 5-A's Asha and Bilal owe Term 1 (₹15,000 each). Asha pays
 * ₹10,000 cash and later ₹2,000 that is cancelled ("entered twice"); Bilal pays ₹16,000 by UPI
 * and his extra ₹1,000 is refunded in cash. The accountant records electricity (₹4,000, counts at
 * once), a ₹12,000 repair the principal approves and ₹500 of stationery that is cancelled. The
 * office keeps the staff register (Meena late once). Next month Meena (₹30,000 Basic + 10 % HRA)
 * takes three days of casual leave with one day left, so two are without pay; Ravi is on ₹20,000.
 * PF is 12 % up to ₹15,000 on Basic. The accountant prepares the month, the principal approves it,
 * Meena is told and downloads her payslip, and the accountant pays both. Income vs expense for the
 * two months then matches a hand count to the paisa, and the service book shows Meena's salary.
 */
let t: TestApp;
const SINCE = new Date();
const tok = {} as Record<'admin' | 'principal' | 'acc' | 'office', string>;
let meena: { token: string; userId: string; staffId: string };
let ravi: string;
let yearId: string;
const kids = {} as Record<'Asha' | 'Bilal', string>;

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const TODAY = todayIst();
const MONTH = TODAY.slice(0, 7);
const NEXT = (() => {
  const d = new Date(`${MONTH}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 7);
})();
const DAYS = (() => {
  const [y, m] = NEXT.split('-').map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
})();
const MON = (() => {
  let d = `${NEXT}-01`;
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDays(d, 1);
  return d;
})();
/** An earning with 2 of the month's days unpaid, rounded to the rupee (payroll.md §13 (4)). */
const cut = (paise: number) => Math.round((paise * (DAYS - 2)) / DAYS / 100) * 100;

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.headers['content-type']?.toString().includes('json') ? res.json() : res;
};
const feePay = async (name: 'Asha' | 'Bilal', amountPaise: number, mode = 'cash') =>
  (
    await ok(
      api('POST', '/fees/payments', tok.acc, {
        studentId: kids[name],
        yearId,
        amountPaise,
        mode,
        idempotencyKey: randomUUID(),
      }),
      201,
    )
  ).id as string;

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  await t.db.staffLeave.deleteMany();
  await t.db.staffLeaveType.deleteMany();
  for (const m of [
    'academics',
    'students',
    'staff',
    'fees',
    'leave',
    'payroll',
    'expenses',
    'staff-attendance',
    'service-book',
    'reports',
  ])
    await setModule(t, m, true);
  tok.admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  tok.principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  tok.acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  tok.office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const mu = await createUser(t.db, 'teacher');
  meena = { token: (await login(t.app, mu.email)).token, userId: mu.id, staffId: '' };

  const start = addDays(TODAY, -150);
  const y = Number(start.slice(0, 4));
  yearId = (
    await ok(
      api('POST', '/academic-years', tok.admin, {
        label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
        startDate: start,
        endDate: addDays(start, 364),
        makeCurrent: true,
      }),
      201,
    )
  ).id;
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('Phase 8 exit: people and money back-office', () => {
  it('this month: fees taken, one receipt cancelled, extra credit refunded', async () => {
    await ok(
      api('POST', '/academics/classes/quick-setup', tok.admin, {
        classes: [{ name: '5', sections: ['A'] }],
      }),
    );
    const c5 = (await ok(api('GET', '/academics/classes', tok.admin))).data[0];
    let roll = 1;
    for (const name of ['Asha', 'Bilal'] as const) {
      const s = await ok(
        api('POST', '/students', tok.admin, {
          admittedOn: '2020-04-01',
          student: { firstName: name, gender: 'female', dob: '2015-01-01' },
          guardians: [{ name: `Parent of ${name}`, phone: `90000001${roll}0`, relation: 'mother' }],
          enrollment: { sectionId: c5.sections[0].id, rollNo: roll++ },
        }),
        201,
      );
      kids[name] = s.id;
    }
    const head = async (name: string) =>
      (await ok(api('POST', '/fees/heads', tok.acc, { name, frequency: 'annual' }), 201))
        .id as string;
    const tuition = await head('Tuition fee');
    const bus = await head('Bus fee');
    await ok(
      api('PUT', `/fees/structures/${c5.id}`, tok.acc, {
        items: [
          { headId: tuition, amountPaise: 1_200_000 },
          { headId: bus, amountPaise: 300_000 },
        ],
      }),
    );
    const term1 = (
      await ok(
        api('POST', '/fees/installments', tok.acc, {
          yearId,
          name: 'Term 1',
          dueOn: addDays(TODAY, -100),
        }),
        201,
      )
    ).id;
    for (const h of [tuition, bus])
      await ok(
        api('PUT', `/fees/plan/${h}`, tok.acc, {
          yearId,
          installments: [{ installmentId: term1, periods: 1 }],
        }),
      );
    await ok(api('POST', `/fees/installments/${term1}/raise`, tok.acc));

    await feePay('Asha', 1_000_000);
    await feePay('Bilal', 1_600_000, 'upi');
    const twice = await feePay('Asha', 200_000);
    await ok(
      api('POST', `/fees/payments/${twice}/cancel`, tok.principal, { reason: 'Entered twice' }),
    );
    const refund = await ok(
      api('POST', '/fees/refunds', tok.acc, {
        studentId: kids.Bilal,
        yearId,
        amountPaise: 100_000,
        mode: 'cash',
        reason: 'Paid extra',
      }),
      201,
    );
    await ok(
      api('POST', `/fees/refunds/${refund.id}/decide`, tok.principal, { decision: 'approve' }),
    );
    await ok(api('POST', `/fees/refunds/${refund.id}/pay`, tok.acc, {}));
  });

  it('this month: expenses recorded with the principal approving the big one', async () => {
    const cats = (await ok(api('POST', '/expenses/categories/starters', tok.acc))).categories;
    const cat = (n: string) => cats.find((c: { name: string }) => c.name.startsWith(n)).id;
    const spend = (categoryId: string, payee: string, amountPaise: number, mode = 'cash') =>
      ok(
        api('POST', '/expenses', tok.acc, {
          spentOn: TODAY,
          categoryId,
          payee,
          amountPaise,
          mode,
          ref: mode === 'cash' ? null : 'UTR1234',
          bill: {
            fileName: 'bill.png',
            file: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          },
        }),
        201,
      );
    expect((await spend(cat('Electricity'), 'TPCODL', 400_000, 'bank')).status).toBe('counted');
    const repair = await spend(cat('Repairs'), 'Sahoo Electricals', 1_200_000);
    expect(repair.status).toBe('pending');
    await ok(api('POST', `/expenses/${repair.id}/approve`, tok.acc, {}), 403);
    await ok(api('POST', `/expenses/${repair.id}/approve`, tok.principal, {}));
    const pens = await spend(cat('Stationery'), 'Kalinga Stationers', 50_000);
    await ok(api('POST', `/expenses/${pens.id}/cancel`, tok.acc, { reason: 'Returned the pens' }));
  });

  it('staff: on the register, in the service book, on leave next month', async () => {
    const add = async (firstName: string) =>
      (
        await ok(
          api('POST', '/staff', tok.admin, {
            firstName,
            gender: 'female',
            designation: 'TGT',
            joinedOn: '2020-06-15',
          }),
          201,
        )
      ).id as string;
    meena.staffId = await add('Meena');
    ravi = await add('Ravi');
    await t.db.staff.update({ where: { id: meena.staffId }, data: { userId: meena.userId } });

    // The office marks the last school day before today; Meena came late.
    let day = addDays(TODAY, -1);
    while ((await ok(api('GET', `/staff-attendance/day?date=${day}`, tok.office))).closed)
      day = addDays(day, -1);
    await ok(
      api('PUT', '/staff-attendance/day', tok.office, {
        date: day,
        marks: [
          { staffId: meena.staffId, mark: 'late', note: 'Bus late' },
          { staffId: ravi, mark: 'present' },
        ],
      }),
    );
    const month = await ok(
      api('GET', `/staff-attendance/month?month=${day.slice(0, 7)}`, tok.principal),
    );
    expect(
      month.rows.find((r: { staff: { id: string } }) => r.staff.id === meena.staffId),
    ).toMatchObject({
      late: 1,
    });

    // Casual leave, 1 day a year; Meena takes Mon–Wed next month → 2 days without pay.
    const type = (
      await ok(
        api('POST', '/leave/types', tok.admin, { name: 'Casual leave', daysPerYear: 1 }),
        201,
      )
    ).id;
    const req = await ok(
      api('POST', '/leave/requests', meena.token, {
        typeId: type,
        fromDate: MON,
        toDate: addDays(MON, 2),
        reason: 'Family function',
      }),
      201,
    );
    expect(
      (await ok(api('POST', `/leave/requests/${req.id}/approve`, tok.principal, {}))).unpaidDays,
    ).toBe(2);
  });

  it('month-end payroll: prepared, approved, payslips, paid', async () => {
    const setup = await ok(api('GET', '/payroll/setup', tok.acc));
    const basic = setup.heads.find((h: { isBasic: boolean }) => h.isBasic).id;
    await ok(
      api('POST', '/payroll/heads', tok.acc, {
        name: 'HRA',
        kind: 'earning',
        calc: 'percent',
      }),
      201,
    );
    const hra = (await ok(api('GET', '/payroll/setup', tok.acc))).heads.find(
      (h: { name: string }) => h.name === 'HRA',
    ).id;
    await ok(
      api('PUT', '/payroll/statutory', tok.acc, {
        pf: {
          on: true,
          employeeBp: 1200,
          employerBp: 1200,
          ceilingPaise: 1_500_000,
          headIds: [basic],
        },
        esi: { on: false, employeeBp: 75, employerBp: 325, ceilingPaise: 2_100_000 },
        pt: { on: false, slabs: [] },
      }),
    );
    for (const [staffId, lines] of [
      [
        meena.staffId,
        [
          { headId: basic, amountPaise: 3_000_000 },
          { headId: hra, percentBp: 1000 },
        ],
      ],
      [ravi, [{ headId: basic, amountPaise: 2_000_000 }]],
    ] as const)
      await ok(api('POST', '/payroll/salaries', tok.acc, { staffId, fromMonth: NEXT, lines }), 201);

    await ok(api('POST', '/payroll/runs', tok.principal, { month: NEXT }), 403);
    const v = await ok(api('POST', '/payroll/runs', tok.acc, { month: NEXT }));
    const line = (id: string) => v.lines.find((l: { staff: { id: string } }) => l.staff.id === id);
    const earned = cut(3_000_000) + cut(300_000);
    expect(line(meena.staffId)).toMatchObject({
      unpaidHalves: 4,
      grossPaise: 3_300_000,
      earnedPaise: earned,
      pfPaise: 180_000,
      pfEmployerPaise: 180_000,
      netPaise: earned - 180_000,
    });
    expect(line(ravi)).toMatchObject({ earnedPaise: 2_000_000, netPaise: 1_820_000 });

    // Not counted until approved.
    let r = await ok(api('GET', `/reports/income-expense?from=${NEXT}&to=${NEXT}`, tok.acc));
    expect(r.totals.expense.salariesPaise).toBe(0);

    await ok(api('POST', `/payroll/runs/${v.run.id}/approve`, tok.acc), 403);
    await ok(api('POST', `/payroll/runs/${v.run.id}/approve`, tok.principal));
    const bell = await t.db.notification.findMany({
      where: { userId: meena.userId, type: 'payroll.payslip.ready' },
    });
    expect(bell).toHaveLength(1);
    const all = await ok(api('GET', `/payroll/runs/${v.run.id}/payslips.pdf`, tok.acc));
    expect(all.headers['content-type']).toBe('application/pdf');
    const mine = await ok(api('GET', '/payroll/my/payslips', meena.token));
    expect(mine.data).toEqual([
      expect.objectContaining({ month: NEXT, netPaise: earned - 180_000 }),
    ]);
    const pdf = await ok(api('GET', `/payroll/my/payslips/${v.run.id}.pdf`, meena.token));
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');

    await ok(
      api('POST', `/payroll/runs/${v.run.id}/pay`, tok.acc, {
        paidOn: TODAY,
        lines: [
          { lineId: line(meena.staffId).id, mode: 'bank', ref: 'UTR998877' },
          { lineId: line(ravi).id, mode: 'cash' },
        ],
      }),
    );
    expect((await ok(api('GET', `/payroll/runs/month/${NEXT}`, tok.acc))).run.status).toBe('paid');

    r = await ok(api('GET', `/reports/income-expense?from=${NEXT}&to=${NEXT}`, tok.acc));
    expect(r.totals.expense).toMatchObject({
      salariesPaise: earned - 180_000 + 1_820_000,
      employerPaise: 360_000,
    });
  });

  it('income vs expense matches a hand count to the paisa', async () => {
    const r = await ok(
      api('GET', `/reports/income-expense?from=${MONTH}&to=${NEXT}`, tok.principal),
    );
    expect(r.sources).toEqual({ fees: true, expenses: true, payroll: true });
    const earned = cut(3_000_000) + cut(300_000);
    const salaries = earned - 180_000 + 1_820_000;
    const [now, next] = r.months;
    expect(now).toEqual({
      month: MONTH,
      income: { feesPaise: 2_800_000, cancelledPaise: 200_000, netPaise: 2_600_000 },
      expense: {
        byCategory: [
          { name: 'Repairs and maintenance', paise: 1_200_000 },
          { name: 'Electricity and water', paise: 400_000 },
        ],
        expensesPaise: 1_600_000,
        salariesPaise: 0,
        employerPaise: 0,
        feeRefundsPaise: 100_000,
        totalPaise: 1_700_000,
      },
      netPaise: 900_000,
    });
    expect(next).toMatchObject({
      month: NEXT,
      income: { netPaise: 0 },
      expense: { salariesPaise: salaries, employerPaise: 360_000, totalPaise: salaries + 360_000 },
      netPaise: -(salaries + 360_000),
    });
    expect(r.totals.netPaise).toBe(900_000 - salaries - 360_000);

    // The fee side agrees with the fees collection report.
    const coll = await ok(
      api('GET', `/fees/reports/collection?from=${TODAY}&to=${TODAY}`, tok.acc),
    );
    expect(coll.totals).toMatchObject({ paise: 2_800_000, cancelledPaise: 200_000 });

    const saved = await ok(
      api('POST', '/reports/saved', tok.acc, {
        name: 'Month end',
        kind: 'income-expense',
        filters: { from: MONTH, to: NEXT },
      }),
      201,
    );
    expect((await ok(api('GET', '/reports/saved', tok.acc))).data[0]).toMatchObject({
      id: saved.id,
      filters: { from: MONTH, to: NEXT },
    });
    await ok(api('GET', `/reports/income-expense?from=${MONTH}&to=${NEXT}`, tok.office), 403);
  });

  it('the service book shows the salary; Meena sees her own', async () => {
    await ok(
      api('POST', `/service-book/staff/${meena.staffId}/entries`, tok.principal, {
        kind: 'award',
        onDate: TODAY,
        title: 'Best Teacher award',
      }),
      201,
    );
    const b = await ok(api('GET', '/service-book/me', meena.token));
    expect(b.lines.map((l: { kind: string; title: string }) => [l.kind, l.title])).toEqual([
      ['joined', 'Joined as TGT'],
      ['award', 'Best Teacher award'],
      ['salary', 'Salary set at ₹33,000 a month'],
    ]);
  });

  it('every step was audited in order', async () => {
    const actions = (
      await t.db.auditLog.findMany({
        where: {
          at: { gte: SINCE },
          action: {
            in: [
              'expenses.expense.record',
              'expenses.expense.approve',
              'expenses.expense.cancel',
              'staff-attendance.day.mark',
              'payroll.run.prepare',
              'payroll.run.approve',
              'payroll.run.pay',
              'reports.saved.create',
              'service-book.entry.add',
            ],
          },
        },
        orderBy: { at: 'asc' },
      })
    ).map((a) => a.action);
    expect([...new Set(actions)]).toEqual([
      'expenses.expense.record',
      'expenses.expense.approve',
      'expenses.expense.cancel',
      'staff-attendance.day.mark',
      'payroll.run.prepare',
      'payroll.run.approve',
      'payroll.run.pay',
      'reports.saved.create',
      'service-book.entry.add',
    ]);
  });

  it('each Phase 8 module switches off cleanly', async () => {
    for (const [m, url] of [
      ['expenses', `/expenses?month=${MONTH}`],
      ['staff-attendance', '/staff-attendance/day'],
      ['service-book', '/service-book/staff'],
      ['reports', '/reports/saved'],
      ['payroll', '/payroll/runs'],
    ] as const) {
      await setModule(t, m, false);
      const res = await api('GET', url, tok.admin);
      expect(res.statusCode, m).toBe(403);
      expect(res.json().code).toBe('MODULE_DISABLED');
      await setModule(t, m, true);
    }
  });
});
