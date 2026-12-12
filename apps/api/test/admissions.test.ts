import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { todayIst } from '@usms/shared';
import { smsOutbox } from '../src/modules/core-auth/index.js';
import { yearBefore } from '../src/modules/admissions/services/erasure.service.js';
import { tenant } from '../src/platform/tenant.js';
import { fakeRazorpay } from './fakes/razorpay.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  TEST_SCHOOL,
  type TestApp,
} from './helpers.js';

/** Admissions slice 1: the office register of enquiries and applications (admissions.md). */
let t: TestApp;
let admin: string;
let office: string;
let principal: string;
let teacher: string;
let accountant: string;
let thisYear: string;
let nextYear: string;
let pastYear: string;
const cls = {} as Record<'next1' | 'next6' | 'this6', string>;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.json();
};
const paths = async (p: ReturnType<typeof api>) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(400);
  return res.json().errors.map((e: { path: string }) => e.path);
};
const year = (label: string, start: string, end: string, makeCurrent = false) =>
  ok(
    api('POST', '/academic-years', admin, { label, startDate: start, endDate: end, makeCurrent }),
    201,
  );
const classesOf = async (yearId: string, names: string[]) => {
  await ok(
    api('POST', '/academics/classes/quick-setup', admin, {
      yearId,
      classes: names.map((name) => ({ name, sections: ['A'] })),
    }),
  );
  return (await ok(api('GET', `/academics/classes?yearId=${yearId}`, admin))).data as Array<{
    id: string;
    name: string;
  }>;
};
const enquiry = (over: object = {}) => ({
  yearId: nextYear,
  classId: cls.next1,
  firstName: 'Aarav',
  lastName: 'Mishra',
  dob: '2021-06-10',
  gender: 'male',
  guardianName: 'Sunita Mishra',
  guardianRelation: 'mother',
  guardianPhone: '+91 98765 43210',
  source: 'phone',
  ...over,
});

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'admissions']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'class_teacher')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  const label = (n: number) => `${n}-${String((n + 1) % 100).padStart(2, '0')}`;
  pastYear = (await year(label(y - 1), addDays(start, -365), addDays(start, -1))).id;
  thisYear = (await year(label(y), start, addDays(start, 364), true)).id;
  nextYear = (await year(label(y + 1), addDays(start, 365), addDays(start, 729))).id;
  cls.this6 = (await classesOf(thisYear, ['6'])).find((c) => c.name === '6')!.id;
  const next = await classesOf(nextYear, ['1', '6']);
  cls.next1 = next.find((c) => c.name === '1')!.id;
  cls.next6 = next.find((c) => c.name === '6')!.id;
  // Class 1 interviews its applicants (slice 2); other classes don't.
  await ok(
    api('PUT', '/admissions/seats', principal, {
      yearId: nextYear,
      classes: [{ classId: cls.next1, seats: null, test: true }],
    }),
  );
});

afterAll(async () => {
  await t.db.admissionApplication.deleteMany();
  await t.db.admissionClassPlan.deleteMany();
  await t.db.admissionSettings.deleteMany();
  await t.db.admissionFormCode.deleteMany();
  await t.db.admissionOnlineSubmission.deleteMany();
  await resetSchoolData(t.db);
  await t.close();
});

