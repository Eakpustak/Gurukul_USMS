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

/** 1×1 PNG. */
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** Payroll slice 3 (payroll.md §13 (3)–(4), (11)–(15)): the monthly run, approval and payslips. */
let t: TestApp;
const SINCE = new Date();
let admin: string;
let acc: string;
let principal: string;
let teacher: { token: string; id: string };
let otherTeacher: string;
const staff = {} as Record<'Meena' | 'Ravi' | 'Gopal', string>;
let basic: string;
let hra: string;
let welfare: string;

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const TODAY = todayIst();
const nextMonth = (() => {
  const d = new Date(`${TODAY.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 7);
})();
const DAYS = (() => {
  const [y, m] = nextMonth.split('-').map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
})();
/** The first Monday of next month. */
const MON = (() => {
  let d = `${nextMonth}-01`;
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDays(d, 1);
  return d;
})();
/** An earning with 2 days of the month unpaid, rounded to the rupee. */
const cut = (paise: number) => Math.round((paise * (DAYS - 2)) / DAYS / 100) * 100;

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.headers['content-type']?.toString().includes('json') ? res.json() : res;
};
type Line = { id: string; staff: { id: string } } & Record<string, unknown>;
const lineOf = (v: { lines: Line[] }, id: string) => v.lines.find((l) => l.staff.id === id)!;
const view = () => ok(api('GET', `/payroll/runs/month/${nextMonth}`, acc));

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  await t.db.staffLeave.deleteMany();
  await t.db.staffLeaveType.deleteMany();
  for (const k of ['staff', 'leave', 'payroll']) await setModule(t, k, true);
  // Staff made by earlier test files aren't part of this payroll.
  await t.db.staff.updateMany({ where: { status: 'active' }, data: { status: 'left' } });
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  const tu = await createUser(t.db, 'teacher');
  teacher = { token: (await login(t.app, tu.email)).token, id: tu.id };
  const ou = await createUser(t.db, 'teacher');
  otherTeacher = (await login(t.app, ou.email)).token;

  const start = addDays(TODAY, -60);
  const y = Number(start.slice(0, 4));
  await ok(
    api('POST', '/academic-years', admin, {
      label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
      startDate: start,
      endDate: addDays(TODAY, 300),
      makeCurrent: true,
    }),
    201,
  );
  for (const [name, userId] of [
    ['Meena', tu.id],
    ['Ravi', ou.id],
    ['Gopal', null],
  ] as const) {
    const s = await ok(
      api('POST', '/staff', admin, { firstName: name, gender: 'female', designation: 'TGT' }),
      201,
    );
    staff[name] = s.id;
    if (userId) await t.db.staff.update({ where: { id: s.id }, data: { userId } });
  }

  // Pay heads, PF on Basic capped at ₹15,000, PT ₹200 from ₹10,000; ESI off.
  basic = (await ok(api('GET', '/payroll/setup', acc))).heads[0].id;
  await ok(
    api('POST', '/payroll/heads', acc, { name: 'HRA', kind: 'earning', calc: 'percent' }),
    201,
  );
  await ok(
    api('POST', '/payroll/heads', acc, { name: 'Welfare', kind: 'deduction', calc: 'fixed' }),
    201,
  );
  const heads = (await ok(api('GET', '/payroll/setup', acc))).heads as Array<{
    id: string;
    name: string;
  }>;
  hra = heads.find((h) => h.name === 'HRA')!.id;
  welfare = heads.find((h) => h.name === 'Welfare')!.id;
  await ok(
    api('PUT', '/payroll/statutory', acc, {
      pf: {
        on: true,
        employeeBp: 1200,
        employerBp: 1200,
        ceilingPaise: 1_500_000,
        headIds: [basic],
      },
      esi: { on: false, employeeBp: 75, employerBp: 325, ceilingPaise: 2_100_000 },
      pt: { on: true, slabs: [{ fromPaise: 1_000_000, amountPaise: 20_000 }] },
    }),
  );
  await ok(
    api('POST', '/payroll/salaries', acc, {
      staffId: staff.Meena,
      fromMonth: nextMonth,
      lines: [
        { headId: basic, amountPaise: 3_000_000 },
        { headId: hra, percentBp: 1000 },
        { headId: welfare, amountPaise: 20_000 },
      ],
    }),
    201,
  );
  await ok(
    api('POST', '/payroll/salaries', acc, {
      staffId: staff.Ravi,
      fromMonth: nextMonth,
      lines: [{ headId: basic, amountPaise: 2_000_000 }],
    }),
    201,
  );

  // Casual leave 1 day a year; Meena takes 3 school days next month → the last 2 without pay.
  const type = (
    await ok(api('POST', '/leave/types', admin, { name: 'Casual leave', daysPerYear: 1 }), 201)
  ).id;
  const req = await ok(
    api('POST', '/leave/requests', admin, {
      staffId: staff.Meena,
      typeId: type,
      fromDate: MON,
      toDate: addDays(MON, 2),
      reason: 'Family function',
    }),
    201,
  );
  expect(
    (await ok(api('POST', `/leave/requests/${req.id}/approve`, principal, {}))).unpaidDays,
  ).toBe(2);
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('payroll — the monthly run (slice 3)', () => {
  it('the accountant prepares the month: days without pay from leave cut each earning', async () => {
    expect((await view()).run).toBeNull();
    await ok(api('POST', '/payroll/runs', principal, { month: nextMonth }), 403);
    const v = await ok(api('POST', '/payroll/runs', acc, { month: nextMonth }));
    expect(v.run).toMatchObject({ status: 'draft', totals: { staff: 2 } });
    expect(v.run.noSalary.map((x: { id: string }) => x.id)).toEqual([staff.Gopal]);
    const earned = cut(3_000_000) + cut(300_000);
    expect(lineOf(v, staff.Meena)).toMatchObject({
      daysInMonth: DAYS,
      unpaidHalves: 4,
      grossPaise: 3_300_000,
      earnedPaise: earned,
      lwpPaise: 3_300_000 - earned,
      pfWagesPaise: 1_500_000,
      pfPaise: 180_000,
      pfEmployerPaise: 180_000,
      ptPaise: 20_000,
      tdsPaise: 0,
      deductionsPaise: 20_000 + 180_000 + 20_000,
      netPaise: earned - 220_000,
    });
    expect(lineOf(v, staff.Ravi)).toMatchObject({
      unpaidHalves: 0,
      earnedPaise: 2_000_000,
      netPaise: 2_000_000 - 180_000 - 20_000,
    });
  });

  it('TDS and a month’s own PT are typed per person; working it out again keeps them', async () => {
    const meena = lineOf(await view(), staff.Meena);
    let v = await ok(
      api('PUT', `/payroll/runs/lines/${meena.id}`, acc, { tdsPaise: 100_000, ptPaise: 30_000 }),
    );
    expect(lineOf(v, staff.Meena)).toMatchObject({
      tdsPaise: 100_000,
      ptPaise: 30_000,
      ptTyped: true,
      deductionsPaise: 20_000 + 180_000 + 30_000 + 100_000,
    });
    const tooMuch = await api('PUT', `/payroll/runs/lines/${meena.id}`, acc, {
      tdsPaise: 50_000_000,
      ptPaise: null,
    });
    expect(tooMuch.statusCode).toBe(400);
    v = await ok(
      api('PUT', `/payroll/runs/lines/${meena.id}`, acc, { tdsPaise: 100_000, ptPaise: null }),
    );
    expect(lineOf(v, staff.Meena)).toMatchObject({ ptPaise: 20_000, ptTyped: false });

    // Ravi's salary is corrected; working the month out again picks it up and keeps Meena's TDS.
    const ravi = (await ok(api('GET', `/payroll/salaries/staff/${staff.Ravi}`, acc))).data[0];
    await ok(
      api('PUT', `/payroll/salaries/${ravi.id}`, acc, {
        lines: [{ headId: basic, amountPaise: 2_100_000 }],
      }),
    );
    v = await ok(api('POST', '/payroll/runs', acc, { month: nextMonth }));
    expect(lineOf(v, staff.Ravi).earnedPaise).toBe(2_100_000);
    expect(lineOf(v, staff.Meena).tdsPaise).toBe(100_000);
  });

  it('payslips wait for the principal, who approves and locks the month; staff are told', async () => {
    const v = await view();
    await ok(api('GET', `/payroll/runs/${v.run.id}/payslips.pdf`, acc), 409);
    await ok(api('POST', `/payroll/runs/${v.run.id}/approve`, acc), 403);
    const a = await ok(api('POST', `/payroll/runs/${v.run.id}/approve`, principal));
    expect(a.run).toMatchObject({ status: 'approved' });
    expect(a.run.approvedAt).toBeTruthy();
    const bell = await t.db.notification.findMany({
      where: { userId: teacher.id, type: 'payroll.payslip.ready' },
    });
    expect(bell).toHaveLength(1);
    // Locked.
    await ok(api('POST', '/payroll/runs', acc, { month: nextMonth }), 409);
    await ok(
      api('PUT', `/payroll/runs/lines/${lineOf(a, staff.Ravi).id}`, acc, {
        tdsPaise: 1,
        ptPaise: null,
      }),
      409,
    );
    const pdf = await ok(api('GET', `/payroll/runs/${v.run.id}/payslips.pdf`, acc));
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.rawPayload.includes('/Subtype /Image')).toBe(false);
    // The school's logo prints on every slip once there is one.
    await ok(api('PUT', '/settings/logo', admin, { fileName: 'logo.png', file: PNG }));
    const withLogo = await ok(api('GET', `/payroll/runs/${v.run.id}/payslips.pdf`, acc));
    expect(withLogo.rawPayload.includes('/Subtype /Image')).toBe(true);
  });

  it('staff see and download only their own payslips', async () => {
    const mine = await ok(api('GET', '/payroll/my/payslips', teacher.token));
    expect(mine.staff.id).toBe(staff.Meena);
    expect(mine.data).toHaveLength(1);
    expect(mine.data[0]).toMatchObject({ month: nextMonth });
    const runId = mine.data[0].runId;
    const pdf = await ok(api('GET', `/payroll/my/payslips/${runId}.pdf`, teacher.token));
    expect(pdf.headers['content-type']).toBe('application/pdf');
    // Ravi's login sees his own, never Meena's month for him from another link.
    const ravi = await ok(api('GET', '/payroll/my/payslips', otherTeacher));
    expect(ravi.staff.id).toBe(staff.Ravi);
    await ok(api('GET', '/payroll/salaries', teacher.token), 403);
    await ok(api('GET', `/payroll/runs/month/${nextMonth}`, teacher.token), 403);
  });

  it('the principal reopens an approved month with a reason; it is audited', async () => {
    const v = await view();
    await ok(api('POST', `/payroll/runs/${v.run.id}/reopen`, acc, { reason: 'TDS wrong' }), 403);
    await ok(api('POST', `/payroll/runs/${v.run.id}/reopen`, principal, { reason: '' }), 400);
    const r = await ok(
      api('POST', `/payroll/runs/${v.run.id}/reopen`, principal, {
        reason: 'Meena’s TDS was wrong',
      }),
    );
    expect(r.run).toMatchObject({ status: 'draft', reopenReason: 'Meena’s TDS was wrong' });
    await ok(
      api('PUT', `/payroll/runs/lines/${lineOf(r, staff.Meena).id}`, acc, {
        tdsPaise: 80_000,
        ptPaise: null,
      }),
    );
    await ok(api('POST', `/payroll/runs/${v.run.id}/approve`, principal));
    const actions = (
      await t.db.auditLog.findMany({
        where: { entityId: v.run.id, at: { gte: SINCE } },
        orderBy: { at: 'asc' },
      })
    ).map((a) => a.action);
    expect(actions).toEqual([
      'payroll.run.prepare',
      'payroll.run.refresh',
      'payroll.run.approve',
      'payroll.run.reopen',
      'payroll.run.approve',
    ]);
    expect((await ok(api('GET', '/payroll/runs', principal))).data[0]).toMatchObject({
      month: nextMonth,
      status: 'approved',
    });
  });
});

describe('payroll — paying (slice 4)', () => {
  it('bank accounts are sealed; only the last 4 digits are shown or audited', async () => {
    const list = await ok(api('GET', '/payroll/bank-accounts', acc));
    expect(list.canSeal).toBe(true);
    expect(
      list.data.find((x: { staff: { id: string } }) => x.staff.id === staff.Meena).account,
    ).toBeNull();
    await ok(api('GET', '/payroll/bank-accounts', teacher.token), 403);
    const body = { holderName: 'Meena', accountNo: '123456789012', ifsc: 'sbin0001234' };
    await ok(api('PUT', `/payroll/bank-accounts/${staff.Meena}`, principal, body), 403);
    const bad = await api('PUT', `/payroll/bank-accounts/${staff.Meena}`, acc, {
      ...body,
      ifsc: 'SBIN1234',
    });
    expect(bad.statusCode).toBe(400);
    await ok(api('PUT', `/payroll/bank-accounts/${staff.Meena}`, acc, body));
    const res = await api('GET', '/payroll/bank-accounts', acc);
    expect(res.body).not.toContain('123456789012');
    expect(
      res.json().data.find((x: { staff: { id: string } }) => x.staff.id === staff.Meena).account,
    ).toMatchObject({ holderName: 'Meena', ifsc: 'SBIN0001234', last4: '9012' });
    const row = await t.db.payBankAccount.findFirstOrThrow({ where: { staffId: staff.Meena } });
    expect(row.accountSealed.startsWith('v1.')).toBe(true);
    expect(row.accountSealed).not.toContain('123456789012');
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'payroll.bank.create', entityId: staff.Meena, at: { gte: SINCE } },
    });
    expect(JSON.stringify(audit)).not.toContain('123456789012');
    expect(audit.after).toMatchObject({ accountLast4: '9012' });
  });

  it('the bank file lists unpaid people with bank details, with the full number; audited', async () => {
    const v = await view();
    await ok(api('GET', `/payroll/runs/${v.run.id}/bank.csv`, principal), 403);
    const res = await ok(api('GET', `/payroll/runs/${v.run.id}/bank.csv`, acc));
    expect(res.headers['content-type']).toContain('text/csv');
    const rows = res.body.trim().split('\r\n');
    expect(rows).toHaveLength(2);
    const meena = lineOf(v, staff.Meena);
    expect(rows[1]).toBe(
      `Meena,123456789012,SBIN0001234,${((meena.netPaise as number) / 100).toFixed(2)},Salary ${new Date(`${nextMonth}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })},${(meena.staff as { employeeCode?: string }).employeeCode ?? ''}`,
    );
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'payroll.run.bank_file', entityId: v.run.id, at: { gte: SINCE } },
    });
    expect(JSON.stringify(audit)).not.toContain('123456789012');
    expect(audit.after).toMatchObject({ people: 1 });
  });

  it('people are marked paid by bank, cheque or cash; the month is Paid once everyone is', async () => {
    const v = await view();
    const meena = lineOf(v, staff.Meena);
    const ravi = lineOf(v, staff.Ravi);
    await ok(
      api('POST', `/payroll/runs/${v.run.id}/pay`, principal, {
        paidOn: TODAY,
        lines: [{ lineId: meena.id, mode: 'cash' }],
      }),
      403,
    );
    const noRef = await api('POST', `/payroll/runs/${v.run.id}/pay`, acc, {
      paidOn: TODAY,
      lines: [{ lineId: ravi.id, mode: 'cheque' }],
    });
    expect(noRef.statusCode).toBe(400);
    expect(noRef.body).toContain('lines.0.ref');
    await ok(
      api('POST', `/payroll/runs/${v.run.id}/pay`, acc, {
        paidOn: addDays(TODAY, 1),
        lines: [{ lineId: meena.id, mode: 'cash' }],
      }),
      400,
    );
    let p = await ok(
      api('POST', `/payroll/runs/${v.run.id}/pay`, acc, {
        paidOn: TODAY,
        lines: [{ lineId: meena.id, mode: 'bank', ref: 'UTR0001' }],
      }),
    );
    expect(p.run.status).toBe('approved');
    expect(lineOf(p, staff.Meena).paid).toMatchObject({
      mode: 'bank',
      ref: 'UTR0001',
      paidOn: TODAY,
    });
    expect(lineOf(p, staff.Meena).bankLast4).toBe('9012');
    // Part paid: no reopening; Meena can't be paid twice; the bank file has nobody left.
    await ok(
      api('POST', `/payroll/runs/${v.run.id}/reopen`, principal, { reason: 'Too late now' }),
      409,
    );
    await ok(
      api('POST', `/payroll/runs/${v.run.id}/pay`, acc, {
        paidOn: TODAY,
        lines: [{ lineId: meena.id, mode: 'cash' }],
      }),
      409,
    );
    await ok(api('GET', `/payroll/runs/${v.run.id}/bank.csv`, acc), 409);
    p = await ok(
      api('POST', `/payroll/runs/${v.run.id}/pay`, acc, {
        paidOn: TODAY,
        lines: [{ lineId: ravi.id, mode: 'cheque', ref: '000123' }],
      }),
    );
    expect(p.run.status).toBe('paid');
    const audit = await t.db.auditLog.findMany({
      where: { action: 'payroll.run.pay', entityId: v.run.id, at: { gte: SINCE } },
      orderBy: { at: 'asc' },
    });
    expect(audit.map((a) => (a.after as { monthPaid: boolean }).monthPaid)).toEqual([false, true]);
  });
});
