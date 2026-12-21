import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import { tenant } from '../src/platform/tenant.js';
import { yearsBefore } from '../src/modules/health/services/erasure.service.js';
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

/** Health slices 3–5 (health.md): sick-room visits, erasure after 3 years, vaccinations, check-ups. */
let t: TestApp;
let admin: string;
let nurse: string;
let principal: string;
let office: string;
let teacher: string;
let mother: string;
let motherId: string;
let asha: string;
let bilal: string;
let gone: string;
let recent: string;

const TODAY = todayIst();
const addDays = (s: string, n: number) =>
  new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.body ? res.json() : null;
};
const since = new Date();
const audits = (action: string) =>
  t.db.auditLog.findMany({ where: { action, at: { gte: since } }, orderBy: { at: 'asc' } });
const notes = (userId: string, type: string) =>
  t.db.notification.findMany({ where: { userId, type }, orderBy: { createdAt: 'asc' } });
const run = () => tenant.run(t.schoolId, () => t.ctx.scheduler.runNow('health.erase'));

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const m of ['academics', 'students', 'staff', 'health']) await setModule(t, m, true);
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key: 'health.parent_view' } },
    data: { enabled: true },
  });
  await t.ctx.registry.reload();
  await allowParentPasswords(t);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  nurse = (await login(t.app, (await createUser(t.db, 'school_nurse')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'class_teacher')).email)).token;
  const m = await createUser(t.db, 'parent');
  motherId = m.id;
  mother = (await login(t.app, m.email)).token;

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
      classes: [{ name: '5', sections: ['A'] }],
    }),
  );
  const sec = (await ok(api('GET', `/academics/classes?yearId=${year}`, admin))).data[0].sections[0]
    .id;
  const admit = async (firstName: string, phone: string) =>
    ok(
      api('POST', '/students', admin, {
        admittedOn: addDays(TODAY, -60),
        student: { firstName, lastName: 'Test', gender: 'female', dob: '2014-05-02' },
        guardians: [{ name: `${firstName} Mother`, relation: 'mother', phone, isPrimary: true }],
        enrollment: { sectionId: sec },
      }),
      201,
    );
  const a = await admit('Asha', '9811100001');
  asha = a.id;
  await t.db.guardian.update({ where: { id: a.guardians[0].id }, data: { userId: motherId } });
  bilal = (await admit('Bilal', '9811100002')).id;
  gone = (await admit('Gita', '9811100003')).id;
  recent = (await admit('Ravi', '9811100004')).id;
});
afterAll(async () => {
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key: 'health.parent_view' } },
    data: { enabled: false },
  });
  await resetSchoolData(t.db);
  await t.close();
});

