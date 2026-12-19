import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import {
  allowParentPasswords,
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Privacy (privacy.md): notice, consents, copies and erasure. */
let t: TestApp;
let admin: string;
let principal: string;
let office: string;
let teacher: string;
let motherToken: string;
let motherUserId: string;
let yearId: string;
let sectionId: string;
let asha: string;
let ravi: string;
let bilal: string;

const TODAY = todayIst();
const addDays = (s: string, n: number) =>
  new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PHOTOS = randomUUID();
const PRINT = randomUUID();
const BODY =
  'We keep your child’s details to teach them, keep them safe and reach you about school.';

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: token ? bearer(token) : {},
    ...(payload ? { payload } : {}),
  });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.body ? res.json() : null;
};
const admit = async (firstName: string, rollNo: number, guardians: object[]) =>
  (
    await ok(
      api('POST', '/students', admin, {
        admittedOn: addDays(TODAY, -60),
        student: {
          firstName,
          lastName: 'Test',
          gender: 'female',
          dob: '2014-05-02',
          address: '12 Lake Road, Bhubaneswar',
        },
        guardians,
        enrollment: { sectionId, rollNo },
      }),
      201,
    )
  ).id as string;
const guardiansOf = (studentId: string) =>
  t.db.studentGuardian.findMany({ where: { studentId }, include: { guardian: true } });
const leave = (id: string) =>
  t.db.student.update({
    where: { id },
    data: { status: 'left', leftOn: new Date(`${TODAY}T00:00:00Z`) },
  });

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const m of ['academics', 'students', 'fees', 'health', 'privacy'])
    await setModule(t, m, true);
  await allowParentPasswords(t);
  const as = async (role: string) =>
    (await login(t.app, (await createUser(t.db, role)).email)).token;
  admin = await as('super_admin');
  principal = await as('principal');
  office = await as('admin_staff');
  teacher = await as('teacher');
  const mother = await createUser(t.db, 'parent');
  motherUserId = mother.id;
  motherToken = (await login(t.app, mother.email)).token;

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  yearId = (
    await ok(
      api('POST', '/academic-years', admin, {
        label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
        startDate: start,
        endDate: addDays(start, 364),
        makeCurrent: true,
      }),
      201,
    )
  ).id;
  await ok(
    api('POST', '/academics/classes/quick-setup', admin, {
      yearId,
      classes: [{ name: '4', sections: ['A'] }],
    }),
  );
  sectionId = (await ok(api('GET', `/academics/classes?yearId=${yearId}`, admin))).data[0]
    .sections[0].id;
  asha = await admit('Asha', 1, [
    { name: 'Meena Test', relation: 'mother', phone: '9811100001', isPrimary: true },
  ]);
  const meena = (await guardiansOf(asha))[0]!.guardian;
  await t.db.guardian.update({ where: { id: meena.id }, data: { userId: motherUserId } });
  // Ravi is Asha's brother: the same mother.
  ravi = await admit('Ravi', 2, [
    { name: 'Other Person', relation: 'father', phone: '9811100009', isPrimary: true },
  ]);
  await t.db.studentGuardian.create({
    data: { schoolId: t.schoolId, studentId: ravi, guardianId: meena.id, relation: 'mother' },
  });
  bilal = await admit('Bilal', 3, [
    { name: 'Salma Test', relation: 'mother', phone: '9811100003', isPrimary: true },
  ]);
});
afterAll(() => t.close());

