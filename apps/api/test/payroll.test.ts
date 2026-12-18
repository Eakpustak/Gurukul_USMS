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

/** Payroll slices 1–2 (payroll.md §13 (1)–(2), (5)–(10)): pay heads, templates, salaries, PF/ESI/PT. */
let t: TestApp;
/** Audit entries from earlier test files stay (the log is append-only); count only this file's. */
const SINCE = new Date();
let admin: string;
let acc: string;
let principal: string;
let office: string;
let meena: string;
let ravi: string;
const head = {} as Record<'basic' | 'da' | 'hra' | 'transport' | 'welfare', string>;
let tgt: string;

const THIS = todayIst().slice(0, 7);
const monthAdd = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
const NEXT = monthAdd(THIS, 1);
const LAST = monthAdd(THIS, -1);

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.body ? res.json() : null;
};
const setup = () => ok(api('GET', '/payroll/setup', acc));
const salaries = (month: string) => ok(api('GET', `/payroll/salaries?month=${month}`, acc));
const rowOf = async (month: string, staffId: string) =>
  (await salaries(month)).data.find((r: { staff: { id: string } }) => r.staff.id === staffId);

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const k of ['staff', 'payroll']) await setModule(t, k, true);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const staff = async (firstName: string) =>
    (
      await ok(
        api('POST', '/staff', admin, { firstName, gender: 'female', designation: 'TGT' }),
        201,
      )
    ).id as string;
  meena = await staff('Meena');
  ravi = await staff('Ravi');
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('payroll — pay heads (slice 1)', () => {
  it('Basic is there from the start and stays an earning with a fixed amount', async () => {
    const s = await setup();
    const basic = s.heads.find((h: { isBasic: boolean }) => h.isBasic);
    expect(basic).toMatchObject({ name: 'Basic', kind: 'earning', calc: 'fixed', active: true });
    head.basic = basic.id;
    expect(s.canManage).toBe(true);
    await ok(
      api('PUT', `/payroll/heads/${basic.id}`, acc, {
        name: 'Basic',
        kind: 'earning',
        calc: 'percent',
      }),
      400,
    );
  });

  it('the accountant adds heads; a name used twice is refused; others can’t', async () => {
    const add = (name: string, kind: string, calc: string) =>
      ok(api('POST', '/payroll/heads', acc, { name, kind, calc }), 201);
    await add('DA', 'earning', 'percent');
    await add('HRA', 'earning', 'percent');
    await add('Transport', 'earning', 'fixed');
    await add('Staff welfare', 'deduction', 'fixed');
    const dup = await api('POST', '/payroll/heads', acc, {
      name: 'HRA',
      kind: 'earning',
      calc: 'fixed',
    });
    expect(dup.statusCode).toBe(400);
    expect(dup.json().errors[0].path).toBe('name');
    await ok(
      api('POST', '/payroll/heads', principal, { name: 'X', kind: 'earning', calc: 'fixed' }),
      403,
    );
    await ok(api('GET', '/payroll/setup', office), 403);
    const s = await ok(api('GET', '/payroll/setup', principal));
    expect(s.canManage).toBe(false);
    const id = (n: string) => s.heads.find((h: { name: string }) => h.name === n).id;
    head.da = id('DA');
    head.hra = id('HRA');
    head.transport = id('Transport');
    head.welfare = id('Staff welfare');
  });
});

