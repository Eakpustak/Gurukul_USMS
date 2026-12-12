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

/**
 * Phase 6 exit check (docs/PHASES.md): a new session's admissions run fully inside USMS, through
 * the same endpoints the parent's online form, the office, the accountant and the principal use.
 *
 * Class 1 has 2 seats this year, 1 of them an RTE seat, and a ₹500 form fee. Aarav's mother
 * applies on the online form with a mobile code and pays the form fee at the office. The office
 * records Bina, allotted an RTE seat by the state, and Chetan, a walk-in. Aarav and Bina are
 * offered; Chetan can't be (the general seat is taken) and is waitlisted. Both are admitted into
 * 1-A; Bina goes on the RTE register and the principal approves her RTE concession. The
 * accountant raises Term 1: Aarav owes the admission fee and six months' tuition, Bina only the
 * admission fee. Aarav's mother pays at the counter; the office gets him a Bonafide certificate
 * the principal issues and anyone can verify. The office claims Bina's reimbursement from the
 * state.
 */
let t: TestApp;
const tok = {} as Record<'admin' | 'office' | 'principal' | 'acc', string>;
let yearId: string;
let classId: string;
let sectionA: string;
let tuition: string;
let admissionFee: string;
let term1: string;
const app = {} as Record<'aarav' | 'bina' | 'chetan', string>;
const kid = {} as Record<'aarav' | 'bina', string>;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TUITION = 150_000; // ₹1,500 a month
const ADMISSION = 500_000; // ₹5,000 once
const FORM_FEE = 50_000; // ₹500