describe('privacy notice and consents', () => {
  it('asks nobody before the principal publishes a notice', async () => {
    expect((await ok(api('GET', `/privacy/children/${asha}`, motherToken))).notice).toBeNull();
    const notice = {
      body: BODY,
      purposes: [
        { key: PHOTOS, title: 'Photos online', detail: 'Event photos on the school website.' },
        { key: PRINT, title: 'Photos in print', detail: 'Photos in the school magazine.' },
      ],
    };
    expect((await api('POST', '/privacy/notice', office, notice)).statusCode).toBe(403);
    const out = await ok(api('POST', '/privacy/notice', principal, notice));
    expect(out.current).toMatchObject({ version: 1, body: BODY });
    expect((await api('POST', '/privacy/notice', principal, notice)).statusCode).toBe(409);
  });

  it('lets a parent answer each purpose for their own child, and change it later', async () => {
    const seen = await ok(api('GET', `/privacy/children/${asha}`, motherToken));
    expect(seen.needsAnswer).toBe(true);
    expect(seen.lines.map((l: { state: string }) => l.state)).toEqual(['none', 'none']);
    const noticeId = seen.notice.id;
    const answer = (given: boolean) =>
      api('POST', `/privacy/children/${asha}`, motherToken, {
        noticeId,
        answers: [
          { key: PHOTOS, given },
          { key: PRINT, given: false },
        ],
      });
    const first = await ok(answer(true));
    expect(first.needsAnswer).toBe(false);
    expect(first.lines.map((l: { state: string }) => l.state)).toEqual(['given', 'refused']);
    const second = await ok(answer(false));
    expect(second.lines.map((l: { state: string }) => l.state)).toEqual(['withdrawn', 'refused']);
    // Only what changed is added; the yes stays in the history.
    const kept = await ok(api('GET', `/privacy/students/${asha}`, office));
    expect(kept.history.map((h: { given: boolean }) => h.given)).toEqual([false, false, true]);
    expect(kept.history[0]).toMatchObject({ channel: 'app', guardianName: 'Meena Test' });

    expect((await api('GET', `/privacy/children/${bilal}`, motherToken)).statusCode).toBe(404);
    expect(
      (
        await api('POST', `/privacy/children/${bilal}`, motherToken, {
          noticeId,
          answers: [{ key: PHOTOS, given: true }],
        })
      ).statusCode,
    ).toBe(404);
    expect((await api('GET', `/privacy/students/${asha}`, teacher)).statusCode).toBe(403);
  });

  it('records a signed paper form, and asks everyone again after a new version', async () => {
    const before = await ok(api('GET', `/privacy/students/${bilal}`, office));
    const form = {
      noticeId: before.notice.id,
      guardianId: before.guardians[0].id,
      signedOn: addDays(TODAY, -1),
      answers: [{ key: PHOTOS, given: true }],
    };
    const url = `/privacy/students/${bilal}/paper`;
    expect(
      (await api('POST', url, office, { ...form, signedOn: addDays(TODAY, 1) })).statusCode,
    ).toBe(400);
    expect(
      (
        await api('POST', url, office, {
          ...form,
          guardianId: (await guardiansOf(asha))[0]!.guardianId,
        })
      ).statusCode,
    ).toBe(404);
    const after = await ok(api('POST', url, office, form));
    expect(after.history[0]).toMatchObject({ channel: 'paper', signedOn: form.signedOn });

    await ok(
      api('POST', '/privacy/notice', principal, {
        body: `${BODY} We changed one line.`,
        purposes: [{ key: PHOTOS, title: 'Photos online', detail: 'Event photos, website only.' }],
      }),
    );
    expect((await api('POST', url, office, form)).statusCode).toBe(409);
    const reg = await ok(api('GET', '/privacy/consents', office));
    const row = (id: string) => reg.students.find((s: { studentId: string }) => s.studentId === id);
    expect(reg.notice.version).toBe(2);
    // The earlier yes stands until they answer the new notice.
    expect(row(bilal)).toMatchObject({ states: ['given'], needsAnswer: true });
    expect(row(asha)).toMatchObject({ states: ['withdrawn'], needsAnswer: true });
    expect(row(ravi)).toMatchObject({ states: ['none'], needsAnswer: true });
  });
});