describe('admissions — register (slice 1)', () => {
  it('offers this year and later ones with their classes; office and principal only', async () => {
    const o = await ok(api('GET', '/admissions/options', office));
    expect(o.years.map((x: { id: string }) => x.id)).toEqual([thisYear, nextYear]);
    expect(o.years[1].classes.map((c: { label: string }) => c.label)).toEqual([
      'Class 1',
      'Class 6',
    ]);
    await ok(api('GET', '/admissions/options', principal));
    expect((await api('GET', '/admissions/options', teacher)).statusCode).toBe(403);
    expect((await api('GET', '/admissions/options', accountant)).statusCode).toBe(403);
  });

  it('the office records an enquiry: numbered per year, mobile tidied, counts updated', async () => {
    const a = await ok(api('POST', '/admissions/applications', office, enquiry()), 201);
    expect(a).toMatchObject({
      number: 'A-0001',
      classLabel: 'Class 1',
      stage: 'enquiry',
      source: 'phone',
      guardianPhone: '9876543210',
      moves: ['applied', 'rejected', 'withdrawn'],
    });
    const b = await ok(
      api(
        'POST',
        '/admissions/applications',
        principal,
        enquiry({
          firstName: 'Bina',
          guardianName: 'Ravi Das',
          classId: cls.next6,
          stage: 'applied',
          guardianPhone: '9123456780',
        }),
      ),
      201,
    );
    expect(b.number).toBe('A-0002');
    // Another year starts at A-0001 again.
    const c = await ok(
      api(
        'POST',
        '/admissions/applications',
        office,
        enquiry({ yearId: thisYear, classId: cls.this6, firstName: 'Chirag' }),
      ),
      201,
    );
    expect(c.number).toBe('A-0001');

    const list = await ok(api('GET', `/admissions/applications?yearId=${nextYear}`, office));
    expect(list.counts).toMatchObject({ all: 2, enquiry: 1, applied: 1, offered: 0 });
    expect(list.data.map((x: { firstName: string }) => x.firstName).sort()).toEqual([
      'Aarav',
      'Bina',
    ]);
    const applied = await ok(
      api('GET', `/admissions/applications?yearId=${nextYear}&stage=applied`, office),
    );
    expect(applied.data.map((x: { firstName: string }) => x.firstName)).toEqual(['Bina']);
    expect(applied.counts.all).toBe(2);
    for (const q of ['aarav', 'A-0001', '43210', 'sunita'])
      expect(
        (await ok(api('GET', `/admissions/applications?yearId=${nextYear}&q=${q}`, office))).data,
        q,
      ).toHaveLength(1);
    const byClass = await ok(
      api('GET', `/admissions/applications?yearId=${nextYear}&classId=${cls.next6}`, office),
    );
    expect(byClass.counts).toMatchObject({ all: 1, applied: 1 });
  });

  it('checks the year, class, mobile and date of birth; teachers can’t record', async () => {
    expect(
      await paths(api('POST', '/admissions/applications', office, enquiry({ yearId: pastYear }))),
    ).toEqual(['yearId']);
    expect(
      await paths(api('POST', '/admissions/applications', office, enquiry({ classId: cls.this6 }))),
    ).toEqual(['classId']);
    expect(
      await paths(
        api('POST', '/admissions/applications', office, enquiry({ guardianPhone: '12345' })),
      ),
    ).toEqual(['guardianPhone']);
    expect(
      await paths(
        api('POST', '/admissions/applications', office, enquiry({ dob: addDays(TODAY, 3) })),
      ),
    ).toEqual(['dob']);
    // Online applications come from the public form only.
    expect(
      (await api('POST', '/admissions/applications', office, enquiry({ source: 'online' })))
        .statusCode,
    ).toBe(400);
    expect((await api('POST', '/admissions/applications', teacher, enquiry())).statusCode).toBe(
      403,
    );
  });

  it('moves follow the stages; reopening needs a note; every move is audited without names', async () => {
    const list = await ok(
      api('GET', `/admissions/applications?yearId=${nextYear}&q=aarav`, office),
    );
    const id = list.data[0].id as string;
    const move = (stage: string, note?: string, token = office) =>
      api('POST', `/admissions/applications/${id}/stage`, token, {
        stage,
        ...(note ? { note } : {}),
      });

    // Enquiry can't jump to Offered.
    expect((await move('offered')).statusCode).toBe(409);
    expect((await ok(move('applied'))).stage).toBe('applied');
    const tested = await ok(move('test', 'Interview on Saturday 10 am'));
    expect(tested).toMatchObject({ stage: 'test', stageNote: 'Interview on Saturday 10 am' });
    expect(tested.stageChangedBy).toEqual(expect.any(String));
    expect((await ok(move('waitlisted'))).moves).toEqual(['offered', 'rejected', 'withdrawn']);
    expect((await ok(move('offered', undefined, principal))).moves).toEqual([
      'waitlisted',
      'withdrawn',
    ]);
    expect((await move('rejected')).statusCode).toBe(409);
    await ok(move('withdrawn', 'Family moved to Pune'));
    expect(await paths(move('applied'))).toEqual(['note']);
    expect((await ok(move('applied', 'They are staying after all'))).stage).toBe('applied');
    expect((await move('test', undefined, teacher)).statusCode).toBe(403);

    const trail = await t.db.auditLog.findMany({
      where: { entity: 'admission_application', entityId: id },
      orderBy: { at: 'asc' },
    });
    expect(trail.map((a) => a.action)).toEqual([
      'admissions.application.create',
      ...Array(6).fill('admissions.application.move'),
    ]);
    const text = JSON.stringify(trail);
    expect(text).not.toMatch(/Aarav|Mishra|Sunita|98765|Pune|Saturday/);
    expect(trail.at(-1)!.after).toMatchObject({
      number: 'A-0001',
      stage: 'applied',
      withNote: true,
    });
  });

  it('details can be changed (not the stage); the audit keeps which fields, not their values', async () => {
    const [a] = (
      await ok(api('GET', `/admissions/applications?yearId=${nextYear}&q=aarav`, office))
    ).data;
    const changed = await ok(
      api('PATCH', `/admissions/applications/${a.id}`, office, {
        classId: cls.next6,
        guardianEmail: 'sunita@example.in',
        previousSchool: 'Little Stars Play School',
      }),
    );
    expect(changed).toMatchObject({
      classLabel: 'Class 6',
      guardianEmail: 'sunita@example.in',
      stage: 'applied',
    });
    expect(
      await paths(api('PATCH', `/admissions/applications/${a.id}`, office, { classId: cls.this6 })),
    ).toEqual(['classId']);
    expect((await api('PATCH', `/admissions/applications/${a.id}`, office, {})).statusCode).toBe(
      400,
    );
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'admissions.application.update', entityId: a.id },
    });
    expect(audit.after).toMatchObject({ changed: ['classId', 'guardianEmail', 'previousSchool'] });
    expect(JSON.stringify(audit)).not.toMatch(/sunita@|Little Stars/);
  });
});