describe('payroll — templates (slice 1)', () => {
  it('a TGT template works out % lines on its Basic, rounded to the rupee', async () => {
    await ok(
      api('POST', '/payroll/templates', acc, {
        name: 'TGT',
        lines: [{ headId: head.hra, percentBp: 1000 }],
      }),
      400,
    ); // Basic is needed
    await ok(
      api('POST', '/payroll/templates', acc, {
        name: 'TGT',
        lines: [{ headId: head.basic, percentBp: 1000 }],
      }),
      400,
    ); // Basic is a fixed amount
    tgt = (
      await ok(
        api('POST', '/payroll/templates', acc, {
          name: 'TGT',
          lines: [
            { headId: head.basic, amountPaise: 3_543_300 }, // ₹35,433
            { headId: head.da, percentBp: 5300 }, // 53 % = ₹18,779.49 → ₹18,779
            { headId: head.hra, percentBp: 1000 }, // 10 % = ₹3,543.30 → ₹3,543
            { headId: head.transport, amountPaise: 160_000 },
            { headId: head.welfare, amountPaise: 20_000 },
          ],
        }),
        201,
      )
    ).id;
    const t1 = (await setup()).templates[0];
    expect(
      t1.lines.map((l: { name: string; valuePaise: number }) => [l.name, l.valuePaise]),
    ).toEqual([
      ['Basic', 3_543_300],
      ['DA', 1_877_900],
      ['HRA', 354_300],
      ['Transport', 160_000],
      ['Staff welfare', 20_000],
    ]);
    expect(t1).toMatchObject({ grossPaise: 5_935_500, netPaise: 5_915_500 });
  });

  it('a head used in a template keeps its kind and way of working out', async () => {
    const r = await api('PUT', `/payroll/heads/${head.hra}`, acc, {
      name: 'House rent',
      kind: 'earning',
      calc: 'fixed',
    });
    expect(r.statusCode).toBe(400);
    expect(r.json().errors[0].path).toBe('calc');
    await ok(
      api('PUT', `/payroll/heads/${head.hra}`, acc, {
        name: 'House rent',
        kind: 'earning',
        calc: 'percent',
      }),
    );
  });
});

describe('payroll — salaries (slice 1)', () => {
  it('a salary from a template copies its lines; changing the template later leaves it', async () => {
    const s = await ok(
      api('POST', '/payroll/salaries', acc, {
        staffId: meena,
        fromMonth: LAST,
        templateId: tgt,
        lines: [],
      }),
      201,
    );
    expect(s).toMatchObject({
      fromMonth: LAST,
      template: { id: tgt, name: 'TGT' },
      grossPaise: 5_935_500,
      netPaise: 5_915_500,
    });
    await ok(
      api('PUT', `/payroll/templates/${tgt}`, acc, {
        name: 'TGT',
        lines: [{ headId: head.basic, amountPaise: 4_000_000 }],
      }),
    );
    expect((await rowOf(THIS, meena)).salary.grossPaise).toBe(5_935_500);
  });

  it('a raise from next month keeps this month; a month with a salary already is refused', async () => {
    await ok(
      api('POST', '/payroll/salaries', acc, {
        staffId: meena,
        fromMonth: LAST,
        lines: [{ headId: head.basic, amountPaise: 1 }],
      }),
      409,
    );
    await ok(
      api('POST', '/payroll/salaries', acc, {
        staffId: meena,
        fromMonth: NEXT,
        note: 'Annual increment',
        lines: [
          { headId: head.basic, amountPaise: 3_650_000 },
          { headId: head.hra, percentBp: 1000 },
        ],
      }),
      201,
    );
    expect((await rowOf(THIS, meena)).salary).toMatchObject({
      fromMonth: LAST,
      grossPaise: 5_935_500,
    });
    expect((await rowOf(NEXT, meena)).salary).toMatchObject({
      fromMonth: NEXT,
      grossPaise: 4_015_000,
      note: 'Annual increment',
    });
    expect((await rowOf(monthAdd(LAST, -1), meena)).salary).toBeNull();
    const h = await ok(api('GET', `/payroll/salaries/staff/${meena}`, principal));
    expect(h.data.map((s: { fromMonth: string }) => s.fromMonth)).toEqual([NEXT, LAST]);
  });

  it('a salary needs Basic above ₹0; a correction is audited', async () => {
    await ok(
      api('POST', '/payroll/salaries', acc, {
        staffId: ravi,
        fromMonth: THIS,
        lines: [{ headId: head.basic, amountPaise: 0 }],
      }),
      400,
    );
    const s = await ok(
      api('POST', '/payroll/salaries', acc, {
        staffId: ravi,
        fromMonth: THIS,
        lines: [{ headId: head.basic, amountPaise: 2_500_000 }],
      }),
      201,
    );
    const fixed = await ok(
      api('PUT', `/payroll/salaries/${s.id}`, acc, {
        lines: [
          { headId: head.basic, amountPaise: 2_600_000 },
          { headId: head.welfare, amountPaise: 20_000 },
        ],
      }),
    );
    expect(fixed).toMatchObject({ fromMonth: THIS, grossPaise: 2_600_000, netPaise: 2_580_000 });
    const sheet = await salaries(THIS);
    // Staff from earlier test files may still be listed; only this file's have salaries.
    expect(sheet.totals.staff).toBe(sheet.data.length);
    expect(sheet.totals).toMatchObject({
      withSalary: 2,
      grossPaise: 5_935_500 + 2_600_000,
    });
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'payroll.salary.update', entityId: s.id, at: { gte: SINCE } },
    });
    expect(audit.before).toMatchObject({ grossPaise: 2_500_000 });
    expect(audit.after).toMatchObject({ grossPaise: 2_600_000 });
  });

  it('only the accountant changes salaries; the principal reads; the office can’t see them', async () => {
    await ok(
      api('POST', '/payroll/salaries', principal, {
        staffId: ravi,
        fromMonth: NEXT,
        lines: [{ headId: head.basic, amountPaise: 1 }],
      }),
      403,
    );
    expect((await ok(api('GET', '/payroll/salaries', principal))).canManage).toBe(false);
    await ok(api('GET', '/payroll/salaries', office), 403);
    await ok(api('GET', `/payroll/salaries/staff/${ravi}`, office), 403);
  });
});

