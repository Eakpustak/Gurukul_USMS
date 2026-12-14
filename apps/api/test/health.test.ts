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

/** Health slice 1 (health.md): sealed profiles, full view audited, alerts for teachers. */
let t: TestApp;
let admin: string;
let nurse: string;
let principal: string;
let office: string;
let teacher: string;
let otherTeacher: string;
let parent: string;
let secA: string;
let secB: string;
let asha: string;
let bilal: string;
let farah: string;

const TODAY = todayIst();
const addDays = (s: string, n: number) =>
  new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: token ? bearer(token) : {},
    payload,
  });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.body ? res.json() : null;
};
const since = new Date();
const audits = (action: string) =>
  t.db.auditLog.findMany({ where: { action, at: { gte: since } }, orderBy: { at: 'asc' } });

const admit = async (firstName: string, sectionId: string, rollNo: number, phone: string) =>
  (
    await ok(
      api('POST', '/students', admin, {
        admittedOn: addDays(TODAY, -60),
        student: { firstName, lastName: 'Test', gender: 'female', dob: '2014-05-02' },
        guardians: [{ name: `${firstName} Mother`, relation: 'mother', phone, isPrimary: true }],
        enrollment: { sectionId, rollNo },
      }),
      201,
    )
  ).id as string;

const PROFILE = {
  alert: '  Severe   peanut allergy — EpiPen in school bag ',
  emergency: 'Give the EpiPen in the outer thigh.\n\n\n\nCall 108, then the parents.',
  allergies: 'Peanuts, tree nuts',
  conditions: 'Mild asthma',
  medicines: 'Inhaler before games',
  diet: 'No nuts',
  doctorName: 'Dr. Meera Rao',
  doctorPhone: '0674 255 1234',
  notes: 'Mother says reactions were worse in 2023.',
};

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const m of ['academics', 'students', 'staff', 'health']) await setModule(t, m, true);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  nurse = (await login(t.app, (await createUser(t.db, 'school_nurse')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const tUser = await createUser(t.db, 'class_teacher');
  teacher = (await login(t.app, tUser.email)).token;
  otherTeacher = (await login(t.app, (await createUser(t.db, 'class_teacher')).email)).token;
  await allowParentPasswords(t);
  parent = (await login(t.app, (await createUser(t.db, 'parent')).email)).token;

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  const year = (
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
      yearId: year,
      classes: [{ name: '4', sections: ['A', 'B'] }],
    }),
  );
  const sections = (await ok(api('GET', `/academics/classes?yearId=${year}`, admin))).data[0]
    .sections as Array<{ id: string; name: string }>;
  secA = sections.find((s) => s.name === 'A')!.id;
  secB = sections.find((s) => s.name === 'B')!.id;
  asha = await admit('Asha', secA, 2, '9811100001');
  bilal = await admit('Bilal', secA, 1, '9811100002');
  farah = await admit('Farah', secB, 1, '9811100003');

  const staff = await ok(
    api('POST', '/staff', admin, { firstName: 'Ravi', gender: 'male', designation: 'TGT' }),
    201,
  );
  await t.db.staff.update({ where: { id: staff.id }, data: { userId: tUser.id } });
  await ok(api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [secA] }));
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('health — profiles (slice 1)', () => {
  it('the nurse saves a profile; the database holds it only sealed', async () => {
    const r = await ok(api('PUT', `/health/students/${asha}`, nurse, PROFILE));
    expect(r).toMatchObject({
      level: 'full',
      student: { id: asha, name: 'Asha Test', classLabel: 'Class 4 A' },
      alert: 'Severe peanut allergy — EpiPen in school bag',
      emergency: 'Give the EpiPen in the outer thigh.\n\nCall 108, then the parents.',
      profile: {
        doctorPhone: '0674 255 1234',
        notes: PROFILE.notes,
        allergies: 'Peanuts, tree nuts',
      },
      canEdit: true,
    });
    expect(r.updatedBy).toBeTruthy();

    const row = await t.db.healthProfile.findFirst({ where: { studentId: asha } });
    expect(row?.hasAlert).toBe(true);
    expect(row?.sealed).toMatch(/^v1\./);
    for (const plain of ['Peanut', 'asthma', 'Meera', 'Inhaler', '2023'])
      expect(row?.sealed).not.toContain(plain);

    // The change log names the fields, never what they say.
    const [save] = await audits('health.profile.save');
    expect(save?.after).toMatchObject({ studentId: asha });
    expect((save?.after as { changed: string[] }).changed).toHaveLength(9);
    expect(JSON.stringify(save)).not.toContain('Peanut');
  });

  it('saving the same profile again changes and logs nothing; blank fields are cleared', async () => {
    await ok(api('PUT', `/health/students/${asha}`, nurse, PROFILE));
    expect(await audits('health.profile.save')).toHaveLength(1);

    const r = await ok(
      api('PUT', `/health/students/${asha}`, principal, { ...PROFILE, notes: '  ', diet: null }),
    );
    expect(r.profile).toMatchObject({ notes: null, diet: null, conditions: 'Mild asthma' });
    const saves = await audits('health.profile.save');
    expect((saves[1]?.after as { changed: string[] }).changed.sort()).toEqual(['diet', 'notes']);
  });

  it('every whole-profile view by the nurse or principal is logged', async () => {
    const before = (await audits('health.profile.view')).length;
    const r = await ok(api('GET', `/health/students/${asha}`, principal));
    expect(r).toMatchObject({ level: 'full', profile: { allergies: 'Peanuts, tree nuts' } });
    await ok(api('GET', `/health/students/${bilal}`, nurse)); // no profile yet: still logged
    const views = await audits('health.profile.view');
    expect(views).toHaveLength(before + 2);
    expect(views.at(-1)).toMatchObject({ entityId: bilal });
  });

  it('the office and own-class teachers see only the alert and emergency steps', async () => {
    for (const token of [office, teacher]) {
      const r = await ok(api('GET', `/health/students/${asha}`, token));
      expect(r).toMatchObject({
        level: 'alert',
        alert: 'Severe peanut allergy — EpiPen in school bag',
        profile: null,
        updatedAt: null,
        updatedBy: null,
        canEdit: false,
      });
      expect(JSON.stringify(r)).not.toContain('asthma');
    }
    const views = (await audits('health.profile.view')).length;
    await ok(api('GET', `/health/students/${asha}`, office));
    expect(await audits('health.profile.view')).toHaveLength(views); // alerts aren't logged
  });

  it('teachers can’t reach children outside their sections; parents and teachers can’t edit', async () => {
    await ok(api('GET', `/health/students/${farah}`, teacher), 404);
    await ok(api('GET', `/health/students/${asha}`, otherTeacher), 404);
    await ok(api('GET', `/health/students/${asha}`, parent), 403);
    await ok(api('PUT', `/health/students/${asha}`, teacher, PROFILE), 403);
    await ok(api('PUT', `/health/students/${asha}`, office, PROFILE), 403);
    await ok(api('GET', `/health/students/00000000-0000-7000-8000-000000000000`, nurse), 404);
  });

  it('rejects over-long alerts and bad doctor phones', async () => {
    const res = await api('PUT', `/health/students/${bilal}`, nurse, {
      alert: 'x'.repeat(141),
      doctorPhone: 'call me',
    });
    expect(res.statusCode).toBe(400);
  });

  it('the alerts page lists a section with alerts first; teachers get their own sections only', async () => {
    await ok(
      api('PUT', `/health/students/${farah}`, nurse, { emergency: 'Diabetic: sugar in the bag' }),
    );
    const all = await ok(api('GET', '/health/alerts', office));
    expect(all.sections.map((s: { label: string }) => s.label)).toEqual(['Class 4 A', 'Class 4 B']);
    expect(all.sectionId).toBe(secA);
    expect(all.students.map((s: { id: string }) => s.id)).toEqual([asha, bilal]);
    expect(all.students[1]).toMatchObject({ alert: null, emergency: null });

    const b = await ok(api('GET', `/health/alerts?sectionId=${secB}`, nurse));
    expect(b.students[0]).toMatchObject({
      id: farah,
      alert: null,
      emergency: 'Diabetic: sugar in the bag',
    });

    const mine = await ok(api('GET', '/health/alerts', teacher));
    expect(mine.sections).toEqual([{ id: secA, label: 'Class 4 A' }]);
    await ok(api('GET', `/health/alerts?sectionId=${secB}`, teacher), 404);
    await ok(api('GET', '/health/alerts', otherTeacher)).then((r) =>
      expect(r).toEqual({ sections: [], sectionId: null, students: [] }),
    );
  });

  it('is off with the module', async () => {
    await setModule(t, 'health', false);
    await ok(api('GET', '/health/alerts', nurse), 403);
    await setModule(t, 'health', true);
  });
});
