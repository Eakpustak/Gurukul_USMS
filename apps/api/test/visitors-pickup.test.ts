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

/** Visitors slice 2 (visitors.md §13 (5)): who may collect a child. */
let t: TestApp;
let admin: string;
let office: string;
let principal: string;
let gate: string;
let teacher: string;
let sectionA: string;
let riya: string;
let riyaParentUser: string;
let kabir: string;

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const TODAY = todayIst();
const addDays = (s: string, n: number) =>
  new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

const api = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: object) =>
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
const admit = async (firstName: string, phone: string) =>
  ok(
    api('POST', '/students', admin, {
      admittedOn: addDays(TODAY, -60),
      student: { firstName, lastName: 'Test', gender: 'female', dob: '2014-05-02' },
      guardians: [{ name: `${firstName} Mother`, relation: 'mother', phone, isPrimary: true }],
      enrollment: { sectionId: sectionA },
    }),
    201,
  );

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const m of ['academics', 'students', 'visitors']) await setModule(t, m, true);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  gate = (await login(t.app, (await createUser(t.db, 'gate_security')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'class_teacher')).email)).token;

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
      classes: [{ name: '3', sections: ['A'] }],
    }),
  );
  sectionA = (await ok(api('GET', `/academics/classes?yearId=${year}`, admin))).data[0].sections[0]
    .id;
  const r = await admit('Riya', '9811100001');
  riya = r.id;
  await ok(api('POST', `/students/guardians/${r.guardians[0].id}/access`, admin));
  riyaParentUser = (await t.db.guardian.findUnique({ where: { id: r.guardians[0].id } }))!.userId!;
  kabir = (await admit('Kabir', '9811100002')).id;
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('visitors — pickup lists (slice 2)', () => {
  let uncle: string;

  it('the gate finds a child by name and sees guardians on the list automatically', async () => {
    const found = await ok(api('GET', '/visitors/pickup/students?q=riya', gate));
    expect(found.students).toEqual([
      expect.objectContaining({ id: riya, name: 'Riya Test', classLabel: 'Class 3 A' }),
    ]);
    const list = await ok(api('GET', `/visitors/pickup/${riya}`, gate));
    expect(list).toMatchObject({
      student: { id: riya, name: 'Riya Test' },
      guardians: [
        { name: 'Riya Mother', relation: 'mother', phone: '9811100001', isPrimary: true },
      ],
      people: [],
      removed: [],
      canManage: false,
    });
  });

  it('the office adds a person with a photo; parents are told; the gate cannot add', async () => {
    const body = {
      studentId: riya,
      name: 'Suresh Kumar',
      relation: 'Uncle',
      phone: '98111 22222',
      idType: 'driving_licence',
      idLast4: 'ab12',
      note: 'Picks up on Fridays',
      photo: { fileName: 'uncle.png', file: PNG },
    };
    expect((await api('POST', '/visitors/pickup', gate, body)).statusCode).toBe(403);
    const list = await ok(api('POST', '/visitors/pickup', office, body), 201);
    expect(list.canManage).toBe(true);
    expect(list.people).toEqual([
      expect.objectContaining({
        name: 'Suresh Kumar',
        relation: 'Uncle',
        phone: '9811122222',
        idType: 'driving_licence',
        idLast4: 'AB12',
        note: 'Picks up on Fridays',
      }),
    ]);
    expect(list.people[0].photoUrl).toMatch(/^\/api\/v1\/files\//);
    expect(list.people[0].addedBy).toBeTruthy();
    uncle = list.people[0].id;

    const told = await t.db.notification.findMany({
      where: { userId: riyaParentUser, type: 'visitors.pickup.added' },
    });
    expect(told).toHaveLength(1);
    expect(told[0]!.title).toBe('Suresh Kumar (Uncle) can now collect Riya');
  });

  it('refuses a mobile already on the list or a guardian’s, and a full ID number', async () => {
    const again = await api('POST', '/visitors/pickup', principal, {
      studentId: riya,
      name: 'Suresh K',
      relation: 'Uncle',
      phone: '9811122222',
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().reason).toBe('already_listed');
    const guardian = await api('POST', '/visitors/pickup', office, {
      studentId: riya,
      name: 'Mother again',
      relation: 'Mother',
      phone: '9811100001',
    });
    expect(guardian.statusCode).toBe(409);
    expect(guardian.json().detail).toContain('Riya Mother (guardian)');
    const fullId = await api('POST', '/visitors/pickup', office, {
      studentId: riya,
      name: 'Neighbour',
      relation: 'Neighbour',
      phone: '9811133333',
      idType: 'aadhaar',
      idLast4: '123412341234',
    });
    expect(fullId.statusCode).toBe(400);
    // The same person may be on another child's list.
    await ok(
      api('POST', '/visitors/pickup', office, {
        studentId: kabir,
        name: 'Suresh Kumar',
        relation: 'Neighbour',
        phone: '9811122222',
      }),
      201,
    );
  });

  it('removes with a reason into the history; parents told; once only; then can be added again', async () => {
    const noReason = await api('POST', `/visitors/pickup/${uncle}/remove`, office, { reason: '' });
    expect(noReason.statusCode).toBe(400);
    const list = await ok(
      api('POST', `/visitors/pickup/${uncle}/remove`, office, { reason: 'Family asked' }),
    );
    expect(list.people).toEqual([]);
    expect(list.removed).toEqual([
      expect.objectContaining({ id: uncle, removeReason: 'Family asked' }),
    ]);
    expect(list.removed[0].removedBy).toBeTruthy();
    const again = await api('POST', `/visitors/pickup/${uncle}/remove`, principal, {
      reason: 'Again',
    });
    expect(again.statusCode).toBe(409);
    const told = await t.db.notification.findMany({
      where: { userId: riyaParentUser, type: 'visitors.pickup.removed' },
    });
    expect(told[0]!.title).toBe('Suresh Kumar can no longer collect Riya');
    const back = await ok(
      api('POST', '/visitors/pickup', office, {
        studentId: riya,
        name: 'Suresh Kumar',
        relation: 'Uncle',
        phone: '9811122222',
      }),
      201,
    );
    expect(back.people).toHaveLength(1);
    expect(back.removed).toHaveLength(1);
  });

  it('audits by student and relation only; never deletes', async () => {
    const adds = await audits('visitors.pickup.add');
    expect(adds).toHaveLength(3);
    expect(adds[0]!.after).toMatchObject({
      studentId: riya,
      relation: 'Uncle',
      photo: true,
      notified: 1,
    });
    expect(await audits('visitors.pickup.remove')).toHaveLength(1);
    const text = JSON.stringify(await audits('visitors.pickup.add'));
    expect(text).not.toContain('Suresh');
    expect(text).not.toContain('9811122222');
  });

  it('left students, teachers and signed-out users get nothing', async () => {
    await ok(api('PATCH', `/students/${kabir}`, admin, { status: 'left' }));
    expect((await api('GET', `/visitors/pickup/${kabir}`, office)).statusCode).toBe(404);
    const found = await ok(api('GET', '/visitors/pickup/students?q=kabir', gate));
    expect(found.students).toEqual([]);
    expect((await api('GET', `/visitors/pickup/${riya}`, teacher)).statusCode).toBe(403);
    expect((await api('GET', '/visitors/pickup/students?q=riya', teacher)).statusCode).toBe(403);
    expect((await api('GET', `/visitors/pickup/${riya}`)).statusCode).toBe(401);
  });
});