describe('admissions — seats and the test stage per class (slice 2)', () => {
  const add = async (firstName: string, classId = cls.next1) =>
    (
      await ok(
        api(
          'POST',
          '/admissions/applications',
          office,
          enquiry({ firstName, classId, stage: 'applied', guardianName: `${firstName} Parent` }),
        ),
        201,
      )
    ).id as string;
  const move = (id: string, body: object, token = office) =>
    api('POST', `/admissions/applications/${id}/stage`, token, body);
  const seatsOf = async (token = office) =>
    (await ok(api('GET', `/admissions/seats?yearId=${nextYear}`, token))) as {
      canManage: boolean;
      classes: Array<{
        classId: string;
        label: string;
        seats: number | null;
        test: boolean;
        offered: number;
        waitlisted: number;
        inProgress: number;
      }>;
    };

  it('lists every class of the year; only the principal sets seats and tests', async () => {
    const office6 = await seatsOf();
    expect(office6.canManage).toBe(false);
    expect(office6.classes.map((c) => [c.label, c.seats, c.test])).toEqual([
      ['Class 1', null, true],
      ['Class 6', null, false],
    ]);
    expect((await seatsOf(principal)).canManage).toBe(true);
    const put = (body: object, token = principal) => api('PUT', '/admissions/seats', token, body);
    expect(
      (
        await put(
          { yearId: nextYear, classes: [{ classId: cls.next1, seats: 1, test: true }] },
          office,
        )
      ).statusCode,
    ).toBe(403);
    expect((await api('GET', `/admissions/seats?yearId=${nextYear}`, teacher)).statusCode).toBe(
      403,
    );
    expect(
      await paths(
        put({ yearId: nextYear, classes: [{ classId: cls.next1, seats: -1, test: true }] }),
      ),
    ).toEqual(['classes.0.seats']);
    expect(
      await paths(
        put({ yearId: nextYear, classes: [{ classId: cls.this6, seats: 5, test: false }] }),
      ),
    ).toEqual(['classes.0.classId']);
    const saved = await ok(
      put({
        yearId: nextYear,
        classes: [
          { classId: cls.next1, seats: 1, test: true },
          { classId: cls.next6, seats: null, test: false },
        ],
      }),
    );
    expect(saved.classes[0]).toMatchObject({ seats: 1, test: true });
    // Only the class that changed is audited.
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'admissions.seats.update' },
      orderBy: { at: 'desc' },
    });
    expect(audit.after).toEqual({
      classes: [{ classId: cls.next1, seats: 1, test: true, formFeePaise: null, rteSeats: null }],
    });
  });

  it('Test / interview only where the class has it', async () => {
    const six = await add('Farhan', cls.next6);
    const a = await ok(api('GET', `/admissions/applications/${six}`, office));
    expect(a.moves).toEqual(['offered', 'waitlisted', 'rejected', 'withdrawn']);
    expect((await move(six, { stage: 'test' })).statusCode).toBe(409);
    const one = await add('Gauri');
    expect((await ok(api('GET', `/admissions/applications/${one}`, office))).moves).toContain(
      'test',
    );
  });

  it('an offer beyond the seats is refused unless the principal makes it', async () => {
    const first = await add('Hari');
    const second = await add('Ira');
    const offered = await ok(move(first, { stage: 'offered' }));
    expect(offered.seats).toEqual({ total: 1, offered: 1, admitted: 0, rte: null });

    const full = await move(second, { stage: 'offered' });
    expect(full.statusCode).toBe(409);
    expect(full.json()).toMatchObject({ reason: 'seats_full', seats: 1, taken: 1 });
    expect((await move(second, { stage: 'offered', beyondSeats: true })).statusCode).toBe(403);
    expect((await ok(api('GET', `/admissions/applications/${second}`, office))).stage).toBe(
      'applied',
    );

    const over = await ok(move(second, { stage: 'offered', beyondSeats: true }, principal));
    expect(over.seats).toEqual({ total: 1, offered: 2, admitted: 0, rte: null });
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'admissions.application.move', entityId: second },
      orderBy: { at: 'desc' },
    });
    expect(audit.after).toMatchObject({ stage: 'offered', beyondSeats: true });

    const c1 = (await seatsOf()).classes.find((c) => c.classId === cls.next1)!;
    expect(c1).toMatchObject({ seats: 1, offered: 2 });

    // Freeing a seat lets the office offer again.
    await ok(move(second, { stage: 'withdrawn' }));
    await ok(move(first, { stage: 'waitlisted' }));
    expect((await ok(move(first, { stage: 'offered' }))).stage).toBe('offered');
  });

  it('an offered application can’t change into a class with no seats left', async () => {
    await ok(
      api('PUT', '/admissions/seats', principal, {
        yearId: nextYear,
        classes: [{ classId: cls.next6, seats: 0, test: false }],
      }),
    );
    const [hari] = (
      await ok(api('GET', `/admissions/applications?yearId=${nextYear}&q=hari`, office))
    ).data;
    const res = await api('PATCH', `/admissions/applications/${hari.id}`, office, {
      classId: cls.next6,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().reason).toBe('seats_full');
    // Not offered: free to change class.
    const [ira] = (
      await ok(api('GET', `/admissions/applications?yearId=${nextYear}&q=ira`, office))
    ).data;
    expect(
      (await ok(api('PATCH', `/admissions/applications/${ira.id}`, office, { classId: cls.next6 })))
        .classLabel,
    ).toBe('Class 6');
  });
});