describe('health — sick-room visits (slice 3)', () => {
  it('records a visit sealed; parents told only when ticked', async () => {
    const quiet = await ok(
      api('POST', '/health/visits', nurse, {
        studentId: asha,
        time: '00:01',
        complaint: '  Headache  ',
        treatment: 'Rested 20 minutes, water',
        outcome: 'rested',
      }),
      201,
    );
    expect(quiet).toMatchObject({
      student: { id: asha, name: 'Asha Test' },
      date: TODAY,
      complaint: 'Headache',
      outcome: 'rested',
      parentsTold: 0,
      erased: false,
    });
    expect(await notes(motherId, 'health.visit')).toHaveLength(0);
    const row = await t.db.healthVisit.findUnique({ where: { id: quiet.id } });
    expect(row?.sealed).toMatch(/^v1\./);
    expect(row?.sealed).not.toContain('Headache');

    const told = await ok(
      api('POST', '/health/visits', nurse, {
        studentId: asha,
        complaint: 'Scraped knee at games',
        treatment: 'Cleaned and dressed',
        outcome: 'class',
        tellParents: true,
      }),
      201,
    );
    expect(told.parentsTold).toBe(1);
    const [n] = await notes(motherId, 'health.visit');
    expect(n?.title).toBe('Asha came to the sick room');
    expect(n?.body).toContain('Scraped knee at games');
    expect(n?.body).toContain('Cleaned and dressed');
    const audit = (await audits('health.visit.record')).at(-1);
    expect(JSON.stringify(audit)).not.toContain('Scraped');
  });

  it('a child sent home always tells the parents, even without the tick', async () => {
    const r = await ok(
      api('POST', '/health/visits', principal, {
        studentId: asha,
        complaint: 'Fever 101°F',
        outcome: 'home',
        tellParents: false,
      }),
      201,
    );
    expect(r.parentsTold).toBe(1);
    const all = await notes(motherId, 'health.visit');
    expect(all.at(-1)?.body).toContain('is being sent home');
  });

  it('refuses a time later than now and children not in school', async () => {
    const later = await api('POST', '/health/visits', nurse, {
      studentId: asha,
      time: '23:59',
      complaint: 'Cough',
      outcome: 'class',
    });
    // 23:59 IST is in the future except in the last minute of the day.
    if (new Date() < new Date(`${TODAY}T23:58:00+05:30`)) expect(later.statusCode).toBe(400);
    // In the day's last minute 23:59 is no longer later, so the visit is kept: take it away again,
    // or the child's visit count below is one too many (failed the main deploy run at 23:59 IST).
    if (later.statusCode === 201)
      await t.db.healthVisit.delete({ where: { id: later.json<{ id: string }>().id } });
    await ok(
      api('POST', '/health/visits', nurse, {
        studentId: '00000000-0000-7000-8000-000000000000',
        complaint: 'Cough',
        outcome: 'class',
      }),
      404,
    );
  });

  it('the day register is for the nurse and principal only, and each view is logged', async () => {
    const before = (await audits('health.visits.view')).length;
    const day = await ok(api('GET', '/health/visits', nurse));
    expect(day.date).toBe(TODAY);
    expect(day.visits.length).toBeGreaterThanOrEqual(3);
    expect(await audits('health.visits.view')).toHaveLength(before + 1);
    await ok(api('GET', '/health/visits', office), 403);
    await ok(api('GET', '/health/visits', teacher), 403);
    await ok(
      api('POST', '/health/visits', office, { studentId: asha, complaint: 'x', outcome: 'class' }),
      403,
    );

    // The nurse's Health panel shows the child's visits; the office's doesn't.
    expect((await ok(api('GET', `/health/students/${asha}`, nurse))).visits).toHaveLength(3);
    expect((await ok(api('GET', `/health/students/${asha}`, office))).visits).toEqual([]);
  });
});

describe('health — vaccinations and check-ups (slice 5)', () => {
  let mmr: string;

  it('the nurse adds vaccinations and check-ups (sealed, BMI worked out)', async () => {
    const v = await ok(
      api('POST', `/health/students/${asha}/vaccinations`, nurse, {
        givenOn: '2019-06-01',
        vaccine: 'mmr',
        dose: '2',
        note: 'Card seen',
      }),
      201,
    );
    expect(v.vaccinations[0]).toMatchObject({ vaccine: 'mmr', dose: '2', note: 'Card seen' });
    mmr = v.vaccinations[0].id;
    await ok(
      api('POST', `/health/students/${asha}/vaccinations`, nurse, {
        givenOn: '2024-01-10',
        vaccine: 'other',
      }),
      400, // needs the vaccine's name
    );
    await ok(
      api('POST', `/health/students/${asha}/vaccinations`, nurse, {
        givenOn: '2024-01-10',
        vaccine: 'typhoid',
      }),
      201,
    );
    const c = await ok(
      api('POST', `/health/students/${asha}/checkups`, nurse, {
        checkedOn: TODAY,
        heightCm: 140,
        weightKg: 35.25,
        visionLeft: '6/6',
        visionRight: '6/9',
        teeth: 'Two cavities',
        note: 'Refer to an eye doctor',
      }),
      201,
    );
    expect(c.checkups[0]).toMatchObject({
      heightCm: 140,
      weightKg: 35.3,
      bmi: 18,
      visionRight: '6/9',
    });
    await ok(api('POST', `/health/students/${asha}/checkups`, nurse, { checkedOn: TODAY }), 400);

    const rows = await t.db.healthRecord.findMany({ where: { studentId: asha } });
    for (const r of rows) expect(r.sealed).not.toMatch(/Card seen|Two cavities|Refer to/);
    const added = await audits('health.vaccination.add');
    expect(JSON.stringify(added)).not.toContain('Card seen');

    await ok(
      api('POST', `/health/students/${asha}/checkups`, office, { checkedOn: TODAY, heightCm: 1 }),
      403,
    );
  });

  it('the panel lists them newest first; parents see them without the nurse’s notes', async () => {
    const p = await ok(api('GET', `/health/students/${asha}`, nurse));
    expect(p.vaccinations.map((v: { vaccine: string }) => v.vaccine)).toEqual(['typhoid', 'mmr']);
    expect(p.checkups).toHaveLength(1);

    const card = await ok(api('GET', `/health/children/${asha}`, mother));
    expect(card.vaccinations).toHaveLength(2);
    expect(card.vaccinations[1]).not.toHaveProperty('note');
    expect(card.checkup).toMatchObject({ bmi: 18, teeth: 'Two cavities' });
    expect(card.checkup).not.toHaveProperty('note');
    expect(JSON.stringify(card)).not.toContain('Refer');
  });

  it('an entry made by mistake is removed with a reason and kept', async () => {
    const r = await ok(
      api('POST', `/health/students/${asha}/records/${mmr}/remove`, nurse, {
        reason: 'Entered for the wrong child',
      }),
    );
    expect(r.vaccinations.map((v: { id: string }) => v.id)).not.toContain(mmr);
    const row = await t.db.healthRecord.findUnique({ where: { id: mmr } });
    expect(row?.removeReason).toBe('Entered for the wrong child');
    await ok(
      api('POST', `/health/students/${asha}/records/${mmr}/remove`, nurse, { reason: 'Again' }),
      409,
    );
    await ok(
      api('POST', `/health/students/${bilal}/records/${mmr}/remove`, nurse, { reason: 'Wrong' }),
      404,
    );
  });
});

