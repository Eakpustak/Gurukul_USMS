import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import { bearer, createTestApp, createUser, login, type TestApp } from './helpers.js';
import { tenant } from '../src/platform/tenant.js';
import { upsertOperator } from '../src/platform-admin/service.js';

/**
 * Billing slice 5 (ADR-026 (8), (13)–(17)): after the last day to pay, the modules a school pays
 * for are view only; safety modules and money already on its way keep working.
 */
let t: TestApp;
let session: string;
let schoolId: string;
let invoiceId: string;
let principal: string;
let teacher: string;
const tag = Date.now().toString(36);
const slug = `grace-${tag}`;
const TODAY = todayIst();
const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const date = (d: string) => new Date(`${d}T00:00:00Z`);

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
const console_ = (method: Method, url: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1/platform${url}`,
    headers: { 'x-usms-platform': '1' },
    cookies: { usms_platform: session },
    payload,
  });
const api = (method: Method, url: string, token = principal, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { ...bearer(token), 'x-school': slug },
    payload,
  });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.body ? res.json() : null;
};
/** A write to a module: is it refused because the module is view only? */
const refused = async (url: string, method: Method = 'POST') => {
  const res = await api(method, url, principal, {});
  return res.json().code === 'MODULE_READ_ONLY';
};
const boot = (token = principal) => ok(api('GET', '/system/bootstrap', token));

let seq = 0;
/** An unpaid invoice as the count-date job would have left it, due on `dueOn`. */
const invoice = (kind: 'yearly' | 'messaging', dueOn: string) =>
  tenant.platform(() =>
    t.db.billingInvoice.create({
      data: {
        number: `GR/${tag.slice(-4)}/${++seq}`,
        financialYear: `g-${tag}`,
        seq,
        schoolId,
        schoolSlug: slug,
        schoolName: 'Grace School',
        kind,
        countDate: date(
          kind === 'messaging' ? `${addDays(dueOn, -30).slice(0, 7)}-01` : addDays(dueOn, -30),
        ),
        issuedOn: date(addDays(dueOn, -30)),
        dueOn: date(dueOn),
        students: kind === 'messaging' ? 0 : 10,
        supplier: {
          legalName: 'EakPustak',
          gstin: 'x',
          stateCode: '21',
          address: 'Bhubaneswar',
          email: null,
        },
        billTo: { name: 'Grace School', address: 'Cuttack', stateCode: '21', gstin: null },
        sac: '998315',
        gstRateBp: 1800,
        lines: [],
        taxablePaise: 1000_00,
        cgstPaise: 90_00,
        sgstPaise: 90_00,
        igstPaise: 0,
        roundOffPaise: 0,
        totalPaise: 1180_00,
      },
    }),
  );
const MODULES = [
  'academics',
  'students',
  'attendance',
  'fees',
  'exams',
  'admissions',
  'data-tools',
  'homework',
];

beforeAll(async () => {
  t = await createTestApp();
  const email = `op.grace.${tag}@eakpustak.test`;
  const made = await upsertOperator(t.db, email, 'Grace Operator');
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/v1/platform/login',
    headers: { 'x-usms-platform': '1' },
    payload: { email, password: made.temporaryPassword },
  });
  session = res.cookies.find((c) => c.name === 'usms_platform')!.value;
  await ok(
    console_('POST', '/me/password', { current: made.temporaryPassword, next: 'grace-pass-2026' }),
  );
  schoolId = (
    await ok(
      console_('POST', '/schools', {
        slug,
        name: 'Grace School',
        adminName: 'Owner Grace',
        adminEmail: `owner.grace.${tag}@school.test`,
      }),
      201,
    )
  ).school.id;
  await t.db.moduleState.updateMany({
    where: { schoolId, key: { in: MODULES } },
    data: { enabled: true },
  });
  await t.ctx.registry.reload();
  const signIn = async (role: string) =>
    (await login(t.app, (await createUser(t.db, role, schoolId)).email, undefined, slug)).token;
  principal = await signIn('super_admin');
  teacher = await signIn('teacher');

  // Pays for attendance, fees, exams, students, academics, admissions; exams is given free;
  // homework is an add-on at ₹0; data-tools isn't on the plan.
  await tenant.platform(async () => {
    const pkg = await t.db.billingProduct.create({
      data: {
        kind: 'package',
        name: `Grace pack ${tag}`,
        modules: ['academics', 'students', 'attendance', 'fees', 'exams', 'admissions'],
        pricePaise: 100_00,
      },
    });
    const addon = await t.db.billingProduct.create({
      data: { kind: 'addon', name: `Grace add ${tag}`, modules: ['homework'], pricePaise: 0 },
    });
    await t.db.billingPlan.create({
      data: {
        schoolId,
        packageId: pkg.id,
        packagePricePaise: 100_00,
        freeModules: ['exams'],
        billingStartsOn: date('2099-04-01'),
        countMonth: 7,
        countDay: 31,
        addons: { create: { productId: addon.id, pricePaise: 0 } },
      },
    });
  });
});
afterAll(async () => {
  // No plan left: the kept invoice can't make anything view only in later files.
  await tenant.platform(async () => {
    await t.db.billingPlan.deleteMany({ where: { schoolId } });
    await t.db.billingProduct.deleteMany({ where: { name: { endsWith: tag } } });
  });
  await t?.close();
});

describe('grace and view only', () => {
  it('within a week of the last day admins are told; everything still works', async () => {
    invoiceId = (await invoice('yearly', TODAY)).id;
    await t.ctx.billing.reload();
    const b = await boot();
    expect(b.billing.invoices).toEqual([
      expect.objectContaining({ payBy: TODAY, overdue: false, balancePaise: 1180_00 }),
    ]);
    expect(b.modules.some((m: { readOnly: boolean }) => m.readOnly)).toBe(false);
    expect(await refused('/fees/heads')).toBe(false); // the last day itself is still open
    // The date passing needs no reload.
    await tenant.run(schoolId, () => {
      const tomorrow = new Date(Date.now() + 86_400_000);
      expect(t.ctx.billing.isReadOnly('fees', tomorrow)).toBe(true);
    });
  });

  it('after it, paid modules are view only; free, unsold and safety modules are not', async () => {
    invoiceId = (await invoice('yearly', addDays(TODAY, -1))).id;
    await t.ctx.billing.reload();
    const readOnly = (await boot()).modules
      .filter((m: { readOnly: boolean }) => m.readOnly)
      .map((m: { key: string }) => m.key)
      .sort();
    expect(readOnly).toEqual(['academics', 'admissions', 'fees', 'students']);

    const res = await api('POST', '/fees/heads', principal, { name: 'Tuition' });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'MODULE_READ_ONLY', module: 'fees' });
    expect(res.body).not.toMatch(/invoice|paid|EakPustak/i); // parents and teachers see it too
    for (const url of ['/students', '/academics/subjects', '/admissions/applications'])
      expect(await refused(url), url).toBe(true);
    await ok(api('GET', '/fees/heads'));
    await ok(api('GET', '/students'));

    expect(await refused('/exams')).toBe(false);
    expect(await refused('/homework')).toBe(false);
    expect(await refused('/attendance/leave-requests')).toBe(false);
    expect(await refused('/auth/logout')).toBe(false);
  });

  it('importing into a view only module is refused though data-tools itself is open', async () => {
    const res = await api('POST', '/data/imports', principal, {
      entity: 'students',
      onDuplicate: 'skip',
      fileName: 'students.csv',
      file: Buffer.from('First name\nAsha\n').toString('base64'),
    });
    expect(res.json(), res.body).toMatchObject({ code: 'MODULE_READ_ONLY', module: 'students' });
  });

  it('money already on its way still lands: gateway webhooks and checkout confirmation', async () => {
    const hook = await t.app.inject({
      method: 'POST',
      url: `/api/v1/fees/online/webhooks/razorpay/${slug}`,
      payload: { event: 'x' },
    });
    expect(hook.json().code).not.toBe('MODULE_READ_ONLY');
    const id = '018f0000-0000-7000-8000-000000000000';
    expect(await refused(`/fees/children/${id}/online-orders`)).toBe(true);
    expect(await refused(`/fees/children/${id}/online-orders/${id}/confirm`)).toBe(false);
  });

  it('only whoever manages modules is told about the invoice', async () => {
    const b = await boot(teacher);
    expect(b.billing).toBeNull();
    expect(b.modules.find((m: { key: string }) => m.key === 'fees').readOnly).toBe(true);
  });

  it('daily jobs of view only modules wait, but erasure required by law still runs', async () => {
    const now = new Date(`${TODAY}T18:00:00Z`);
    await t.ctx.scheduler.tick(undefined, now);
    const ran = await tenant.platform(() => t.db.scheduledRun.findMany({ where: { schoolId } }));
    const names = ran.map((r) => r.job);
    expect(names).toContain('admissions.erase');
    expect(names).not.toContain('fees.reminders');
  });

  it('the operator gives more time with a reason; the modules open at once', async () => {
    const extend = (body: object) =>
      console_('POST', `/billing/invoices/${invoiceId}/extend`, body);
    expect((await extend({ payBy: addDays(TODAY, 10), reason: '' })).statusCode).toBe(400);
    expect(
      (await extend({ payBy: addDays(TODAY, -5), reason: 'Before it was due' })).statusCode,
    ).toBe(400);
    expect((await extend({ payBy: addDays(TODAY, 900), reason: 'Far too long' })).statusCode).toBe(
      400,
    );
    const inv = await ok(extend({ payBy: addDays(TODAY, 10), reason: 'Cheque on its way' }));
    expect(inv).toMatchObject({
      dueOn: addDays(TODAY, -1),
      payBy: addDays(TODAY, 10),
      overdue: false,
      extension: { reason: 'Cheque on its way' },
    });
    expect(await refused('/fees/heads')).toBe(false);
    // Back to the due date: closed again. Both dates stay on record and in the log.
    const back = await ok(extend({ payBy: addDays(TODAY, -1), reason: 'Cheque never came' }));
    expect(back.overdue).toBe(true);
    expect(await refused('/fees/heads')).toBe(true);
    const { data } = await ok(console_('GET', '/audit?limit=50'));
    expect(
      data.filter((e: { action: string }) => e.action === 'platform.billing.invoice.extend'),
    ).toHaveLength(2);
    await expect(
      tenant.platform(() => t.db.billingExtension.deleteMany({ where: { invoiceId } })),
    ).rejects.toThrow();
  });

  it('opens only when paid in full with cleared money; voiding closes it again', async () => {
    const pay = (body: object) => console_('POST', `/billing/invoices/${invoiceId}/payments`, body);
    const part = { mode: 'bank', receivedOn: TODAY, reference: 'UTR00012345' };
    await ok(pay({ ...part, amountPaise: 1000_00 }), 201);
    expect(await refused('/fees/heads')).toBe(true); // part paid isn't enough

    const r = await ok(
      pay({
        mode: 'cheque',
        receivedOn: TODAY,
        amountPaise: 80_00,
        tdsPaise: 100_00,
        reference: '004512',
        bankName: 'SBI',
        instrumentDate: TODAY,
      }),
      201,
    );
    expect(await refused('/fees/heads')).toBe(true); // the cheque hasn't cleared
    const cheque = r.data.find((p: { mode: string }) => p.mode === 'cheque');
    await ok(console_('POST', `/billing/payments/${cheque.id}/clear`, { clearedOn: TODAY }));
    expect(await refused('/fees/heads')).toBe(false); // TDS counts
    const extend = await console_('POST', `/billing/invoices/${invoiceId}/extend`, {
      payBy: addDays(TODAY, 5),
      reason: 'Not needed any more',
    });
    expect(extend.statusCode).toBe(409);

    await ok(console_('POST', `/billing/payments/${cheque.id}/void`, { reason: 'Cheque bounced' }));
    expect(await refused('/fees/heads')).toBe(true);
    await ok(pay({ ...part, reference: 'UTR00099999', amountPaise: 180_00 }), 201);
    expect(await refused('/fees/heads')).toBe(false);
  });

  it('an unpaid messaging invoice stops billed messages, never the modules', async () => {
    await invoice('messaging', addDays(TODAY, -3));
    await t.ctx.billing.reload();
    await tenant.run(schoolId, () => {
      expect(t.ctx.billing.billedMessagesStopped()).toBe(true);
      expect(t.ctx.billing.isReadOnly('fees')).toBe(false);
    });
    expect(await refused('/fees/heads')).toBe(false);
    await tenant.run(t.schoolId, () => expect(t.ctx.billing.billedMessagesStopped()).toBe(false));
  });

  it('the app role can’t reach the extensions', async () => {
    await expect(tenant.run(schoolId, () => t.db.billingExtension.findMany())).rejects.toThrow();
  });
});
