import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers.js';
import { tenant } from '../src/platform/tenant.js';
import { gstinCheckChar } from '@usms/shared';
import { upsertOperator } from '../src/platform-admin/service.js';
import { raiseDueInvoices, raiseUsageInvoices } from '../src/platform-admin/invoices.js';
import { randomUUID } from 'node:crypto';

/**
 * Platform billing (ADR-026): slice 1 catalogue of packages / add-ons and each school's plan;
 * slice 2 EakPustak's invoice details and each plan's bill-to.
 */
/** A valid GSTIN for a state, from a made-up PAN. */
const gstin = (state: string, pan = 'AAACE1234F') => {
  const first = `${state}${pan}1Z`;
  return first + gstinCheckChar(first);
};
let t: TestApp;
const H = { 'x-usms-platform': '1' };
let session: string;
const tag = Date.now().toString(36);

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
const call = (method: Method, url: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1/platform${url}`,
    headers: H,
    cookies: { usms_platform: session },
    payload,
  });
const ok = async (p: ReturnType<typeof call>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.body ? res.json() : null;
};
const paths = async (p: ReturnType<typeof call>) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(400);
  return res.json().errors.map((e: { path: string; message: string }) => e.path);
};
const product = (kind: 'package' | 'addon', name: string, modules: string[], pricePaise: number) =>
  ok(call('POST', '/billing/products', { kind, name: `${name} ${tag}`, modules, pricePaise }), 201);

let schoolId: string;
let invSchoolId = '';
let firstInvoiceId = '';
let usageSchoolId = '';
const plan = (body: object) => call('PUT', `/schools/${schoolId}/plan`, body);
const base = {
  addons: [],
  freeModules: [],
  billingStartsOn: '2027-04-01',
  countMonth: 7,
  countDay: 31,
  billTo: {
    name: 'Billing School Trust',
    address: 'Plot 12, Saheed Nagar, Bhubaneswar 751007',
    stateCode: '21',
  },
};

beforeAll(async () => {
  t = await createTestApp();
  const email = `op.bill.${tag}@eakpustak.test`;
  const made = await upsertOperator(t.db, email, 'Billing Operator');
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/v1/platform/login',
    headers: H,
    payload: { email, password: made.temporaryPassword },
  });
  session = res.cookies.find((c) => c.name === 'usms_platform')!.value;
  await ok(
    call('POST', '/me/password', { current: made.temporaryPassword, next: 'billing-pass-2026' }),
  );
  const made2 = await ok(
    call('POST', '/schools', {
      slug: `bill-${tag}`,
      name: 'Billing School',
      adminName: 'Owner One',
      adminEmail: `owner.bill.${tag}@school.test`,
    }),
    201,
  );
  schoolId = made2.school.id;
});
afterAll(async () => {
  await tenant.platform(async () => {
    await t.db.billingPlan.deleteMany({
      where: { schoolId: { in: [schoolId, invSchoolId, usageSchoolId].filter(Boolean) } },
    });
    if (usageSchoolId) await t.db.messagingPlan.deleteMany({ where: { schoolId: usageSchoolId } });
    await t.db.billingProduct.deleteMany({ where: { name: { endsWith: tag } } });
    await t.db.billingSettings.deleteMany({});
  });
  await t?.close();
});

describe('platform billing — invoice details', () => {
  it('starts empty; checks the GSTIN against its state; audits the save', async () => {
    const had = await tenant.platform(() => t.db.billingSettings.findUnique({ where: { id: 1 } }));
    if (!had) expect((await ok(call('GET', '/billing/settings'))).settings).toBeNull();
    const good = {
      legalName: 'EakPustak Technologies Pvt Ltd',
      gstin: gstin('21'),
      stateCode: '21',
      address: 'Unit 4, Infocity, Bhubaneswar 751024',
      email: 'billing@eakpustak.test',
      gstRateBp: 1800,
      sac: '998315',
      invoicePrefix: 'ep',
    };
    const bad = (over: object) => paths(call('PUT', '/billing/settings', { ...good, ...over }));
    // Last character wrong → checksum fails.
    expect(
      await bad({ gstin: `${good.gstin.slice(0, 14)}${good.gstin[14] === 'A' ? 'B' : 'A'}` }),
    ).toEqual(['gstin']);
    expect(await bad({ stateCode: '07' })).toEqual(['gstin']);
    expect(await bad({ sac: '123456' })).toEqual(['sac']);
    expect(await bad({ gstRateBp: 18.5 })).toEqual(['gstRateBp']);
    expect(await bad({ invoicePrefix: 'TOOLONG' })).toEqual(['invoicePrefix']);

    const { settings } = await ok(call('PUT', '/billing/settings', good));
    expect(settings).toMatchObject({
      gstRateBp: 1800,
      sac: '998315',
      invoicePrefix: 'EP',
      stateCode: '21',
    });
    const { data: trail } = await ok(call('GET', '/audit?limit=20'));
    expect(
      trail.find((e: { action: string }) => e.action === 'platform.billing.settings.save'),
    ).toBeTruthy();
  });
});

describe('platform billing — catalogue', () => {
  it('offers only modules a school pays for, and checks names and modules', async () => {
    const { modules } = await ok(call('GET', '/billing/products'));
    const keys = modules.map((m: { key: string }) => m.key);
    expect(keys).toEqual(expect.arrayContaining(['students', 'fees', 'exams']));
    expect(keys).not.toContain('core.auth');
    expect(keys).not.toContain('demo');

    expect(
      await paths(
        call('POST', '/billing/products', {
          kind: 'package',
          name: `Core ${tag}`,
          modules: ['core.auth'],
          pricePaise: 100,
        }),
      ),
    ).toEqual(['modules']);
    expect(
      await paths(
        call('POST', '/billing/products', {
          kind: 'package',
          name: `Empty ${tag}`,
          modules: [],
          pricePaise: 100,
        }),
      ),
    ).toEqual(['modules']);
    expect(
      await paths(
        call('POST', '/billing/products', {
          kind: 'package',
          name: `Float ${tag}`,
          modules: ['students'],
          pricePaise: 10.5,
        }),
      ),
    ).toEqual(['pricePaise']);

    await product('package', 'Dup', ['students'], 100);
    expect(
      await paths(
        call('POST', '/billing/products', {
          kind: 'package',
          name: `dup ${tag}`,
          modules: ['students'],
          pricePaise: 100,
        }),
      ),
    ).toEqual(['name']);
    // Same name as an add-on is fine.
    await product('addon', 'Dup', ['fees'], 100);
  });
});

describe('platform billing — school plan', () => {
  it('puts a school on a package with add-ons, keeps its own prices, and audits it', async () => {
    const starter = await product(
      'package',
      'Starter',
      ['academics', 'students', 'staff', 'attendance'],
      120_00,
    );
    const fees = await product('addon', 'Fees', ['fees'], 40_00);
    const exams = await product('addon', 'Exams', ['exams'], 30_00);

    expect((await ok(call('GET', `/schools/${schoolId}/plan`))).plan).toBeNull();

    // Fees needs students… which Starter has; timetable needs staff — also there. Exams needs
    // what Starter has too. A module whose needs are missing is refused:
    const lean = await product('package', 'Lean', ['academics'], 50_00);
    expect(
      await paths(plan({ ...base, packageId: lean.id, addons: [{ productId: fees.id }] })),
    ).toEqual(['freeModules']);
    // An add-on the package already has is refused.
    const dupe = await product('addon', 'Attendance', ['attendance'], 10_00);
    expect(
      await paths(plan({ ...base, packageId: starter.id, addons: [{ productId: dupe.id }] })),
    ).toEqual(['addons.0.productId']);
    // 29 February isn't in every year.
    expect(
      await paths(plan({ ...base, packageId: starter.id, countMonth: 2, countDay: 29 })),
    ).toEqual(['countDay']);

    const saved = await ok(
      plan({
        ...base,
        packageId: starter.id,
        addons: [{ productId: fees.id }, { productId: exams.id, pricePaise: 25_00 }],
        freeModules: ['timetable'],
        note: 'Pilot year',
      }),
    );
    expect(saved.plan.package.pricePaise).toBe(120_00);
    expect(saved.plan.perStudentPaise).toBe(120_00 + 40_00 + 25_00);
    expect(saved.plan.covered).toEqual(
      expect.arrayContaining(['core.auth', 'students', 'fees', 'exams', 'timetable']),
    );
    expect(saved.plan.covered).not.toContain('communication');
    expect(saved.plan.countMonth).toBe(7);
    expect(saved.plan.billTo).toEqual({ ...base.billTo, gstin: null });

    // Bill-to: a GSTIN must be valid and from the school's state.
    expect(
      await paths(
        plan({ ...base, packageId: starter.id, billTo: { ...base.billTo, gstin: gstin('07') } }),
      ),
    ).toEqual(['billTo.gstin']);
    expect(
      await paths(
        plan({ ...base, packageId: starter.id, billTo: { ...base.billTo, stateCode: '99' } }),
      ),
    ).toEqual(['billTo.stateCode']);
    const { plan: withGstin } = await ok(
      plan({
        ...base,
        packageId: starter.id,
        addons: [{ productId: fees.id }, { productId: exams.id }],
        freeModules: ['timetable'],
        note: 'Pilot year',
        billTo: { ...base.billTo, gstin: gstin('21', 'AABTB5678K').toLowerCase() },
      }),
    );
    expect(withGstin.billTo.gstin).toBe(gstin('21', 'AABTB5678K'));

    // Catalogue price changes don't reach the school…
    await ok(call('PATCH', `/billing/products/${starter.id}`, { pricePaise: 150_00 }));
    let { plan: p } = await ok(call('GET', `/schools/${schoolId}/plan`));
    expect(p.package.pricePaise).toBe(120_00);
    expect(p.package.cataloguePricePaise).toBe(150_00);
    // …nor does saving the plan again without a price; the school's exam price stays too.
    ({ plan: p } = await ok(
      plan({
        ...base,
        packageId: starter.id,
        addons: [{ productId: fees.id }, { productId: exams.id }],
        freeModules: ['timetable'],
      }),
    ));
    expect(p.perStudentPaise).toBe(120_00 + 40_00 + 25_00);
    // An operator can change the school's price on purpose.
    ({ plan: p } = await ok(
      plan({
        ...base,
        packageId: starter.id,
        packagePricePaise: 100_00,
        addons: [{ productId: fees.id }],
        freeModules: ['timetable'],
      }),
    ));
    expect(p.perStudentPaise).toBe(100_00 + 40_00);

    // Archived products stay on plans that have them but can't be added to new ones.
    await ok(call('PATCH', `/billing/products/${exams.id}`, { status: 'archived' }));
    expect(
      await paths(plan({ ...base, packageId: starter.id, addons: [{ productId: exams.id }] })),
    ).toEqual(['addons.0.productId']);
    await ok(call('PATCH', `/billing/products/${starter.id}`, { status: 'archived' }));
    await ok(
      plan({
        ...base,
        packageId: starter.id,
        addons: [{ productId: fees.id }],
        freeModules: ['timetable'],
      }),
    );
    // The schools list shows the plan; the catalogue counts its schools.
    const { data: schools } = await ok(call('GET', '/schools'));
    expect(schools.find((s: { id: string }) => s.id === schoolId).plan).toEqual({
      packageName: `Starter ${tag}`,
      perStudentPaise: 100_00 + 40_00,
    });
    const { data: catalogue } = await ok(call('GET', '/billing/products'));
    expect(catalogue.find((c: { id: string }) => c.id === fees.id).schools).toBe(1);

    const { data: trail } = await ok(call('GET', '/audit?limit=50'));
    const saves = trail.filter(
      (e: { action: string }) => e.action === 'platform.billing.plan.save',
    );
    expect(saves.length).toBeGreaterThanOrEqual(4);
    expect(saves[0].detail.after.package.pricePaise).toBe(100_00);

    // Once off the archived package, the school can't go back to it.
    await ok(plan({ ...base, packageId: lean.id }));
    expect(await paths(plan({ ...base, packageId: starter.id }))).toEqual(['packageId']);

    // Taking the school off billing.
    await ok(call('DELETE', `/schools/${schoolId}/plan`), 204);
    expect((await ok(call('GET', `/schools/${schoolId}/plan`))).plan).toBeNull();
    expect((await call('DELETE', `/schools/${schoolId}/plan`)).statusCode).toBe(404);
  });

  it('is console-only: school sessions and the app role can’t reach billing', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/v1/platform/billing/products',
      headers: H,
    });
    expect(res.statusCode).toBe(401);
    // The request role has no rights on the tables at all.
    const rows = await t.db.$queryRaw<Array<{ ok: boolean }>>`
      SELECT has_table_privilege('usms_app', 'platform_billing_plans', 'SELECT') AS ok`;
    expect(rows[0]!.ok).toBe(false);
  });
});

describe('platform billing — invoices on the count date', () => {
  it('raises one invoice per count date with the count that day; numbered per financial year', async () => {
    const made = await ok(
      call('POST', '/schools', {
        slug: `inv-${tag}`,
        name: 'Invoice School',
        adminName: 'Owner Two',
        adminEmail: `owner.inv.${tag}@school.test`,
      }),
      201,
    );
    invSchoolId = made.school.id;
    // Three current students and one who left: the count is 3.
    for (const [i, status] of ['active', 'active', 'active', 'left'].entries())
      await tenant.platform(() =>
        t.db.student.create({
          data: {
            schoolId: invSchoolId,
            admissionNo: `INV-${i}`,
            firstName: `Child${i}`,
            gender: 'female',
            dob: new Date('2015-01-01'),
            admittedOn: new Date('2024-04-01'),
            status,
          },
        }),
      );
    const pkg = await product('package', 'Invoice pack', ['academics', 'students'], 120_00);
    const extra = await product('addon', 'Invoice fees', ['fees'], 40_50);
    const { plan: p } = await ok(
      call('PUT', `/schools/${invSchoolId}/plan`, {
        ...base,
        packageId: pkg.id,
        addons: [{ productId: extra.id }],
        billTo: { ...base.billTo, name: 'Invoice School Trust', stateCode: '07' },
      }),
    );
    expect(p.perStudentPaise).toBe(160_50);
    const mine = <T extends { schoolId: string }>(r: T[]) =>
      r.filter((i) => i.schoolId === invSchoolId);
    // 11:30 IST on each day.
    const at = (day: string) => new Date(`${day}T06:00:00Z`);

    // Before the count date (and before billing starts): nothing.
    expect(mine(await raiseDueInvoices(t.ctx, at('2027-07-30')))).toEqual([]);

    const [inv] = mine(await raiseDueInvoices(t.ctx, at('2027-07-31')));
    expect(inv).toBeDefined();
    firstInvoiceId = inv!.id;
    expect(inv!.number).toMatch(/^EP\/27-28\/\d{4}$/);
    expect(inv!).toMatchObject({
      issuedOn: '2027-07-31',
      countDate: '2027-07-31',
      dueOn: '2027-08-30',
      students: 3,
      sac: '998315',
      gstRateBp: 1800,
      // EakPustak in Odisha (21), school in Delhi (07): IGST.
      taxablePaise: 3 * 160_50,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 86_67,
      totalPaise: 568_00,
      roundOffPaise: 568_00 - (481_50 + 86_67),
    });
    expect(inv!.lines.map((l) => [l.name, l.amountPaise])).toEqual([
      [`Invoice pack ${tag}`, 360_00],
      [`Invoice fees ${tag}`, 121_50],
    ]);
    expect(inv!.billTo).toMatchObject({ name: 'Invoice School Trust', stateCode: '07' });

    // Once per count date, however often the job runs.
    expect(mine(await raiseDueInvoices(t.ctx, at('2027-07-31')))).toEqual([]);
    expect(mine(await raiseDueInvoices(t.ctx, at('2028-02-01')))).toEqual([]);

    // A missing bill-to blocks the next one and says why.
    await tenant.platform(() =>
      t.db.billingPlan.update({ where: { schoolId: invSchoolId }, data: { billToName: null } }),
    );
    expect(mine(await raiseDueInvoices(t.ctx, at('2028-08-02')))).toEqual([]);
    const listed = await ok(call('GET', `/billing/invoices?schoolId=${invSchoolId}`));
    expect(listed.blocked).toEqual([
      expect.objectContaining({
        schoolId: invSchoolId,
        reason: expect.stringContaining('bill-to'),
      }),
    ]);
    await tenant.platform(() =>
      t.db.billingPlan.update({
        where: { schoolId: invSchoolId },
        data: { billToName: 'Invoice School Trust' },
      }),
    );

    // The server missed 31 July 2028: raised at the next run, with that day's date and count.
    const [late] = mine(await raiseDueInvoices(t.ctx, at('2028-08-02')));
    expect(late).toMatchObject({
      countDate: '2028-07-31',
      issuedOn: '2028-08-02',
      dueOn: '2028-09-01',
    });
    expect(late!.number).toMatch(/^EP\/28-29\//);

    const { data } = await ok(call('GET', `/billing/invoices?schoolId=${invSchoolId}`));
    expect(data.map((i: { number: string }) => i.number)).toEqual([late!.number, inv!.number]);
    expect((await ok(call('GET', `/billing/invoices/${inv!.id}`))).totalPaise).toBe(568_00);

    // Invoices are records: the database refuses changes and deletes.
    await expect(
      tenant.platform(() =>
        t.db.billingInvoice.update({ where: { id: inv!.id }, data: { students: 9 } }),
      ),
    ).rejects.toThrow();
    await expect(
      tenant.platform(() => t.db.billingInvoice.delete({ where: { id: inv!.id } })),
    ).rejects.toThrow();

    const { data: trail } = await ok(call('GET', '/audit?limit=100'));
    expect(
      trail.some(
        (e: { action: string; detail: { number?: string } }) =>
          e.action === 'platform.billing.invoice.raise' && e.detail.number === inv!.number,
      ),
    ).toBe(true);
  });
});

describe('platform billing — payments recorded by hand', () => {
  it('bank, UPI and cheques with TDS; never more than owed; cheques count once cleared; void', async () => {
    const pay = (body: object) =>
      call('POST', `/billing/invoices/${firstInvoiceId}/payments`, body);
    const bank = { mode: 'bank', receivedOn: '2026-12-01', reference: 'utr0012345678' };

    // Checks on the form.
    expect(await paths(pay({ ...bank, amountPaise: 100_00, receivedOn: '2099-01-01' }))).toEqual([
      'receivedOn',
    ]);
    expect(await paths(pay({ ...bank, amountPaise: 100_00, reference: 'x' }))).toEqual([
      'reference',
    ]);
    expect(
      await paths(
        pay({ mode: 'cheque', receivedOn: '2026-12-01', amountPaise: 100_00, reference: '123456' }),
      ),
    ).toEqual(['bankName', 'instrumentDate']);
    expect(await paths(pay({ ...bank, amountPaise: 0, tdsPaise: 0 }))).toEqual(['amountPaise']);
    // The invoice is ₹568: ₹600 is more than owed.
    expect(await paths(pay({ ...bank, amountPaise: 600_00 }))).toEqual(['amountPaise']);

    // A cheque is pending until cleared, but already counts against what can still be paid.
    let r = await ok(
      pay({
        mode: 'cheque',
        receivedOn: '2026-12-01',
        amountPaise: 300_00,
        reference: '004512',
        bankName: 'State Bank of India',
        instrumentDate: '2026-12-01',
      }),
      201,
    );
    expect(r.balance).toMatchObject({
      status: 'unpaid',
      paidPaise: 0,
      pendingPaise: 300_00,
      balancePaise: 568_00,
    });
    const cheque = r.data[0];
    expect(cheque.clearedOn).toBeNull();
    expect(await paths(pay({ ...bank, amountPaise: 300_00 }))).toEqual(['amountPaise']);

    // Bank transfer with TDS: both count at once.
    r = await ok(pay({ ...bank, amountPaise: 200_00, tdsPaise: 50_00 }), 201);
    expect(r.balance).toMatchObject({
      status: 'part',
      paidPaise: 250_00,
      tdsPaise: 50_00,
      balancePaise: 318_00,
    });
    const transfer = r.data.find((p: { mode: string }) => p.mode === 'bank');
    expect(transfer.reference).toBe('UTR0012345678');
    expect(transfer.recordedBy).toBe('Billing Operator');

    // Clearing the cheque: not before it was received, not in the future.
    expect(
      await paths(
        call('POST', `/billing/payments/${cheque.id}/clear`, { clearedOn: '2026-11-30' }),
      ),
    ).toEqual(['clearedOn']);
    r = await ok(call('POST', `/billing/payments/${cheque.id}/clear`, { clearedOn: '2026-12-03' }));
    expect(r.balance).toMatchObject({
      status: 'part',
      paidPaise: 550_00,
      pendingPaise: 0,
      balancePaise: 18_00,
    });
    expect(
      (await call('POST', `/billing/payments/${cheque.id}/clear`, { clearedOn: '2026-12-03' }))
        .statusCode,
    ).toBe(409);

    // Void the transfer (wrong amount): it stays on record and the balance goes back up.
    expect(
      await paths(call('POST', `/billing/payments/${transfer.id}/void`, { reason: 'x' })),
    ).toEqual(['reason']);
    r = await ok(
      call('POST', `/billing/payments/${transfer.id}/void`, { reason: 'Wrong amount entered' }),
    );
    expect(r.balance).toMatchObject({ paidPaise: 300_00, tdsPaise: 0, balancePaise: 268_00 });
    expect(r.data.find((p: { id: string }) => p.id === transfer.id)).toMatchObject({
      status: 'void',
      voidReason: 'Wrong amount entered',
    });
    expect(
      (await call('POST', `/billing/payments/${transfer.id}/void`, { reason: 'Again please' }))
        .statusCode,
    ).toBe(409);

    // UPI for the rest: paid.
    r = await ok(
      pay({
        mode: 'upi',
        receivedOn: '2026-12-05',
        reference: 'UPI4471230099',
        amountPaise: 268_00,
      }),
      201,
    );
    expect(r.balance).toMatchObject({ status: 'paid', paidPaise: 568_00, balancePaise: 0 });
    expect(await paths(pay({ ...bank, amountPaise: 1 }))).toEqual(['amountPaise']);
    const { data } = await ok(call('GET', `/billing/invoices?schoolId=${invSchoolId}`));
    expect(data.find((i: { id: string }) => i.id === firstInvoiceId).balance.status).toBe('paid');

    // The database keeps payments: no deletes, no changing the money.
    await expect(
      tenant.platform(() => t.db.billingPayment.delete({ where: { id: cheque.id } })),
    ).rejects.toThrow();
    await expect(
      tenant.platform(() =>
        t.db.billingPayment.update({ where: { id: cheque.id }, data: { amountPaise: 1 } }),
      ),
    ).rejects.toThrow();

    const { data: trail } = await ok(call('GET', '/audit?limit=100'));
    const actions = trail.map((e: { action: string }) => e.action);
    for (const a of ['record', 'clear', 'void'])
      expect(actions).toContain(`platform.billing.payment.${a}`);
  });
});

describe('platform billing — monthly messaging usage invoices', () => {
  it('bills last month’s SMS / email from the 2nd, at the price each message was sent at', async () => {
    const made = await ok(
      call('POST', '/schools', {
        slug: `usage-${tag}`,
        name: 'Usage School',
        adminName: 'Owner Three',
        adminEmail: `owner.usage.${tag}@school.test`,
      }),
      201,
    );
    usageSchoolId = made.school.id;
    const mine = <T extends { schoolId: string }>(r: T[]) =>
      r.filter((i) => i.schoolId === usageSchoolId);
    const at = (day: string) => new Date(`${day}T06:00:00Z`);
    const settle = (messageId: string, channel: 'sms' | 'email', sentOn: string, units: number) =>
      t.ctx.messaging.settle(usageSchoolId, { messageId, channel, createdAt: at(sentOn), units });
    const blockedFor = async () =>
      (await ok(call('GET', `/billing/invoices?schoolId=${usageSchoolId}`))).blocked;

    await ok(
      call('PUT', `/schools/${usageSchoolId}/messaging`, {
        mode: 'billed',
        smsPartPaise: 25,
        emailPaise: 10,
      }),
    );
    const [a, b, c, free] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await settle(a, 'sms', '2027-09-15', 300);
    await settle(b, 'email', '2027-09-20', 50);

    // No messaging SAC, then no bill-to (no billing plan): listed, nothing raised.
    const { settings } = await ok(call('GET', '/billing/settings'));
    const { updatedAt: _u, messagingSac: _m, ...details } = settings;
    await ok(call('PUT', '/billing/settings', { ...details, messagingSac: null }));
    expect(await blockedFor()).toEqual([
      expect.objectContaining({ kind: 'messaging', reason: expect.stringContaining('SAC') }),
    ]);
    expect(mine(await raiseUsageInvoices(t.ctx, at('2027-10-02')))).toEqual([]);
    expect(
      await paths(call('PUT', '/billing/settings', { ...details, messagingSac: '12' })),
    ).toEqual(['messagingSac']);
    await ok(call('PUT', '/billing/settings', { ...details, messagingSac: '998414' }));
    expect(await blockedFor()).toEqual([
      expect.objectContaining({ kind: 'messaging', reason: expect.stringContaining('bill-to') }),
    ]);
    expect(mine(await raiseUsageInvoices(t.ctx, at('2027-10-02')))).toEqual([]);
    const pkg = await product('package', 'Usage pack', ['academics', 'students'], 100_00);
    await ok(
      call('PUT', `/schools/${usageSchoolId}/plan`, {
        ...base,
        packageId: pkg.id,
        billingStartsOn: '2030-04-01',
        billTo: { ...base.billTo, name: 'Usage School Trust' },
      }),
    );
    expect(await blockedFor()).toEqual([]);

    // On the 1st the month before isn't billed yet; from the 2nd it is.
    expect(mine(await raiseUsageInvoices(t.ctx, at('2027-10-01')))).toEqual([]);
    const [sep] = mine(await raiseUsageInvoices(t.ctx, at('2027-10-02')));
    expect(sep).toMatchObject({
      kind: 'messaging',
      countDate: '2027-09-01',
      issuedOn: '2027-10-02',
      dueOn: '2027-11-01',
      students: 0,
      sac: '998414',
      billTo: { name: 'Usage School Trust', stateCode: '21' },
      // Same state as EakPustak (Odisha): CGST + SGST 9 % each on ₹80.
      taxablePaise: 80_00,
      cgstPaise: 7_20,
      sgstPaise: 7_20,
      igstPaise: 0,
      roundOffPaise: -40,
      totalPaise: 94_00,
    });
    expect(sep!.number).toMatch(/^EP\/27-28\/\d{4}$/);
    expect(sep!.lines).toEqual([
      {
        name: 'SMS, per part · September 2027',
        kind: 'sms',
        quantity: 300,
        unitPaise: 25,
        amountPaise: 75_00,
      },
      {
        name: 'Email · September 2027',
        kind: 'email',
        quantity: 50,
        unitPaise: 10,
        amountPaise: 5_00,
      },
    ]);
    expect(mine(await raiseUsageInvoices(t.ctx, at('2027-10-05')))).toEqual([]);

    // Sent in October before a price rise; then September's failed SMS are sent again after it:
    // each message keeps the price it was first settled at, and only the new parts are billed.
    await settle(c, 'sms', '2027-10-03', 4);
    await ok(
      call('PUT', `/schools/${usageSchoolId}/messaging`, {
        mode: 'billed',
        smsPartPaise: 50,
        emailPaise: 0,
      }),
    );
    await settle(a, 'sms', '2027-09-15', 320);
    await settle(free, 'email', '2027-10-20', 40); // free emails: never invoiced
    const [oct] = mine(await raiseUsageInvoices(t.ctx, at('2027-11-02')));
    expect(oct).toMatchObject({ countDate: '2027-10-01', taxablePaise: 6_00, totalPaise: 7_00 });
    expect(oct!.lines.map((l) => [l.name, l.quantity, l.unitPaise])).toEqual([
      ['SMS, per part · September 2027', 20, 25],
      ['SMS, per part · October 2027', 4, 25],
    ]);

    // Nothing to pay in November: no ₹0 invoice.
    expect(mine(await raiseUsageInvoices(t.ctx, at('2027-12-02')))).toEqual([]);
    const { data } = await ok(call('GET', `/billing/invoices?schoolId=${usageSchoolId}`));
    expect(data.map((i: { number: string }) => i.number)).toEqual([oct!.number, sep!.number]);
  });
});