describe('privacy requests', () => {
  const ask = (studentId: string, kind: string) =>
    api('POST', '/privacy/requests', office, {
      studentId,
      kind,
      askedBy: 'Meena Test, mother',
      identityCheck: 'Came to the office, known to us',
    });

  it('opens a copy only for the principal, only while the request is open, and logs it', async () => {
    const r = await ok(ask(asha, 'access'), 201);
    expect((await ask(asha, 'access')).statusCode).toBe(409);
    const copy = () => api('GET', `/privacy/requests/${r.id}/copy`, principal);
    expect((await copy()).statusCode).toBe(409);
    expect((await api('POST', `/privacy/requests/${r.id}/approve`, office, {})).statusCode).toBe(
      403,
    );
    await ok(api('POST', `/privacy/requests/${r.id}/approve`, principal, {}));
    expect((await api('GET', `/privacy/requests/${r.id}/copy`, office)).statusCode).toBe(403);
    const data = await ok(copy());
    const text = JSON.stringify(data.sections);
    expect(text).toContain('9811100001');
    expect(text).toContain('12 Lake Road');
    expect(text).toContain('Photos online');
    expect(
      await t.db.auditLog.count({ where: { action: 'privacy.copy.view', entityId: r.id } }),
    ).toBe(1);
    await ok(api('POST', `/privacy/requests/${r.id}/done`, principal));
    expect((await copy()).statusCode).toBe(409);
  });

  it('puts homework, books, bus, hostel and gate records in the copy, and nobody else’s', async () => {
    const schoolId = t.schoolId;
    const on = (d: string) => new Date(`${d}T00:00:00Z`);
    const subject = await t.db.subject.create({ data: { schoolId, name: 'Science', code: 'SCP' } });
    const homework = await t.db.homework.create({
      data: {
        schoolId,
        academicYearId: yearId,
        sectionId,
        subjectId: subject.id,
        title: 'Leaf drawing',
        setOn: on(TODAY),
        dueOn: on(TODAY),
      },
    });
    const title = await t.db.libraryBookTitle.create({ data: { schoolId, title: 'Panchatantra' } });
    const book = await t.db.libraryBookCopy.create({
      data: { schoolId, titleId: title.id, accessionNo: 9001 },
    });
    const route = await t.db.transportRoute.create({ data: { schoolId, name: 'North route' } });
    const stop = await t.db.transportStop.create({
      data: {
        schoolId,
        routeId: route.id,
        name: 'Lake gate',
        position: 1,
        pickupTime: '07:10',
        dropTime: '14:20',
      },
    });
    for (const [studentId, who] of [
      [ravi, 'Ravi'],
      [bilal, 'Bilal'],
    ] as const) {
      await t.db.homeworkHandIn.create({
        data: { schoolId, homeworkId: homework.id, studentId, text: `${who} drew a neem leaf` },
      });
      await t.db.transportRider.create({
        data: {
          schoolId,
          yearId,
          studentId,
          routeId: route.id,
          stopId: stop.id,
          startsOn: on(TODAY),
        },
      });
      await t.db.hostelOuting.create({
        data: {
          schoolId,
          studentId,
          kind: 'home',
          leavesAt: new Date(`${TODAY}T10:00:00Z`),
          returnsBy: new Date(`${TODAY}T16:00:00Z`),
          reason: `${who} family wedding`,
          askedVia: 'warden',
        },
      });
      await t.db.visitorPickupPerson.create({
        data: { schoolId, studentId, name: `${who} Uncle`, relation: 'Uncle', phone: '9800012345' },
      });
    }
    const scheme = await t.db.rteScheme.create({
      data: { schoolId, name: 'Pre-matric scholarship', giver: 'state' },
    });
    for (const [studentId, who] of [
      [ravi, 'Ravi'],
      [bilal, 'Bilal'],
    ] as const) {
      await t.db.certificate.create({
        data: {
          schoolId,
          academicYearId: yearId,
          studentId,
          type: 'bonafide',
          purpose: `${who} passport`,
        },
      });
      await t.db.rteStudent.create({
        data: { schoolId, studentId, allottedOn: on(TODAY), allotmentRef: `RTE-${who}` },
      });
      await t.db.rteScholarship.create({
        data: { schoolId, schemeId: scheme.id, studentId, yearId, appliedOn: on(TODAY) },
      });
      await t.db.admissionApplication.create({
        data: {
          schoolId,
          yearId,
          classId: (await t.db.section.findUniqueOrThrow({ where: { id: sectionId } })).classId,
          seq: who === 'Ravi' ? 901 : 902,
          stage: 'admitted',
          studentId,
          firstName: who,
          gender: 'male',
          dob: on('2014-01-01'),
          guardianName: `${who} Parent`,
          guardianRelation: 'father',
          guardianPhone: '9800011111',
          previousSchool: `${who} Playschool`,
        },
      });
    }
    await t.db.libraryLoan.create({
      data: {
        schoolId,
        copyId: book.id,
        borrowerKind: 'student',
        studentId: ravi,
        issuedOn: on(TODAY),
        dueOn: on(addDays(TODAY, 14)),
      },
    });

    const r = await ok(ask(ravi, 'access'), 201);
    await ok(api('POST', `/privacy/requests/${r.id}/approve`, principal, {}));
    const data = await ok(api('GET', `/privacy/requests/${r.id}/copy`, principal));
    const text = JSON.stringify(data.sections);
    for (const held of [
      'Science: Leaf drawing',
      'Ravi drew a neem leaf',
      'Panchatantra (no. 9001)',
      'North route',
      'Lake gate',
      'Ravi family wedding',
      'Ravi Uncle',
      'Ravi passport',
      'RTE-Ravi',
      'Pre-matric scholarship',
      'Ravi Playschool',
    ])
      expect(text).toContain(held);
    expect(text).not.toContain('Bilal');
    // The collector's own phone number is theirs, not the child's.
    expect(text).not.toContain('9800012345');
    await ok(api('POST', `/privacy/requests/${r.id}/done`, principal));
  });

  it('refuses to erase a child who is still here, or who owes fees', async () => {
    expect((await ask(asha, 'erasure')).json().detail).toContain('still at the school');
    await leave(asha);
    const due = await t.db.feeDue.create({
      data: {
        schoolId: t.schoolId,
        studentId: asha,
        kind: 'charge',
        academicYearId: yearId,
        name: 'Lost ID card',
        dueOn: new Date(`${addDays(TODAY, -5)}T00:00:00Z`),
        classLabel: 'Class 4 A',
        totalPaise: 10_000,
      },
    });
    expect((await ask(asha, 'erasure')).json().detail).toContain('₹100');
    await t.db.feeDue.update({ where: { id: due.id }, data: { reducedPaise: 10_000 } });
  });

  it('erases what was decided, keeps the legal records, and spares a brother’s contacts', async () => {
    // Health, a photo and a document to erase.
    const nurse = (await login(t.app, (await createUser(t.db, 'school_nurse')).email)).token;
    await t.db.student.updateMany({
      where: { id: asha },
      data: { status: 'active', leftOn: null },
    });
    await ok(api('PUT', `/health/students/${asha}`, nurse, { allergies: 'Peanuts' }));
    await ok(api('PUT', `/students/${asha}/photo`, admin, { fileName: 'a.png', file: PNG }));
    await ok(
      api('POST', `/students/${asha}/documents`, admin, {
        type: 'birth_certificate',
        fileName: 'b.png',
        file: PNG,
      }),
    );
    const files = await t.db.storedFile.findMany({ where: { ownerId: asha } });
    expect(files.length).toBeGreaterThanOrEqual(2);
    await leave(asha);

    const r = await ok(ask(asha, 'erasure'), 201);
    const go = (confirm: string) =>
      api('POST', `/privacy/requests/${r.id}/approve`, principal, { confirm });
    expect((await go('wrong')).statusCode).toBe(400);
    const s = await t.db.student.findUniqueOrThrow({ where: { id: asha } });
    expect(s.erasedAt).toBeNull();
    expect((await ok(go(s.admissionNo))).status).toBe('done');

    const after = await t.db.student.findUniqueOrThrow({ where: { id: asha } });
    expect(after).toMatchObject({
      firstName: 'Asha',
      admissionNo: s.admissionNo,
      address: null,
      photoFileId: null,
    });
    expect(after.erasedAt).not.toBeNull();
    expect(await guardiansOf(asha)).toHaveLength(0);
    expect(await t.db.studentDocument.count({ where: { studentId: asha } })).toBe(0);
    expect(
      (await t.db.storedFile.findMany({ where: { ownerId: asha } })).every((f) => f.deletedAt),
    ).toBe(true);
    const health = await t.db.healthProfile.findFirstOrThrow({ where: { studentId: asha } });
    expect(health.sealed).toBeNull();
    // Kept: fees and the consent evidence.
    expect(await t.db.feeDue.count({ where: { studentId: asha } })).toBe(1);
    expect(await t.db.privacyConsent.count({ where: { studentId: asha } })).toBeGreaterThan(0);
    // Ravi is still here, so his mother's contacts and login stay.
    const mother = (await guardiansOf(ravi)).find((g) => g.relation === 'mother')!;
    expect(mother.guardian).toMatchObject({ phone: '9811100001', userId: motherUserId });
    expect((await api('GET', '/me', motherToken)).statusCode).toBe(200);
    expect((await ask(asha, 'erasure')).json().detail).toContain('already been erased');
  });

  it('erases the parent’s contacts and login once no other child has them', async () => {
    await leave(ravi);
    const guardians = await guardiansOf(ravi);
    const r = await ok(ask(ravi, 'erasure'), 201);
    const { admissionNo } = await t.db.student.findUniqueOrThrow({ where: { id: ravi } });
    await ok(api('POST', `/privacy/requests/${r.id}/approve`, principal, { confirm: admissionNo }));
    for (const g of guardians)
      expect(await t.db.guardian.findUniqueOrThrow({ where: { id: g.guardianId } })).toMatchObject({
        name: 'Erased',
        phone: '',
        email: null,
        userId: null,
      });
    expect(await t.db.user.findUniqueOrThrow({ where: { id: motherUserId } })).toMatchObject({
      email: null,
      phone: null,
      status: 'disabled',
    });
    expect((await api('GET', '/me', motherToken)).statusCode).toBe(401);
  });

  it('declines with a reason', async () => {
    const r = await ok(ask(bilal, 'access'), 201);
    const url = `/privacy/requests/${r.id}/decline`;
    expect((await api('POST', url, principal, { reason: '' })).statusCode).toBe(400);
    expect(
      await ok(api('POST', url, principal, { reason: 'Not the child’s guardian' })),
    ).toMatchObject({ status: 'declined', decisionNote: 'Not the child’s guardian' });
  });
});