const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT',
  url: string,
  token?: string,
  payload?: object,
) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: token ? bearer(token) : {},
    payload,
  });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.json();
};
const pub = (method: 'GET' | 'POST', url: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1/admissions/public${url}`,
    payload,
    remoteAddress: '10.6.0.1',
  });
const appOf = async (q: string) =>
  (await ok(api('GET', `/admissions/applications?yearId=${yearId}&q=${q}`, tok.office))).data[0];
const dues = (studentId: string) => ok(api('GET', `/fees/students/${studentId}/dues`, tok.acc));

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees', 'admissions', 'rte', 'certificates'])
    await setModule(t, m, true);
  await resetSchoolData(t.db);
  tok.admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  tok.office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  tok.principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  tok.acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;

  const start = addDays(TODAY, -30);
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
  await ok(
    api('POST', '/academics/classes/quick-setup', tok.admin, {
      yearId,
      classes: [{ name: '1', sections: ['A'] }],
    }),
  );
  const cls = (await ok(api('GET', `/academics/classes?yearId=${yearId}`, tok.admin))).data[0];
  classId = cls.id;
  sectionA = cls.sections[0].id;

  // Fees: tuition monthly, the admission fee once; Term 1 (6 months + admission), Term 2.
  tuition = (
    await ok(
      api('POST', '/fees/heads', tok.acc, { name: 'Tuition fee', frequency: 'monthly' }),
      201,
    )
  ).id;
  admissionFee = (
    await ok(api('POST', '/fees/heads', tok.acc, { name: 'Admission fee', frequency: 'once' }), 201)
  ).id;
  await ok(
    api('PUT', `/fees/structures/${classId}`, tok.acc, {
      items: [
        { headId: tuition, amountPaise: TUITION },
        { headId: admissionFee, amountPaise: ADMISSION },
      ],
    }),
  );
  const inst = async (name: string, dueOn: string) =>
    (await ok(api('POST', '/fees/installments', tok.acc, { yearId, name, dueOn }), 201))
      .id as string;
  term1 = await inst('Term 1', addDays(TODAY, 10));
  const term2 = await inst('Term 2', addDays(TODAY, 180));
  await ok(
    api('PUT', `/fees/plan/${tuition}`, tok.acc, {
      yearId,
      installments: [
        { installmentId: term1, periods: 6 },
        { installmentId: term2, periods: 6 },
      ],
    }),
  );
  await ok(
    api('PUT', `/fees/plan/${admissionFee}`, tok.acc, {
      yearId,
      installments: [{ installmentId: term1, periods: 1 }],
    }),
  );
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('Phase 6 exit: the principal sets up this session’s admissions', () => {
  it('2 seats in Class 1 with 1 RTE seat, a ₹500 form fee, RTE covering tuition, the form open', async () => {
    const seats = await ok(
      api('PUT', '/admissions/seats', tok.principal, {
        yearId,
        classes: [{ classId, seats: 2, rteSeats: 1, test: false, formFeePaise: FORM_FEE }],
      }),
    );
    expect(seats.classes[0]).toMatchObject({ seats: 2, rteSeats: 1, formFeePaise: FORM_FEE });
    await ok(api('PUT', '/rte/settings', tok.principal, { headIds: [tuition] }));
    await ok(
      api('PUT', '/rte/rates', tok.principal, { yearId, defaultPaise: 1_200_000, classes: [] }),
    );
    await ok(api('PUT', '/admissions/form', tok.principal, { enabled: true, yearId }));
    const form = await ok(pub('GET', '/form'));
    expect(form.classes.map((c: { label: string }) => c.label)).toEqual(['Class 1']);
  });
});

describe('Phase 6 exit: applications', () => {
  it('Aarav’s mother applies online with a mobile code; she pays the form fee at the office', async () => {
    smsOutbox.length = 0;
    expect((await pub('POST', '/code', { phone: '9822200001' })).statusCode).toBe(200);
    const code = smsOutbox.at(-1)!.text.slice(0, 6);
    const sent = await pub('POST', '/applications', {
      phone: '9822200001',
      code,
      classId,
      firstName: 'Aarav',
      lastName: 'Nanda',
      dob: '2020-06-14',
      gender: 'male',
      guardianName: 'Sushma Nanda',
      guardianRelation: 'mother',
      consent: true,
    });
    expect(sent.statusCode, sent.body).toBe(201);
    const a = await appOf('9822200001');
    app.aarav = a.id;
    expect(a).toMatchObject({ stage: 'applied', source: 'online', rte: null });

    const fee = await ok(
      api('POST', `/admissions/applications/${a.id}/form-fee`, tok.office, {
        mode: 'cash',
        idempotencyKey: randomUUID(),
      }),
    );
    expect(fee.formFee).toMatchObject({ amountPaise: FORM_FEE });
    expect(fee.formFee.receipt).toMatchObject({ amountPaise: FORM_FEE, mode: 'cash' });
  });

  it('the office records Bina on an RTE seat and Chetan, a walk-in', async () => {
    const record = (body: object) =>
      ok(
        api('POST', '/admissions/applications', tok.office, {
          yearId,
          classId,
          dob: '2020-09-01',
          guardianRelation: 'father',
          source: 'walk_in',
          stage: 'applied',
          ...body,
        }),
        201,
      );
    const b = await record({
      firstName: 'Bina',
      lastName: 'Sethi',
      gender: 'female',
      guardianName: 'Ramesh Sethi',
      guardianPhone: '9822200002',
      rte: true,
      rteRef: 'RTE/2026/07781',
      rteAllottedOn: addDays(TODAY, -7),
    });
    app.bina = b.id;
    expect(b.rte).toEqual({ ref: 'RTE/2026/07781', allottedOn: addDays(TODAY, -7) });
    app.chetan = (
      await record({
        firstName: 'Chetan',
        lastName: 'Das',
        gender: 'male',
        guardianName: 'Vijay Das',
        guardianPhone: '9822200003',
      })
    ).id;
  });

  it('Aarav and Bina are offered; Chetan can’t be and is waitlisted', async () => {
    const move = (id: string, stage: string) =>
      api('POST', `/admissions/applications/${id}/stage`, tok.office, { stage });
    await ok(move(app.aarav, 'offered'));
    const bina = await ok(move(app.bina, 'offered'));
    expect(bina.seats.rte).toEqual({ total: 1, taken: 1 });
    const full = await move(app.chetan, 'offered');
    expect(full.statusCode).toBe(409);
    expect(full.json().detail).toMatch(/All 1 general seats are taken/);
    await ok(move(app.chetan, 'waitlisted'));
  });
});

describe('Phase 6 exit: admission', () => {
  it('both are admitted into 1-A; Bina is on the RTE register and her concession is approved', async () => {
    const who = {
      aarav: { gender: 'male', dob: '2020-06-14' },
      bina: { gender: 'female', dob: '2020-09-01' },
    } as const;
    for (const k of ['aarav', 'bina'] as const) {
      const a = await ok(
        api('POST', `/admissions/applications/${app[k]}/admit`, tok.office, {
          sectionId: sectionA,
          ...who[k],
        }),
      );
      expect(a.stage).toBe('admitted');
      kid[k] = a.studentId;
    }
    const register = await ok(api('GET', `/rte?yearId=${yearId}`, tok.office));
    expect(register.data).toHaveLength(1);
    expect(register.data[0]).toMatchObject({
      studentId: kid.bina,
      allotmentRef: 'RTE/2026/07781',
      concession: 'pending',
    });
    const pending = await ok(api('GET', '/fees/concessions?status=pending', tok.principal));
    const rte = pending.data.find((c: { kind: string }) => c.kind === 'rte');
    await ok(
      api('POST', `/fees/concessions/${rte.id}/decide`, tok.principal, { decision: 'approve' }),
    );
    expect((await ok(api('GET', `/rte?yearId=${yearId}`, tok.office))).data[0].concession).toBe(
      'approved',
    );
    const counts = (await ok(api('GET', `/admissions/applications?yearId=${yearId}`, tok.office)))
      .counts;
    expect(counts).toMatchObject({ admitted: 2, waitlisted: 1 });
  });
});

describe('Phase 6 exit: first fees', () => {
  it('Term 1: Aarav owes the admission fee and six months’ tuition, Bina only the admission fee', async () => {
    const r = await ok(api('POST', `/fees/installments/${term1}/raise`, tok.acc));
    expect(r).toMatchObject({ raised: 2 });
    expect((await dues(kid.aarav)).balancePaise).toBe(ADMISSION + 6 * TUITION);
    expect((await dues(kid.bina)).balancePaise).toBe(ADMISSION);
  });

  it('Aarav’s mother pays at the counter; nothing is left for Term 1', async () => {
    const pay = await ok(
      api('POST', '/fees/payments', tok.acc, {
        studentId: kid.aarav,
        yearId,
        amountPaise: ADMISSION + 6 * TUITION,
        mode: 'upi',
        reference: 'UPI99112233',
        idempotencyKey: randomUUID(),
      }),
      201,
    );
    expect(pay.receiptNo).toBeTruthy();
    expect((await dues(kid.aarav)).balancePaise).toBe(0);
  });
});

describe('Phase 6 exit: certificates and RTE reimbursement', () => {
  it('the office asks for Aarav’s Bonafide certificate; the principal issues it; anyone verifies it', async () => {
    const c = await ok(
      api('POST', '/certificates', tok.office, {
        studentId: kid.aarav,
        type: 'bonafide',
        purpose: 'Bank account opening',
      }),
      201,
    );
    expect(c.status).toBe('requested');
    expect((await api('POST', `/certificates/${c.id}/issue`, tok.office)).statusCode).toBe(403);
    const issued = await ok(api('POST', `/certificates/${c.id}/issue`, tok.principal));
    expect(issued.status).toBe('issued');
    const v = await ok(api('GET', `/certificates/verify/${issued.verifyPath.split('/').at(-1)}`));
    expect(JSON.stringify(v)).toContain('Aarav');
  });

  it('the office claims Bina’s reimbursement from the state at its rate', async () => {
    const claim = await ok(
      api('POST', '/rte/claims', tok.office, { yearId, name: 'First installment' }),
      201,
    );
    expect(claim.lines).toHaveLength(1);
    expect(claim.lines[0]).toMatchObject({ studentId: kid.bina, amountPaise: 1_200_000 });
    const sent = await ok(
      api('POST', `/rte/claims/${claim.id}/submit`, tok.office, { submittedOn: TODAY }),
    );
    expect(sent).toMatchObject({ status: 'submitted', totalPaise: 1_200_000 });
  });

  it('every step is on the audit trail', async () => {
    const count = (action: string) => t.db.auditLog.count({ where: { action } });
    for (const action of ['admissions.seats.update', 'rte.student.create', 'rte.claim.submit'])
      expect(await count(action), action).toBeGreaterThan(0);
  });
});