describe('admissions — admit as a student (slice 3)', () => {
  let sectionOf: (classId: string) => string;
  const find = async (q: string) =>
    (await ok(api('GET', `/admissions/applications?yearId=${nextYear}&q=${q}`, office)))
      .data[0] as {
      id: string;
      stage: string;
    };
  const admit = (id: string, body: object, token = office) =>
    api('POST', `/admissions/applications/${id}/admit`, token, body);

  beforeAll(async () => {
    const o = await ok(api('GET', '/admissions/options', office));
    const classes = o.years.find((y: { id: string }) => y.id === nextYear).classes as Array<{
      id: string;
      sections: Array<{ id: string; name: string }>;
    }>;
    sectionOf = (classId) => classes.find((c) => c.id === classId)!.sections[0]!.id;
  });

  it('only an offered application, into a section of its class, with gender and birth date', async () => {
    const gauri = await find('gauri');
    expect(gauri.stage).toBe('applied');
    expect(
      (
        await admit(gauri.id, {
          sectionId: sectionOf(cls.next1),
          gender: 'female',
          dob: '2021-01-05',
        })
      ).statusCode,
    ).toBe(409);
    const hari = await find('hari');
    expect(hari.stage).toBe('offered');
    expect(
      await paths(
        admit(hari.id, { sectionId: sectionOf(cls.next6), gender: 'male', dob: '2021-01-05' }),
      ),
    ).toEqual(['sectionId']);
    expect(
      await paths(admit(hari.id, { sectionId: sectionOf(cls.next1), dob: '2021-01-05' })),
    ).toEqual(['gender']);
    expect(
      (
        await admit(
          hari.id,
          { sectionId: sectionOf(cls.next1), gender: 'male', dob: '2021-01-05' },
          teacher,
        )
      ).statusCode,
    ).toBe(403);
  });

  it('makes the student in next year’s section with the parent, and marks it Admitted', async () => {
    const hari = await find('hari');
    const a = await ok(
      admit(hari.id, {
        sectionId: sectionOf(cls.next1),
        gender: 'male',
        dob: '2021-01-05',
        rollNo: 7,
      }),
    );
    expect(a).toMatchObject({
      stage: 'admitted',
      moves: [],
      seats: { total: 1, offered: 0, admitted: 1 },
    });
    expect(a.studentId).toEqual(expect.any(String));

    const st = await ok(api('GET', `/students/${a.studentId}`, office));
    expect(st).toMatchObject({ firstName: 'Hari', gender: 'male', dob: '2021-01-05' });
    expect(st.placements).toHaveLength(1);
    expect(st.placements[0]).toMatchObject({ yearId: nextYear, classLabel: 'Class 1', rollNo: 7 });
    expect(st.guardians[0]).toMatchObject({
      name: 'Hari Parent',
      phone: '9876543210',
      isPrimary: true,
    });

    // On the students list now, with the class they join next year.
    const list = await ok(api('GET', '/students?q=hari', office));
    expect(list.data[0].placement).toMatchObject({ yearId: nextYear, classLabel: 'Class 1' });

    // Final: no moves, edits or second admission; the admitted child keeps the seat.
    expect(
      (await admit(a.id, { sectionId: sectionOf(cls.next1), gender: 'male', dob: '2021-01-05' }))
        .statusCode,
    ).toBe(409);
    expect(
      (await api('POST', `/admissions/applications/${a.id}/stage`, office, { stage: 'withdrawn' }))
        .statusCode,
    ).toBe(409);
    expect(
      (await api('PATCH', `/admissions/applications/${a.id}`, office, { note: 'x' })).statusCode,
    ).toBe(409);
    const gauri = await find('gauri');
    const full = await api('POST', `/admissions/applications/${gauri.id}/stage`, office, {
      stage: 'offered',
    });
    expect(full.json()).toMatchObject({ reason: 'seats_full', taken: 1 });
    // Admitted is never a move.
    expect(
      (
        await api('POST', `/admissions/applications/${gauri.id}/stage`, office, {
          stage: 'admitted',
        })
      ).statusCode,
    ).toBe(409);

    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'admissions.application.admit', entityId: a.id },
    });
    expect(audit.after).toMatchObject({ stage: 'admitted', studentId: a.studentId });
    expect(JSON.stringify(audit)).not.toMatch(/Hari|98765/);
    expect(
      await t.db.auditLog.count({
        where: { action: 'students.student.admit', entityId: a.studentId },
      }),
    ).toBe(1);
  });

  it('a brother or sister links to the same parent', async () => {
    const j = await ok(
      api(
        'POST',
        '/admissions/applications',
        office,
        enquiry({
          firstName: 'Jaya',
          classId: cls.next6,
          stage: 'applied',
          guardianName: 'Hari Parent',
        }),
      ),
      201,
    );
    await ok(
      api('POST', `/admissions/applications/${j.id}/stage`, principal, {
        stage: 'offered',
        beyondSeats: true,
      }),
    );
    const a = await ok(
      admit(j.id, { sectionId: sectionOf(cls.next6), gender: 'female', dob: '2019-03-02' }),
    );
    const st = await ok(api('GET', `/students/${a.studentId}`, office));
    expect(st.guardians[0].siblings.map((x: { name: string }) => x.name)).toEqual(['Hari Mishra']);
  });

  it('nothing is made for an application that isn’t offered', async () => {
    const before = await t.db.student.count();
    const k = await ok(
      api(
        'POST',
        '/admissions/applications',
        office,
        enquiry({
          firstName: 'Kiran',
          classId: cls.next6,
          stage: 'applied',
          guardianPhone: '9000000011',
        }),
      ),
      201,
    );
    // A stale admit: the application is not offered by the time it runs.
    expect(
      (await admit(k.id, { sectionId: sectionOf(cls.next6), gender: 'male', dob: '2020-01-01' }))
        .statusCode,
    ).toBe(409);
    expect(await t.db.student.count()).toBe(before);
  });
});

