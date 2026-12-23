import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listenForNotifications, notify, words } from '../src/modules/core-notifications/index.js';
import { provisionSchool } from '../src/provision.js';
import { tenant } from '../src/platform/tenant.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  PASSWORD,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** core.notifications slice 1 (docs/modules/core-notifications.md). */
let t: TestApp;
let alice: { id: string; token: string };
let bob: { id: string; token: string };

const api = (method: 'GET' | 'POST', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const inbox = async (token: string) => (await api('GET', '/notifications', token)).json();

async function user(role: string, schoolId?: string, slug?: string) {
  const u = await createUser(t.db, role, schoolId);
  return { id: u.id, token: (await login(t.app, u.email, PASSWORD, slug)).token };
}

beforeAll(async () => {
  t = await createTestApp();
  alice = await user('teacher');
  bob = await user('teacher');
});
afterAll(() => t.close());

describe('notifications — inbox', () => {
  it('stores one per recipient, newest first, with an unread count', async () => {
    await tenant.run(t.schoolId, async () => {
      await notify(t.db, { userIds: [alice.id], type: 'test.one', title: 'First' });
      await notify(t.db, {
        userIds: [alice.id, bob.id, alice.id],
        type: 'test.two',
        title: 'Second',
        body: 'Details',
        link: '/students',
      });
    });
    const a = await inbox(alice.token);
    expect(a.unread).toBe(2);
    expect(a.data.map((n: { title: string }) => n.title)).toEqual(['Second', 'First']);
    expect(a.data[0]).toMatchObject({ body: 'Details', link: '/students', readAt: null });
    expect((await inbox(bob.token)).unread).toBe(1);
  });

  it('keeps a pattern beside the English, so the parent app can say it in their language', async () => {
    const carol = await user('teacher');
    await tenant.run(t.schoolId, () =>
      notify(t.db, {
        userIds: [carol.id],
        type: 'test.words',
        title: words('{name} is marked absent today', { name: 'Asha' }),
        body: words('Now marked {status}.', { status: 'Absent' }, ['status']),
      }),
    );
    const [n] = (await inbox(carol.token)).data;
    expect(n).toMatchObject({
      title: 'Asha is marked absent today',
      body: 'Now marked Absent.',
      text: {
        title: { key: '{name} is marked absent today', vars: { name: 'Asha' } },
        body: { key: 'Now marked {status}.', vars: { status: 'Absent' }, labels: ['status'] },
      },
    });
    // Plain text has no pattern.
    await tenant.run(t.schoolId, () =>
      notify(t.db, { userIds: [carol.id], type: 'test.plain', title: 'Plain' }),
    );
    expect((await inbox(carol.token)).data[0].text).toBeNull();
  });

  it('a dedupe key stores a notification once per person', async () => {
    const send = () =>
      tenant.run(t.schoolId, () =>
        notify(t.db, { userIds: [bob.id], type: 'test.dup', title: 'Once', dedupeKey: 'k1' }),
      );
    expect(await send()).toBe(1);
    expect(await send()).toBe(0);
    expect(
      (await inbox(bob.token)).data.filter((n: { title: string }) => n.title === 'Once'),
    ).toHaveLength(1);
  });

  it('pages with a cursor', async () => {
    const first = (await api('GET', '/notifications?limit=1', alice.token)).json();
    expect(first.data).toHaveLength(1);
    expect(first.page.hasMore).toBe(true);
    const next = (
      await api('GET', `/notifications?limit=1&cursor=${first.page.nextCursor}`, alice.token)
    ).json();
    expect(next.data[0].title).toBe('First');
  });

  it("marks read — only your own; someone else's is 404", async () => {
    const [n] = (await inbox(alice.token)).data;
    expect((await api('POST', `/notifications/${n.id}/read`, bob.token)).statusCode).toBe(404);
    expect((await api('POST', `/notifications/${n.id}/read`, alice.token)).statusCode).toBe(200);
    expect((await api('POST', `/notifications/${n.id}/read`, alice.token)).statusCode).toBe(200);
    const after = await inbox(alice.token);
    expect(after.unread).toBe(1);
    expect(after.data[0].readAt).not.toBeNull();
    const all = (await api('POST', '/notifications/read-all', alice.token)).json();
    expect(all.updated).toBe(1);
    expect((await inbox(alice.token)).unread).toBe(0);
  });

  it('refuses external links and needs a school', async () => {
    await expect(
      tenant.run(t.schoolId, () =>
        notify(t.db, { userIds: [bob.id], type: 'x', title: 'x', link: 'https://evil.example' }),
      ),
    ).rejects.toThrow();
    await expect(
      tenant.run(t.schoolId, () =>
        notify(t.db, { userIds: [bob.id], type: 'x', title: 'x', link: '//evil.example' }),
      ),
    ).rejects.toThrow();
    await expect(notify(t.db, { userIds: [bob.id], type: 'x', title: 'x' })).rejects.toThrow(
      /No school/,
    );
  });

  it('another school never sees them', async () => {
    const other = await provisionSchool(t.db, t.ctx.registry, { slug: 'ntf-other', name: 'O' });
    const carol = await user('teacher', other, 'ntf-other');
    const hers = await api('GET', '/notifications', carol.token);
    expect(hers.statusCode, hers.body).toBe(200);
    expect(hers.json().data).toEqual([]);
    const someId = (await inbox(bob.token)).data[0].id;
    expect((await api('POST', `/notifications/${someId}/read`, carol.token)).statusCode).toBe(404);
  });
});

describe('notifications — after commit only', () => {
  it('pushes to listeners when the transaction commits, never on rollback', async () => {
    const pushed: string[][] = [];
    const stop = await listenForNotifications(
      process.env.TEST_DATABASE_URL!,
      // The channel is shared by the whole database: ignore another test run's people.
      (ids) => {
        if (ids.some((id) => id === alice.id || id === bob.id)) pushed.push(ids);
      },
      t.app.log,
    );
    try {
      await expect(
        tenant.run(t.schoolId, () =>
          t.db.$transaction(async (tx) => {
            await notify(tx, { userIds: [alice.id], type: 'test.rollback', title: 'Never' });
            throw new Error('boom');
          }),
        ),
      ).rejects.toThrow('boom');
      await tenant.run(t.schoolId, () =>
        t.db.$transaction((tx) =>
          notify(tx, { userIds: [bob.id], type: 'test.commit', title: 'Committed' }),
        ),
      );
      await new Promise((r) => setTimeout(r, 300));
      expect(pushed).toEqual([[bob.id]]);
      expect(
        (await inbox(alice.token)).data.some((n: { title: string }) => n.title === 'Never'),
      ).toBe(false);
    } finally {
      await stop();
    }
  });
});

describe('notifications — correction requests', () => {
  let office: { id: string; token: string };
  let principal: { id: string; token: string };
  let accountant: { id: string; token: string };
  let teacher: { id: string; token: string };
  let studentId: string;

  beforeAll(async () => {
    for (const m of ['academics', 'students', 'staff']) await setModule(t, m, true);
    await resetSchoolData(t.db);
    await t.db.staff.deleteMany();
    const admin = (await user('super_admin')).token;
    office = await user('admin_staff');
    principal = await user('principal');
    accountant = await user('accountant');
    teacher = await user('teacher');
    await api('POST', '/academic-years', admin, {
      label: '2026-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
      makeCurrent: true,
    });
    await api('POST', '/academics/classes/quick-setup', admin, {
      classes: [{ name: '4', sections: ['A'] }],
    });
    const sectionId = (await api('GET', '/academics/classes', admin)).json().data[0].sections[0].id;
    studentId = (
      await api('POST', '/students', admin, {
        student: { firstName: 'Ira', lastName: 'Sen', gender: 'female', dob: '2017-05-05' },
        guardians: [{ name: 'Mala Sen', phone: '9000044444', relation: 'mother' }],
        enrollment: { sectionId },
      })
    ).json().id;
    const staff = (
      await api('POST', '/staff', admin, { firstName: 'Ravi', gender: 'male', designation: 'PRT' })
    ).json();
    await t.db.staff.update({ where: { id: staff.id }, data: { userId: teacher.id } });
    await t.app.inject({
      method: 'PUT',
      url: `/api/v1/staff/${staff.id}/class-teacher`,
      headers: bearer(admin),
      payload: { sectionIds: [sectionId] },
    });
  });
  afterAll(() => resetSchoolData(t.db));

  const latest = async (token: string) => (await inbox(token)).data[0];

  it('a new request reaches every reviewer, not the requester or other staff', async () => {
    const res = await api('POST', `/students/${studentId}/corrections`, teacher.token, {
      changes: [{ target: 'student', field: 'dob', to: '2017-05-06' }],
      reason: 'Birth certificate says 6 May',
    });
    expect(res.statusCode, res.body).toBe(201);
    const correctionId = res.json().id;
    for (const reviewer of [office, principal]) {
      expect(await latest(reviewer.token)).toMatchObject({
        title: 'Correction requested: Ira Sen',
        link: '/students/corrections',
        readAt: null,
      });
    }
    // The body names the field, never the new value.
    expect((await latest(office.token)).body).toMatch(/date of birth/i);
    expect((await latest(office.token)).body).not.toContain('2017');
    expect((await inbox(teacher.token)).data).toEqual([]);
    expect((await inbox(accountant.token)).data).toEqual([]);

    const decided = await api(
      'POST',
      `/students/corrections/${correctionId}/decision`,
      office.token,
      { decision: 'reject', note: 'Please attach the certificate' },
    );
    expect(decided.statusCode, decided.body).toBe(200);
    expect(await latest(teacher.token)).toMatchObject({
      title: 'Correction rejected: Ira Sen',
      body: 'Please attach the certificate',
      link: `/students/${studentId}`,
    });
  });

  it('approval tells the requester too', async () => {
    const res = await api('POST', `/students/${studentId}/corrections`, teacher.token, {
      changes: [{ target: 'student', field: 'dob', to: '2017-05-06' }],
      reason: 'Certificate attached at the office',
    });
    const ok = await api(
      'POST',
      `/students/corrections/${res.json().id}/decision`,
      principal.token,
      {
        decision: 'approve',
      },
    );
    expect(ok.statusCode, ok.body).toBe(200);
    expect((await latest(teacher.token)).title).toBe('Correction approved: Ira Sen');
  });
});