describe('payroll — PF, ESI and Professional Tax (slice 2)', () => {
  const statutory = (over: Record<string, unknown> = {}) => ({
    pf: {
      on: true,
      employeeBp: 1200,
      employerBp: 1200,
      ceilingPaise: 1_500_000,
      headIds: [head.basic, head.da],
    },
    esi: { on: true, employeeBp: 75, employerBp: 325, ceilingPaise: 2_100_000 },
    // Out of order on purpose: slabs are kept from the lowest.
    pt: {
      on: true,
      slabs: [
        { fromPaise: 2_500_000, amountPaise: 20_000 },
        { fromPaise: 1_000_000, amountPaise: 15_000 },
      ],
    },
    ...over,
  });

  it('all off until the school turns them on; PF starts on Basic', async () => {
    const s = (await setup()).statutory;
    expect(s.pf).toMatchObject({ on: false, employeeBp: 1200, headIds: [head.basic] });
    expect(s.esi.on).toBe(false);
    expect(s.pt).toEqual({ on: false, slabs: [] });
    expect((await rowOf(THIS, meena)).salary.statutory).toEqual({
      pfWagesPaise: 0,
      pfPaise: 0,
      pfEmployerPaise: 0,
      esiPaise: 0,
      esiEmployerPaise: 0,
      ptPaise: 0,
    });
  });

  it('PF on the chosen heads up to the ceiling; PT from the slab gross reaches', async () => {
    const saved = await ok(api('PUT', '/payroll/statutory', acc, statutory()));
    expect(saved.pt.slabs.map((x: { fromPaise: number }) => x.fromPaise)).toEqual([
      1_000_000, 2_500_000,
    ]);
    // Meena: gross ₹59,355; PF wages Basic + DA ₹54,212 capped at ₹15,000 → 12 % = ₹1,800.
    // Gross above ₹21,000: no ESI. PT ₹200. With the welfare fund ₹200: ₹2,200 off.
    expect((await rowOf(THIS, meena)).salary).toMatchObject({
      grossPaise: 5_935_500,
      deductionsPaise: 220_000,
      netPaise: 5_715_500,
      statutory: {
        pfWagesPaise: 1_500_000,
        pfPaise: 180_000,
        pfEmployerPaise: 180_000,
        esiPaise: 0,
        ptPaise: 20_000,
      },
    });
    // No cap: 12 % of ₹54,212 = ₹6,505.44 → ₹6,505.
    await ok(
      api(
        'PUT',
        '/payroll/statutory',
        acc,
        statutory({ pf: { ...statutory().pf, ceilingPaise: null } }),
      ),
    );
    expect((await rowOf(THIS, meena)).salary.statutory).toMatchObject({
      pfWagesPaise: 5_421_200,
      pfPaise: 650_500,
    });
    await ok(api('PUT', '/payroll/statutory', acc, statutory()));
  });

  it('ESI when gross is at most the limit, rounded up to the rupee', async () => {
    const asha = (
      await ok(
        api('POST', '/staff', admin, { firstName: 'Asha', gender: 'female', designation: 'PRT' }),
        201,
      )
    ).id as string;
    const s = await ok(
      api('POST', '/payroll/salaries', acc, {
        staffId: asha,
        fromMonth: THIS,
        lines: [
          { headId: head.basic, amountPaise: 1_500_000 },
          { headId: head.hra, percentBp: 1000 },
        ],
      }),
      201,
    );
    // Gross ₹16,500: PF ₹1,800 on Basic; ESI 0.75 % = ₹123.75 → ₹124 (school 3.25 % → ₹537);
    // PT ₹150.
    expect(s).toMatchObject({
      grossPaise: 1_650_000,
      statutory: {
        pfPaise: 180_000,
        esiPaise: 12_400,
        esiEmployerPaise: 53_700,
        ptPaise: 15_000,
      },
      deductionsPaise: 207_400,
      netPaise: 1_442_600,
    });
  });

  it('a salary can leave a person out of PF, ESI or PT', async () => {
    const r = (await rowOf(THIS, ravi)).salary;
    expect(r.statutory).toMatchObject({ pfPaise: 180_000, ptPaise: 20_000 });
    const out = await ok(
      api('PUT', `/payroll/salaries/${r.id}`, acc, {
        lines: r.lines.map((l: { headId: string; amountPaise: number | null }) => ({
          headId: l.headId,
          amountPaise: l.amountPaise,
        })),
        pf: false,
        esi: true,
        pt: false,
      }),
    );
    expect(out).toMatchObject({
      pf: false,
      pt: false,
      statutory: { pfPaise: 0, ptPaise: 0 },
      deductionsPaise: 20_000,
      netPaise: 2_580_000,
    });
  });

  it('PF only on earnings, needs a head when on, one tax per slab start; audited', async () => {
    const bad = async (body: object, path: string) => {
      const res = await api('PUT', '/payroll/statutory', acc, body);
      expect(res.statusCode, res.body).toBe(400);
      expect(res.body).toContain(path);
    };
    await bad(statutory({ pf: { ...statutory().pf, headIds: [head.welfare] } }), 'pf.headIds.0');
    await bad(statutory({ pf: { ...statutory().pf, headIds: [] } }), 'headIds');
    await bad(
      statutory({
        pt: {
          on: true,
          slabs: [
            { fromPaise: 1_000_000, amountPaise: 15_000 },
            { fromPaise: 1_000_000, amountPaise: 20_000 },
          ],
        },
      }),
      'slabs',
    );
    // Off, PF needs no heads.
    await ok(
      api(
        'PUT',
        '/payroll/statutory',
        acc,
        statutory({ pf: { ...statutory().pf, on: false, headIds: [] } }),
      ),
    );
    expect((await rowOf(THIS, meena)).salary.statutory.pfPaise).toBe(0);
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'payroll.statutory.update', at: { gte: SINCE } },
      orderBy: { at: 'desc' },
    });
    expect(audit.before).toMatchObject({ pf: { on: true } });
    expect(audit.after).toMatchObject({ pf: { on: false } });
    await ok(api('PUT', '/payroll/statutory', principal, statutory()), 403);
  });
});