describe('admissions — public online form (slice 4)', () => {
  const pub = (method: 'GET' | 'POST', url: string, payload?: object, ip = '10.0.0.1') =>
    t.app.inject({ method, url: `/api/v1/admissions/public${url}`, payload, remoteAddress: ip });
  const lastCode = (phone: string) =>
    smsOutbox
      .filter((m) => m.to === phone)
      .at(-1)!
      .text.slice(0, 6);
  const ageCodes = () =>
    t.db.$executeRaw`UPDATE adm_form_codes SET created_at = created_at - interval '2 hours'`;
  const child = (over: object = {}) => ({
    phone: '9811111111',
    classId: cls.next1,
    firstName: 'Meera',
    lastName: 'Jena',
    dob: '2021-02-03',
    gender: 'female',
    guardianName: 'Anil Jena',
    guardianRelation: 'father',
    consent: true,
    ...over,
  });
  const apply = async (over: object = {}) => {
    const phone = (over as { phone?: string }).phone ?? '9811111111';
    expect((await pub('POST', '/code', { phone })).statusCode).toBe(200);
    return pub('POST', '/applications', child({ code: lastCode(phone), ...over }));
  };

  it('is closed until the principal opens it for a year', async () => {
    expect((await pub('GET', '/form')).statusCode).toBe(404);
    expect((await pub('POST', '/code', { phone: '9811111111' })).statusCode).toBe(404);
    const s = await ok(api('GET', '/admissions/form', office));
    expect(s).toMatchObject({ enabled: false, canManage: false, path: '/apply' });
    expect(s.consentShown).toMatch(/^I agree that .+ may use these details/);
    const put = (body: object, token = principal) => api('PUT', '/admissions/form', token, body);
    expect((await put({ enabled: true, yearId: nextYear }, office)).statusCode).toBe(403);
    expect(await paths(put({ enabled: true, yearId: null }))).toEqual(['yearId']);
    expect(await paths(put({ enabled: true, yearId: pastYear }))).toEqual(['yearId']);
    expect(await paths(put({ enabled: true, yearId: nextYear, consentText: 'Too short' }))).toEqual(
      ['consentText'],
    );
    const saved = await ok(
      put({
        enabled: true,
        yearId: nextYear,
        intro: 'Bring the birth certificate to the office.',
        consentText: 'I agree that {school} may keep these details to process this admission.',
      }),
    );
    expect(saved.consentShown).not.toContain('{school}');
    const form = await ok(pub('GET', '/form'));
    expect(form).toMatchObject({
      year: (await ok(api('GET', '/admissions/options', office))).years[1].label,
      intro: 'Bring the birth certificate to the office.',
      consent: saved.consentShown,
      codeLength: 6,
    });
    expect(form.classes.map((c: { label: string }) => c.label)).toEqual(['Class 1', 'Class 6']);
  });

  it('a parent applies with the mobile code and consent; the office is told', async () => {
    smsOutbox.length = 0;
    const bad = await pub('POST', '/applications', child({ code: '000000', consent: false }));
    expect(bad.statusCode).toBe(400);
    expect((await pub('POST', '/code', { phone: '9811111111' })).statusCode).toBe(200);
    expect(smsOutbox.at(-1)!.text).toMatch(/code to apply for admission at/);
    expect(await paths(pub('POST', '/applications', child({ code: '000000' })))).toEqual(['code']);
    const res = await pub('POST', '/applications', child({ code: lastCode('9811111111') }));
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ classLabel: 'Class 1' });
    const number = res.json().number as string;
    // The code works once.
    expect(
      await paths(
        pub('POST', '/applications', child({ code: lastCode('9811111111'), firstName: 'Ravi' })),
      ),
    ).toEqual(['code']);

    const [a] = (
      await ok(api('GET', `/admissions/applications?yearId=${nextYear}&q=${number}`, office))
    ).data;
    expect(a).toMatchObject({
      stage: 'applied',
      source: 'online',
      guardianPhone: '9811111111',
      dob: '2021-02-03',
    });
    expect(a.consent.text).toMatch(/may keep these details/);
    const note = await t.db.notification.findFirst({
      where: { type: 'admissions.application.online' },
      orderBy: { createdAt: 'desc' },
    });
    expect(note?.title).toBe(`Online application ${number}`);
    expect(JSON.stringify(note)).not.toMatch(/Meera|Jena/);
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'admissions.application.create', entityId: a.id },
    });
    expect(audit.actorId).toBeNull();
    expect(JSON.stringify(audit)).not.toMatch(/Meera|98111/);
  });

  it('three wrong tries spend the code', async () => {
    await ageCodes();
    expect((await pub('POST', '/code', { phone: '9822222222' })).statusCode).toBe(200);
    const right = lastCode('9822222222');
    for (let i = 0; i < 3; i++)
      await pub(
        'POST',
        '/applications',
        child({ phone: '9822222222', code: right === '111111' ? '222222' : '111111' }),
      );
    expect(
      await paths(pub('POST', '/applications', child({ phone: '9822222222', code: right }))),
    ).toEqual(['code']);
  });

  it('limits codes per mobile and per address, applications per mobile, and repeats', async () => {
    await ageCodes();
    for (let i = 0; i < 3; i++)
      expect((await pub('POST', '/code', { phone: '9833333333' })).statusCode).toBe(200);
    expect((await pub('POST', '/code', { phone: '9833333333' })).statusCode).toBe(429);
    await ageCodes();
    for (let i = 0; i < 10; i++)
      expect(
        (await pub('POST', '/code', { phone: `97000000${String(i).padStart(2, '0')}` }, '10.9.9.9'))
          .statusCode,
      ).toBe(200);
    expect((await pub('POST', '/code', { phone: '9700000099' }, '10.9.9.9')).statusCode).toBe(429);

    // The same child again from the same mobile.
    await ageCodes();
    const again = await apply();
    expect(again.statusCode).toBe(409);
    // Two more children are fine (three in all), a fourth isn't.
    expect((await apply({ firstName: 'Neel', classId: cls.next6 })).statusCode).toBe(201);
    expect((await apply({ firstName: 'Ojas' })).statusCode).toBe(201);
    await ageCodes();
    expect((await apply({ firstName: 'Pari' })).statusCode).toBe(409);
  });

  it('closing the form closes the public page', async () => {
    await ok(api('PUT', '/admissions/form', principal, { enabled: false, yearId: nextYear }));
    expect((await pub('GET', '/form')).statusCode).toBe(404);
  });
});

