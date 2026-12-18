import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { financialYearOf, todayIst } from '@usms/shared';
import { tenant } from '../src/platform/tenant.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Certificates slice 1: Bonafide and Character, office asks, principal issues, QR verify. */
let t: TestApp;
/** Audit entries from earlier test files stay (the log is append-only); count only this file's. */
const SINCE = new Date();
let admin: string;
let office: string;
let principal: string;
let teacher: string;
let accountant: string;
let thisYear: string;
let yearLabel: string;
let sectionA: string;
const kids = {} as Record<'riya' | 'kabir' | 'left', string>;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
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
const audits = (action: string) =>
  t.db.auditLog.findMany({ where: { action, at: { gte: SINCE } }, orderBy: { at: 'asc' } });

const admit = async (
  student: { firstName: string; lastName: string; gender: string },
  guardians: Array<{ name: string; relation: string; phone: string; isPrimary?: boolean }>,
) =>
  (
    await ok(
      api('POST', '/students', admin, {
        admittedOn: addDays(TODAY, -60),
        student: { ...student, dob: '2014-05-02' },
        guardians,
        enrollment: { sectionId: sectionA },
      }),
      201,
    )
  ).id as string;
const sharmas = [
  { name: 'Anita Sharma', relation: 'mother', phone: '9811100001', isPrimary: true },
  { name: 'Vikram Sharma', relation: 'father', phone: '9811100002' },
];

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'certificates']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'class_teacher')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  yearLabel = `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  thisYear = (
    await ok(
      api('POST', '/academic-years', admin, {
        label: yearLabel,
        startDate: start,
        endDate: addDays(start, 364),
        makeCurrent: true,
      }),
      201,
    )
  ).id;
  await ok(
    api('POST', '/academics/classes/quick-setup', admin, {
      yearId: thisYear,
      classes: [{ name: '7', sections: ['A'] }],
    }),
  );
  const classes = (await ok(api('GET', `/academics/classes?yearId=${thisYear}`, admin))).data;
  sectionA = classes[0].sections[0].id;
  kids.riya = await admit({ firstName: 'Riya', lastName: 'Sharma', gender: 'female' }, sharmas);
  kids.kabir = await admit({ firstName: 'Kabir', lastName: 'Rao', gender: 'male' }, [
    { name: 'Leela Rao', relation: 'grandparent', phone: '9811100003', isPrimary: true },
  ]);
  kids.left = await admit({ firstName: 'Meera', lastName: 'Iyer', gender: 'female' }, [
    { name: 'Ravi Iyer', relation: 'father', phone: '9811100004', isPrimary: true },
  ]);
  await ok(api('PATCH', `/students/${kids.left}`, admin, { status: 'left' }));
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('certificates — bonafide and character (slice 1)', () => {
  it('office and principal see the register; teachers and accountants do not', async () => {
    const l = await ok(api('GET', '/certificates', office));
    expect(l).toMatchObject({
      data: [],
      counts: { requested: 0, issued: 0, all: 0 },
      canRequest: true,
      canApprove: false,
    });
    expect((await ok(api('GET', '/certificates', principal))).canApprove).toBe(true);
    expect((await api('GET', '/certificates', teacher)).statusCode).toBe(403);
    expect((await api('GET', '/certificates', accountant)).statusCode).toBe(403);
  });

  it('previews what will print: parent named by the rules, class this year', async () => {
    const p = await ok(
      api('GET', `/certificates/preview?studentId=${kids.riya}&type=bonafide`, office),
    );
    expect(p.dues).toBeNull();
    expect(p.content).toMatchObject({
      studentName: 'Riya Sharma',
      gender: 'female',
      dob: '2014-05-02',
      // The primary guardian is the mother: named as such.
      parent: { relation: 'daughter', name: 'Anita Sharma' },
      classLabel: 'Class 7 A',
      yearLabel,
      leftOn: null,
    });
    const k = (
      await ok(api('GET', `/certificates/preview?studentId=${kids.kabir}&type=character`, office))
    ).content;
    expect(k.parent).toEqual({ relation: 'ward', name: 'Leela Rao' });
    expect(k.classLabel).toBe('Class 7');
    // A left student gets no bonafide, but a character certificate with the leaving date.
    const res = await api(
      'GET',
      `/certificates/preview?studentId=${kids.left}&type=bonafide`,
      office,
    );
    expect(res.statusCode).toBe(409);
    const c = (
      await ok(api('GET', `/certificates/preview?studentId=${kids.left}&type=character`, office))
    ).content;
    expect(c.leftOn).toBe(TODAY);
  });

  let bonafide: string;
  let verifyPath: string;

  it('the office asks: requested, the principal told, audited without names', async () => {
    const bad = await api('POST', '/certificates', office, {
      studentId: kids.riya,
      type: 'bonafide',
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().errors.map((e: { path: string }) => e.path)).toEqual(['purpose']);
    // Only the principal issues at once.
    expect(
      (
        await api('POST', '/certificates', office, {
          studentId: kids.riya,
          type: 'bonafide',
          purpose: 'Opening a bank account',
          issueNow: true,
        })
      ).statusCode,
    ).toBe(403);

    const c = await ok(
      api('POST', '/certificates', office, {
        studentId: kids.riya,
        type: 'bonafide',
        purpose: '  Opening a   bank account ',
      }),
      201,
    );
    bonafide = c.id;
    expect(c).toMatchObject({
      status: 'requested',
      number: null,
      verifyPath: null,
      purpose: 'Opening a bank account',
      student: { name: 'Riya Sharma' },
      content: { classLabel: 'Class 7 A', purpose: 'Opening a bank account' },
    });
    const told = await t.db.notification.findFirst({
      where: { type: 'certificates.certificate.requested' },
    });
    expect(told?.title).toBe('Bonafide certificate to approve');
    const a = (await audits('certificates.certificate.request')).at(-1)!;
    expect(JSON.stringify(a.after)).not.toContain('Riya');
    expect(
      (await ok(api('GET', '/certificates?status=requested', principal))).counts.requested,
    ).toBe(1);
  });

  it('the principal issues: numbered per type and year, frozen, verify shows the minimum', async () => {
    expect((await api('POST', `/certificates/${bonafide}/issue`, office)).statusCode).toBe(403);
    const c = await ok(api('POST', `/certificates/${bonafide}/issue`, principal));
    expect(c).toMatchObject({ status: 'issued', number: `BC/${yearLabel}/0001` });
    expect(c.verifyPath).toMatch(/^\/verify\/[A-Za-z0-9_-]{22}$/);
    verifyPath = c.verifyPath;
    expect((await api('POST', `/certificates/${bonafide}/issue`, principal)).statusCode).toBe(409);
    // The office who asked is told.
    expect(
      await t.db.notification.count({ where: { type: 'certificates.certificate.issued' } }),
    ).toBe(1);

    // A later change to the record doesn't change what was issued.
    await ok(api('PATCH', `/students/${kids.riya}`, admin, { firstName: 'Riyaa' }));
    const again = await ok(api('GET', `/certificates/${bonafide}`, office));
    expect(again.content.studentName).toBe('Riya Sharma');

    const code = verifyPath.split('/').at(-1)!;
    const v = await ok(api('GET', `/certificates/verify/${code}`));
    expect(v).toEqual({
      school: expect.any(String),
      type: 'bonafide',
      number: `BC/${yearLabel}/0001`,
      issuedOn: TODAY,
      status: 'valid',
      student: 'Riya S.',
    });
    expect(JSON.stringify(v)).not.toMatch(/2014|Anita|Class/);
    expect((await api('GET', `/certificates/verify/${'x'.repeat(22)}`)).statusCode).toBe(404);
  });

  it('the principal issues their own at once; character numbers run apart', async () => {
    const c = await ok(
      api('POST', '/certificates', principal, {
        studentId: kids.left,
        type: 'character',
        conduct: 'very_good',
        remark: 'A helpful class monitor',
        issueNow: true,
      }),
      201,
    );
    expect(c).toMatchObject({
      status: 'issued',
      number: `CC/${yearLabel}/0001`,
      conduct: 'very_good',
      content: { leftOn: TODAY, conduct: 'very_good', remark: 'A helpful class monitor' },
    });
    const b = await ok(
      api('POST', '/certificates', principal, {
        studentId: kids.kabir,
        type: 'bonafide',
        purpose: 'Passport',
        issueNow: true,
      }),
      201,
    );
    expect(b.number).toBe(`BC/${yearLabel}/0002`);
    // Bonafide for a left student is refused.
    const res = await api('POST', '/certificates', office, {
      studentId: kids.left,
      type: 'bonafide',
      purpose: 'Passport',
    });
    expect(res.statusCode).toBe(409);
  });

  it('declines with a reason and cancels an issued one: verify says cancelled', async () => {
    const c = await ok(
      api('POST', '/certificates', office, {
        studentId: kids.kabir,
        type: 'character',
        conduct: 'good',
      }),
      201,
    );
    expect(
      (await api('POST', `/certificates/${c.id}/decline`, principal, { reason: '' })).statusCode,
    ).toBe(400);
    const d = await ok(
      api('POST', `/certificates/${c.id}/decline`, principal, {
        reason: 'Ask the class teacher first',
      }),
    );
    expect(d).toMatchObject({
      status: 'declined',
      number: null,
      declineReason: 'Ask the class teacher first',
    });
    expect((await api('POST', `/certificates/${c.id}/issue`, principal)).statusCode).toBe(409);

    const x = await ok(
      api('POST', `/certificates/${bonafide}/cancel`, principal, { reason: 'Name spelt wrong' }),
    );
    expect(x).toMatchObject({
      status: 'cancelled',
      number: `BC/${yearLabel}/0001`,
      cancelReason: 'Name spelt wrong',
    });
    const code = verifyPath.split('/').at(-1)!;
    expect((await ok(api('GET', `/certificates/verify/${code}`))).status).toBe('cancelled');
    // The next bonafide doesn't reuse the cancelled number.
    const n = await ok(
      api('POST', '/certificates', principal, {
        studentId: kids.riya,
        type: 'bonafide',
        purpose: 'Bank account',
        issueNow: true,
      }),
      201,
    );
    expect(n.number).toBe(`BC/${yearLabel}/0003`);

    const l = await ok(api('GET', '/certificates?q=riyaa', office));
    expect(l.data.map((r: { number: string }) => r.number)).toEqual([`BC/${yearLabel}/0003`]);
    expect((await ok(api('GET', '/certificates?type=character', office))).data).toHaveLength(2);
    expect((await audits('certificates.certificate.cancel')).at(-1)!.after).toMatchObject({
      reason: 'Name spelt wrong',
      status: 'cancelled',
    });
  });

  it('certificates are never deleted', async () => {
    await expect(
      tenant.run(t.schoolId, () => t.db.$executeRaw`DELETE FROM cer_certificates`),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('certificates — transfer certificates (slice 2)', () => {
  let term1: string;
  const tcDetails = (over: object = {}) => ({
    reason: 'Parents moving to Pune',
    lastExam: 'Half-yearly exam: passed',
    promotion: 'na',
    applicationDate: TODAY,
    ...over,
  });

  beforeAll(async () => {
    await setModule(t, 'fees', true);
    const cls = (await ok(api('GET', `/academics/classes?yearId=${thisYear}`, admin))).data[0];
    const tuition = (
      await ok(
        api('POST', '/fees/heads', accountant, { name: 'Tuition fee', frequency: 'half_yearly' }),
        201,
      )
    ).id;
    await ok(
      api('PUT', `/fees/structures/${cls.id}`, accountant, {
        items: [{ headId: tuition, amountPaise: 400_000 }],
      }),
    );
    const mk = async (name: string, dueOn: string) =>
      (
        await ok(
          api('POST', '/fees/installments', accountant, { yearId: thisYear, name, dueOn }),
          201,
        )
      ).id as string;
    term1 = await mk('Term 1', addDays(TODAY, -30));
    // Term 2 falls due after the leaving dates below: it never blocks a TC.
    const term2 = await mk('Term 2', addDays(TODAY, 20));
    await ok(
      api('PUT', `/fees/plan/${tuition}`, accountant, {
        yearId: thisYear,
        installments: [
          { installmentId: term1, periods: 1 },
          { installmentId: term2, periods: 1 },
        ],
      }),
    );
    for (const id of [term1, term2])
      await ok(api('POST', `/fees/installments/${id}/raise`, accountant));
  });

  it('previews a TC: records filled in, fees owed by the leaving date only', async () => {
    const p = await ok(
      api('GET', `/certificates/preview?studentId=${kids.kabir}&type=tc&leftOn=${TODAY}`, office),
    );
    expect(p.dues).toEqual({
      owedPaise: 400_000,
      items: [
        { name: 'Term 1', dueOn: addDays(TODAY, -30), outstandingPaise: 400_000, finePaise: 0 },
      ],
      paidUpTo: null,
    });
    expect(p.content).toMatchObject({
      leftOn: TODAY,
      classLabel: 'Class 7',
      tc: {
        auto: {
          firstAdmission: { date: addDays(TODAY, -60), classLabel: 'Class 7' },
          duesPaidUpTo: null,
        },
        details: null,
      },
    });
    expect(
      (
        await api(
          'GET',
          `/certificates/preview?studentId=${kids.kabir}&type=tc&leftOn=${addDays(TODAY, 1)}`,
          office,
        )
      ).statusCode,
    ).toBe(409);
  });

  let kabirTc: string;

  it('fees owed block the TC until the principal gives a reason; issuing marks them left', async () => {
    const bad = await api('POST', '/certificates', office, {
      studentId: kids.kabir,
      type: 'tc',
      conduct: 'good',
    });
    expect(
      bad
        .json()
        .errors.map((e: { path: string }) => e.path)
        .sort(),
    ).toEqual(['leftOn', 'tc']);
    const c = await ok(
      api('POST', '/certificates', office, {
        studentId: kids.kabir,
        type: 'tc',
        conduct: 'good',
        leftOn: TODAY,
        tc: tcDetails(),
      }),
      201,
    );
    kabirTc = c.id;
    expect(c).toMatchObject({
      status: 'requested',
      leftOn: TODAY,
      dues: { owedPaise: 400_000 },
      content: {
        tc: { details: { reason: 'Parents moving to Pune', nationality: 'Indian', failed: 'No' } },
      },
    });
    // One TC at a time.
    expect(
      (
        await api('POST', '/certificates', office, {
          studentId: kids.kabir,
          type: 'tc',
          conduct: 'good',
          leftOn: TODAY,
          tc: tcDetails(),
        })
      ).statusCode,
    ).toBe(409);

    const blocked = await api('POST', `/certificates/${kabirTc}/issue`, principal, {});
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({ reason: 'dues_owed', owedPaise: 400_000 });
    expect((await ok(api('GET', `/students/${kids.kabir}`, admin))).status).toBe('active');

    const done = await ok(
      api('POST', `/certificates/${kabirTc}/issue`, principal, {
        duesReason: 'Family hardship; trust will pay',
      }),
    );
    expect(done).toMatchObject({
      status: 'issued',
      number: `TC/${yearLabel}/0001`,
      issuedWithDues: { paise: 400_000, reason: 'Family hardship; trust will pay' },
      dues: null,
    });
    expect((await ok(api('GET', `/students/${kids.kabir}`, admin))).status).toBe('left');
    const st = await t.db.student.findUniqueOrThrow({ where: { id: kids.kabir } });
    expect(st.leftOn?.toISOString().slice(0, 10)).toBe(TODAY);
    const en = await t.db.enrollment.findFirstOrThrow({ where: { studentId: kids.kabir } });
    expect(en.status).toBe('left');
    const a = (await audits('certificates.certificate.issue')).at(-1)!;
    expect(a.after).toMatchObject({ type: 'tc', duesPaise: 400_000, markedLeft: true });
    expect(JSON.stringify(a.after)).not.toContain('Kabir');
  });

  it('paid up: issued at once with “paid up to”; a left student can have one too', async () => {
    expect(
      (
        await api('POST', '/fees/payments', accountant, {
          studentId: kids.riya,
          yearId: thisYear,
          amountPaise: 400_000,
          mode: 'cash',
          idempotencyKey: randomUUID(),
        })
      ).statusCode,
    ).toBe(201);
    const c = await ok(
      api('POST', '/certificates', principal, {
        studentId: kids.riya,
        type: 'tc',
        conduct: 'excellent',
        leftOn: addDays(TODAY, -1),
        tc: tcDetails({ promotion: 'yes', promotedTo: 'Class 8', ncc: 'Scouts' }),
        issueNow: true,
      }),
      201,
    );
    expect(c).toMatchObject({
      status: 'issued',
      number: `TC/${yearLabel}/0002`,
      issuedWithDues: null,
    });
    expect(c.content.tc.auto.duesPaidUpTo).toMatch(/^Term 1 \(due /);
    const riya = await t.db.student.findUniqueOrThrow({ where: { id: kids.riya } });
    expect(riya.leftOn?.toISOString().slice(0, 10)).toBe(addDays(TODAY, -1));
    // No longer studying here: no bonafide.
    expect(
      (
        await api('POST', '/certificates', office, {
          studentId: kids.riya,
          type: 'bonafide',
          purpose: 'Bank',
        })
      ).statusCode,
    ).toBe(409);

    // Meera left earlier: her TC keeps her own leaving date on the student.
    const m = await ok(
      api('POST', '/certificates', principal, {
        studentId: kids.left,
        type: 'tc',
        conduct: 'very_good',
        leftOn: TODAY,
        tc: tcDetails(),
        issueNow: true,
        // She left after Term 1 fell due, so she owes it too.
        duesReason: 'Fee waived by the management committee',
      }),
      201,
    );
    expect(m).toMatchObject({ status: 'issued', issuedWithDues: { paise: 400_000 } });
    expect((await audits('certificates.certificate.issue')).at(-1)!.after).toMatchObject({
      markedLeft: false,
    });
  });

  it('a lost TC: the principal records duplicate copies, same number', async () => {
    expect(
      (await api('POST', `/certificates/${kabirTc}/copies`, office, { reason: 'Lost in transit' }))
        .statusCode,
    ).toBe(403);
    const c1 = await ok(
      api('POST', `/certificates/${kabirTc}/copies`, principal, { reason: 'Lost in transit' }),
    );
    expect(c1.copies).toMatchObject([{ copyNo: 1, reason: 'Lost in transit' }]);
    const c2 = await ok(
      api('POST', `/certificates/${kabirTc}/copies`, principal, {
        reason: 'Second copy for the new school',
      }),
    );
    expect(c2.copies.map((x: { copyNo: number }) => x.copyNo)).toEqual([1, 2]);
    expect(c2.number).toBe(`TC/${yearLabel}/0001`);
    expect((await audits('certificates.certificate.copy')).length).toBe(2);
    // Cancelled certificates get no copies.
    const cancelled = (await ok(api('GET', '/certificates?status=cancelled', office))).data[0];
    expect(
      (await api('POST', `/certificates/${cancelled.id}/copies`, principal, { reason: 'Lost it' }))
        .statusCode,
    ).toBe(409);
    await expect(
      tenant.run(t.schoolId, () => t.db.$executeRaw`UPDATE cer_copies SET reason = 'x'`),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('certificates — fee certificates (slice 3)', () => {
  const fy = financialYearOf(TODAY);
  const fyLabel = `FY ${fy}-${String((fy + 1) % 100).padStart(2, '0')}`;

  it('previews what was received in the financial year, by head, tuition apart', async () => {
    const p = await ok(
      api('GET', `/certificates/preview?studentId=${kids.riya}&type=fee&fy=${fy}`, office),
    );
    expect(p.content.fee).toMatchObject({
      period: { kind: 'fy', label: fyLabel, from: `${fy}-04-01`, to: `${fy + 1}-03-31` },
      heads: [{ name: 'Tuition fee', paise: 400_000, tuition: true }],
      tuitionPaise: 400_000,
      finesPaise: 0,
      convenienceFeePaise: 0,
      totalPaise: 400_000,
    });
    expect(p.content.fee.receipts).toHaveLength(1);
    // Kabir paid nothing: no certificate.
    expect(
      (await api('GET', `/certificates/preview?studentId=${kids.kabir}&type=fee&fy=${fy}`, office))
        .statusCode,
    ).toBe(409);
    expect(
      (
        await api(
          'GET',
          `/certificates/preview?studentId=${kids.riya}&type=fee&fy=${fy + 1}`,
          office,
        )
      ).statusCode,
    ).toBe(409);
    expect(
      (await api('GET', `/certificates/preview?studentId=${kids.riya}&type=fee`, office))
        .statusCode,
    ).toBe(409);
  });

  it('the office asks with the tuition heads chosen; the principal issues FC/…/0001', async () => {
    const bad = await api('POST', '/certificates', office, { studentId: kids.riya, type: 'fee' });
    expect(bad.json().errors.map((e: { path: string }) => e.path)).toEqual(['fee']);
    // None ticked as tuition: the tuition total is nil.
    const c = await ok(
      api('POST', '/certificates', office, {
        studentId: kids.riya,
        type: 'fee',
        fee: { fy, tuitionHeadIds: [] },
      }),
      201,
    );
    expect(c.content.fee).toMatchObject({ tuitionPaise: 0, totalPaise: 400_000 });
    await ok(api('POST', `/certificates/${c.id}/decline`, principal, { reason: 'Tick tuition' }));

    const heads = (
      await ok(api('GET', `/certificates/preview?studentId=${kids.riya}&type=fee&fy=${fy}`, office))
    ).content.fee.heads.map((h: { headId: string }) => h.headId);
    const ask = await ok(
      api('POST', '/certificates', office, {
        studentId: kids.riya,
        type: 'fee',
        fee: { fy, tuitionHeadIds: heads },
      }),
      201,
    );
    const done = await ok(api('POST', `/certificates/${ask.id}/issue`, principal, {}));
    expect(done).toMatchObject({
      status: 'issued',
      number: `FC/${yearLabel}/0001`,
      content: { fee: { tuitionPaise: 400_000, period: { label: fyLabel } } },
    });

    // An academic year instead.
    const a = await ok(
      api('POST', '/certificates', principal, {
        studentId: kids.riya,
        type: 'fee',
        fee: { yearId: thisYear },
        issueNow: true,
      }),
      201,
    );
    expect(a).toMatchObject({
      number: `FC/${yearLabel}/0002`,
      content: { fee: { period: { kind: 'academic', label: yearLabel }, tuitionPaise: 0 } },
    });
    expect((await ok(api('GET', '/certificates', office))).years[0]).toMatchObject({
      id: thisYear,
    });
  });
});