describe('health — erasure 3 years after leaving (slice 4)', () => {
  it('erases everything of children who left 3+ years ago, nothing of the others', async () => {
    for (const id of [gone, recent]) {
      await ok(
        api('PUT', `/health/students/${id}`, nurse, { alert: 'Asthma', notes: 'Inhaler in bag' }),
      );
      await ok(
        api('POST', '/health/visits', nurse, {
          studentId: id,
          complaint: 'Wheezing',
          outcome: 'class',
        }),
        201,
      );
      await ok(
        api('POST', `/health/students/${id}/vaccinations`, nurse, {
          givenOn: '2020-01-01',
          vaccine: 'bcg',
        }),
        201,
      );
    }
    // Gita left three years ago today; Ravi a day short of three years.
    const leftOn = yearsBefore(TODAY, 3);
    await t.db.student.update({
      where: { id: gone },
      data: { status: 'left', leftOn: new Date(`${leftOn}T00:00:00Z`) },
    });
    await t.db.student.update({
      where: { id: recent },
      data: { status: 'graduated', leftOn: new Date(`${addDays(leftOn, 1)}T00:00:00Z`) },
    });

    await run();
    const g = await t.db.healthProfile.findFirst({ where: { studentId: gone } });
    expect(g).toMatchObject({ sealed: null, hasAlert: false });
    expect(g?.erasedAt).toBeTruthy();
    for (const v of await t.db.healthVisit.findMany({ where: { studentId: gone } })) {
      expect(v.sealed).toBeNull();
      expect(v.outcome).toBe('class'); // counts stay
    }
    for (const r of await t.db.healthRecord.findMany({ where: { studentId: gone } }))
      expect(r.sealed).toBeNull();
    const r = await t.db.healthProfile.findFirst({ where: { studentId: recent } });
    expect(r?.sealed).toMatch(/^v1\./);

    const [entry] = await audits('health.erase');
    expect(entry?.after).toMatchObject({ profiles: 1, visits: 1, records: 1 });

    const panel = await ok(api('GET', `/health/students/${gone}`, nurse));
    expect(panel).toMatchObject({ erased: true, profile: null, canEdit: false, vaccinations: [] });
    expect(panel.visits[0]).toMatchObject({ erased: true, complaint: null });
    const put = await api('PUT', `/health/students/${gone}`, nurse, { alert: 'Back again' });
    expect(put.statusCode).toBe(409);

    // A second run finds nothing new and writes no audit entry.
    await run();
    expect(await audits('health.erase')).toHaveLength(1);
  });
});