describe('admissions — erasure a year after the year ends (slice 5)', () => {
  let oldYear: string;
  let oldClass: string;
  const ids = {} as Record<'rejected' | 'open' | 'admitted' | 'recent', string>;
  const app = (yearId: string, classId: string, seq: number, over: object = {}) =>
    t.db.admissionApplication.create({
      data: {
        schoolId: t.schoolId,
        yearId,
        classId,
        seq,
        stage: 'applied',
        firstName: 'Kabir',
        lastName: 'Rao',
        dob: new Date('2019-01-05'),
        gender: 'male',
        previousSchool: 'Little Steps',
        guardianName: 'Lata Rao',
        guardianRelation: 'mother',
        guardianPhone: '9822222222',
        guardianEmail: 'lata@example.com',
        note: 'Wants the bus',
        stageNote: 'Called Lata',
        ...over,
      },
    });
  const run = () => tenant.run(t.schoolId, () => t.ctx.scheduler.runNow('admissions.erase'));

  beforeAll(async () => {
    // A year that ended more than a year ago (the other past year ended ~100 days ago).
    const y = Number(addDays(TODAY, -830).slice(0, 4));
    oldYear = (
      await year(
        `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
        addDays(TODAY, -830),
        addDays(TODAY, -466),
      )
    ).id;
    oldClass = (await classesOf(oldYear, ['3']))[0]!.id;
    const pastClass = (await classesOf(pastYear, ['3']))[0]!.id;
    ids.rejected = (await app(oldYear, oldClass, 1, { stage: 'rejected' })).id;
    ids.open = (await app(oldYear, oldClass, 2)).id;
    ids.admitted = (
      await app(oldYear, oldClass, 3, { stage: 'admitted', studentId: randomUUID() })
    ).id;
    ids.recent = (await app(pastYear, pastClass, 1, { stage: 'withdrawn' })).id;
  });

  it('a year back from a date, 29 February included', () => {
    expect(yearBefore('2028-04-01').toISOString().slice(0, 10)).toBe('2027-04-01');
    expect(yearBefore('2028-02-29').toISOString().slice(0, 10)).toBe('2027-02-28');
  });

  it('erases child and parent details of the old year’s applications that were never admitted', async () => {
    await run();
    const rows = await t.db.admissionApplication.findMany({
      where: { id: { in: Object.values(ids) } },
    });
    const by = new Map(rows.map((r) => [r.id, r]));
    for (const id of [ids.rejected, ids.open]) {
      const r = by.get(id)!;
      expect(r.erasedAt).not.toBeNull();
      expect(r).toMatchObject({
        firstName: null,
        lastName: null,
        dob: null,
        gender: null,
        previousSchool: null,
        guardianName: null,
        guardianRelation: null,
        guardianPhone: null,
        guardianEmail: null,
        note: null,
        stageNote: null,
        yearId: oldYear,
        classId: oldClass,
      });
    }
    expect(by.get(ids.rejected)!.stage).toBe('rejected');
    // Admitted children and a year that ended less than a year ago keep everything.
    expect(by.get(ids.admitted)).toMatchObject({ erasedAt: null, firstName: 'Kabir' });
    expect(by.get(ids.recent)).toMatchObject({ erasedAt: null, guardianPhone: '9822222222' });

    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'admissions.application.erase' },
    });
    expect(audit.actorId).toBeNull();
    expect(JSON.stringify(audit.after)).not.toMatch(/Kabir|Lata|98222/);
    expect(audit.after).toEqual({ years: [{ yearId: oldYear, count: 2 }] });

    // Running again changes nothing and logs nothing.
    await run();
    expect(await t.db.auditLog.count({ where: { action: 'admissions.application.erase' } })).toBe(
      1,
    );
  });

  it('the register shows it as erased, with no moves; it can’t be changed or moved', async () => {
    const list = await ok(api('GET', `/admissions/applications?yearId=${oldYear}`, office));
    const a = list.data.find((x: { id: string }) => x.id === ids.open);
    expect(a).toMatchObject({ number: 'A-0002', firstName: null, guardianPhone: null, moves: [] });
    expect(a.erasedAt).toEqual(expect.any(String));
    expect(list.counts).toMatchObject({ all: 3, applied: 1, rejected: 1, admitted: 1 });
    // Searching by the old mobile finds only the admitted one.
    expect(
      (await ok(api('GET', `/admissions/applications?yearId=${oldYear}&q=9822222222`, office)))
        .data,
    ).toHaveLength(1);
    expect(
      (await api('PATCH', `/admissions/applications/${ids.open}`, office, { note: 'x' }))
        .statusCode,
    ).toBe(409);
    expect(
      (
        await api('POST', `/admissions/applications/${ids.rejected}/stage`, office, {
          stage: 'applied',
          note: 'Reopen',
        })
      ).statusCode,
    ).toBe(409);
  });

  it('deletes public form codes older than 30 days', async () => {
    await t.db.admissionFormCode.deleteMany();
    const code = (days: number) =>
      t.db.admissionFormCode.create({
        data: {
          schoolId: t.schoolId,
          phone: '9844444444',
          codeHash: 'x',
          expiresAt: new Date(),
          createdAt: new Date(Date.now() - days * 86_400_000),
        },
      });
    await code(31);
    const kept = await code(29);
    await run();
    expect((await t.db.admissionFormCode.findMany()).map((c) => c.id)).toEqual([kept.id]);
  });
});

describe('admissions — form fee at the counter (slice 6)', () => {
  let id: string;
  let number: string;
  let key = randomUUID();
  const take = (token: string, body: object = {}, appId = id) =>
    api('POST', `/admissions/applications/${appId}/form-fee`, token, {
      mode: 'cash',
      idempotencyKey: key,
      ...body,
    });

  beforeAll(async () => {
    await setModule(t, 'fees', true);
    const a = await ok(
      api(
        'POST',
        '/admissions/applications',
        office,
        enquiry({ firstName: 'Form', lastName: 'Fee' }),
      ),
      201,
    );
    id = a.id;
    number = a.number;
  });
  afterAll(() => setModule(t, 'fees', false));

  it('the principal sets a form fee per class beside the seats; left out it stays', async () => {
    expect((await take(office)).statusCode).toBe(409); // no form fee set yet
    const put = (classes: object[]) =>
      api('PUT', '/admissions/seats', principal, { yearId: nextYear, classes });
    expect(
      await paths(put([{ classId: cls.next1, seats: null, test: true, formFeePaise: 50 }])),
    ).toEqual(['classes.0.formFeePaise']);
    await ok(put([{ classId: cls.next1, seats: null, test: true, formFeePaise: 50_000 }]));
    const s = await ok(put([{ classId: cls.next1, seats: null, test: true }]));
    expect(s.classes.find((c: { classId: string }) => c.classId === cls.next1)).toMatchObject({
      formFeePaise: 50_000,
      test: true,
    });
    const a = await ok(api('GET', `/admissions/applications/${id}`, office));
    expect(a.formFee).toEqual({ amountPaise: 50_000, receipt: null });
  });

  it('the office takes it: a receipt from the year’s series, in their day book', async () => {
    // Needs fees:payment:collect too: the principal and teachers can't.
    expect((await take(principal)).statusCode).toBe(403);
    expect((await take(teacher)).statusCode).toBe(403);
    const a = await ok(take(office));
    const r = a.formFee.receipt;
    expect(r).toMatchObject({ amountPaise: 50_000, mode: 'cash' });
    const nextLabel = (await ok(api('GET', '/admissions/options', office))).years[1].label;
    expect(r.receiptNo.startsWith(`${nextLabel}/`)).toBe(true);
    // A retry with the same key gives the same receipt; a new attempt is refused.
    expect((await ok(take(office))).formFee.receipt.receiptNo).toBe(r.receiptNo);
    key = randomUUID();
    expect((await take(office)).statusCode).toBe(409);

    const receipt = await ok(api('GET', `/fees/payments/${r.paymentId}/receipt`, office));
    expect(receipt).toMatchObject({
      student: null,
      allocations: [],
      creditPaise: 0,
      balancePaise: 0,
      form: { applicationId: id, receivedFrom: 'Sunita Mishra' },
    });
    expect(receipt.form.forText).toBe(`Admission form fee · ${number} · Class 1, ${nextLabel}`);
    expect(receipt.form.forText).not.toContain('Form'); // no child's name

    const book = await ok(api('GET', `/fees/cashbook?day=${TODAY}`, office));
    expect(book.mine).toMatchObject({ cashInPaise: 50_000 });
    const rep = await ok(
      api('GET', `/fees/reports/collection?from=${TODAY}&to=${TODAY}`, accountant),
    );
    expect(rep.byClass).toContainEqual(
      expect.objectContaining({ key: 'admission_form', label: 'Admission forms', paise: 50_000 }),
    );
    expect(rep.byHead).toContainEqual(
      expect.objectContaining({ key: 'admission_form', paise: 50_000 }),
    );
    // No ledger for an applicant.
    expect(await t.db.feeLedgerEntry.count({ where: { refId: r.paymentId } })).toBe(0);
  });

  it('the principal can cancel a wrong receipt; then it can be taken again', async () => {
    const a = await ok(api('GET', `/admissions/applications/${id}`, office));
    await ok(
      api('POST', `/fees/payments/${a.formFee.receipt.paymentId}/cancel`, principal, {
        reason: 'Wrong application',
      }),
    );
    expect((await ok(api('GET', `/admissions/applications/${id}`, office))).formFee.receipt).toBe(
      null,
    );
    key = randomUUID();
    const again = await ok(take(office, { mode: 'upi', reference: 'UPI123456' }));
    expect(again.formFee.receipt).toMatchObject({ mode: 'upi' });
    const book = await ok(api('GET', `/fees/cashbook?day=${TODAY}`, office));
    expect(book.mine).toMatchObject({ cashInPaise: 50_000, cashCancelledPaise: 50_000 });
  });

  it('not for closed applications, nor while fees is off', async () => {
    const b = await ok(
      api('POST', '/admissions/applications', office, enquiry({ firstName: 'Closed' })),
      201,
    );
    await ok(api('POST', `/admissions/applications/${b.id}/stage`, office, { stage: 'withdrawn' }));
    key = randomUUID();
    expect((await take(office, {}, b.id)).statusCode).toBe(409);
    await setModule(t, 'fees', false);
    key = randomUUID();
    const c = await ok(
      api('POST', '/admissions/applications', office, enquiry({ firstName: 'Nofees' })),
      201,
    );
    // With fees off nobody holds fees:payment:collect.
    expect((await take(office, {}, c.id)).statusCode).toBe(403);
    expect((await ok(api('GET', `/admissions/applications/${id}`, office))).formFee.receipt).toBe(
      null,
    );
  });
});

describe('admissions — form fee paid on the online form (slice 7)', () => {
  const KEYS = {
    keyId: 'rzp_test_Admission123',
    keySecret: 'adm-key-secret-0123456789',
    webhookSecret: 'adm-webhook-secret-abcdef',
  };
  const rzp = fakeRazorpay(KEYS);
  let ip = 20;
  const pub = (method: 'GET' | 'POST', url: string, payload?: object) =>
    t.app.inject({
      method,
      url: `/api/v1/admissions/public${url}`,
      payload,
      remoteAddress: `10.7.0.${ip}`,
    });
  const setFlag = async (key: string, enabled: boolean) => {
    await t.db.featureFlag.update({
      where: { schoolId_key: { schoolId: t.schoolId, key } },
      data: { enabled },
    });
    await t.ctx.registry.reload();
  };
  /** Ask for a code and apply with it (a new address each time, for the limits). */
  const apply = async (phone: string, over: object = {}) => {
    ip++;
    smsOutbox.length = 0;
    expect((await pub('POST', '/code', { phone })).statusCode).toBe(200);
    const code = smsOutbox.at(-1)!.text.slice(0, 6);
    return pub('POST', '/applications', {
      phone,
      code,
      classId: cls.next1,
      firstName: 'Tara',
      lastName: 'Sen',
      dob: '2021-03-04',
      gender: 'female',
      guardianName: 'Ritu Sen',
      guardianRelation: 'mother',
      consent: true,
      ...over,
    });
  };
  const hook = (w: { body: string; headers: Record<string, string> }) =>
    t.app.inject({
      method: 'POST',
      url: `/api/v1/fees/online/webhooks/razorpay/${TEST_SCHOOL}`,
      headers: w.headers,
      payload: w.body,
    });

  beforeAll(async () => {
    vi.stubGlobal('fetch', rzp.fetch);
    await setModule(t, 'fees', true);
    await ok(api('PUT', '/admissions/form', principal, { enabled: true, yearId: nextYear }));
    // Class 1 keeps its ₹500 form fee from slice 6.
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await setFlag('fees.online_payments', false);
    await setModule(t, 'fees', false);
  });

  it('without online payments the form is sent and the fee is paid at the office', async () => {
    const form = await ok(pub('GET', '/form'));
    expect(form.classes.find((c: { id: string }) => c.id === cls.next1)).toMatchObject({
      formFeePaise: 50_000,
      payOnline: false,
      onlineFeePaise: 0,
    });
    const res = await apply('9855500001');
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ status: 'sent', formFeeDuePaise: 50_000 });
  });

  it('with the gateway on, the form waits for the fee (convenience fee on top)', async () => {
    await ok(
      api('PUT', '/fees/online/settings', principal, {
        provider: 'razorpay',
        ...KEYS,
        onlineFee: { kind: 'percent', basisPoints: 150 },
      }),
    );
    await setFlag('fees.online_payments', true);
    const form = await ok(pub('GET', '/form'));
    expect(form.classes.find((c: { id: string }) => c.id === cls.next1)).toMatchObject({
      payOnline: true,
      onlineFeePaise: 750,
    });
    const res = await apply('9855500002');
    expect(res.statusCode, res.body).toBe(201);
    const done = res.json();
    expect(done).toMatchObject({
      status: 'pay',
      classLabel: 'Class 1',
      checkout: { provider: 'razorpay', duesPaise: 50_000, feePaise: 750, totalPaise: 50_750 },
    });
    const id = done.submissionId as string;
    // Nothing in the register yet.
    expect(await t.db.admissionApplication.count({ where: { guardianPhone: '9855500002' } })).toBe(
      0,
    );
    expect((await ok(pub('GET', `/payments/${id}`))).status).toBe('pending');
    // Opening the checkout again gives the same order.
    const again = await ok(pub('POST', `/payments/${id}`));
    expect(again.checkout.orderId).toBe(done.checkout.orderId);

    const paid = rzp.pay(done.checkout.checkout.providerOrderId);
    expect(
      (
        await pub('POST', `/payments/${id}/confirm`, {
          providerPaymentId: paid.paymentId,
          signature: 'f'.repeat(64),
        })
      ).statusCode,
    ).toBe(400);
    const st = await ok(
      pub('POST', `/payments/${id}/confirm`, {
        providerPaymentId: paid.paymentId,
        signature: paid.signature,
      }),
    );
    expect(st).toMatchObject({ status: 'sent', classLabel: 'Class 1' });
    expect(st.number).toMatch(/^A-\d{4}$/);
    expect(st.receiptNo).toEqual(expect.any(String));

    // The application has the form's id, the details and the online receipt.
    const a = await ok(api('GET', `/admissions/applications/${id}`, office));
    expect(a).toMatchObject({
      stage: 'applied',
      source: 'online',
      firstName: 'Tara',
      guardianPhone: '9855500002',
      formFee: { amountPaise: 50_000, receipt: { mode: 'online', receiptNo: st.receiptNo } },
    });
    const sub = await t.db.admissionOnlineSubmission.findUniqueOrThrow({ where: { id } });
    expect(sub).toMatchObject({ status: 'sent', details: null, phone: null });
    // The event that follows changes nothing.
    await t.ctx.events.dispatchOnce();
    expect(await t.db.admissionApplication.count({ where: { guardianPhone: '9855500002' } })).toBe(
      1,
    );
    const receipt = await ok(
      api('GET', `/fees/payments/${a.formFee.receipt.paymentId}/receipt`, office),
    );
    expect(receipt).toMatchObject({ student: null, amountPaise: 50_000, feePaise: 750 });
    expect(receipt.form.forText).toMatch(/^Admission form fee \(online\) · Class 1, /);
  });

  it('paid by webhook: the application arrives through the fees event', async () => {
    const done = (await apply('9855500003')).json();
    const id = done.submissionId as string;
    const paid = rzp.pay(done.checkout.checkout.providerOrderId);
    const w = rzp.webhook('payment.captured', { payment: rzp.payments.get(paid.paymentId)! });
    expect((await hook(w)).statusCode).toBe(200);
    expect(await t.db.admissionApplication.findUnique({ where: { id } })).toBeNull();
    await t.ctx.events.dispatchOnce();
    const a = await t.db.admissionApplication.findUniqueOrThrow({ where: { id } });
    expect(a).toMatchObject({ source: 'online', guardianPhone: '9855500003' });
    expect((await ok(pub('GET', `/payments/${id}`))).status).toBe('sent');
    const told = await t.db.notification.findFirst({
      where: {
        type: 'admissions.application.online',
        data: { path: ['applicationId'], equals: id },
      },
    });
    expect(told?.body).not.toContain('Tara');
  });

  it('a failed payment sends nothing; forms never paid go after 30 days', async () => {
    const done = (await apply('9855500004')).json();
    const id = done.submissionId as string;
    const failed = rzp.webhook('payment.failed', {
      payment: {
        id: 'pay_failed1',
        order_id: done.checkout.checkout.providerOrderId,
        amount: 50_750,
        status: 'failed',
        error_description: 'Bank declined',
      },
    });
    expect((await hook(failed)).statusCode).toBe(200);
    const st = await ok(pub('GET', `/payments/${id}`));
    expect(st).toMatchObject({ status: 'failed', number: null });
    expect(await t.db.admissionApplication.findUnique({ where: { id } })).toBeNull();

    await t.db
      .$executeRaw`UPDATE adm_online_submissions SET created_at = created_at - interval '31 days' WHERE id = ${id}::uuid`;
    await tenant.run(t.schoolId, () => t.ctx.scheduler.runNow('admissions.erase'));
    expect(await t.db.admissionOnlineSubmission.findUnique({ where: { id } })).toBeNull();
  });
});
