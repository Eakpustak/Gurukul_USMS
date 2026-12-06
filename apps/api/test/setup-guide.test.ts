import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Setup guide for new schools: steps from the enabled modules, done by data or by hand. */
let t: TestApp;
let admin: string;
let teacher: string;

const call = (method: 'GET' | 'PUT' | 'PATCH', url: string, token: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });
type Step = { key: string; done: boolean; marked: boolean; canDo: boolean; path: string };
const guide = async (token = admin) => {
  const res = await call('GET', '/setup', token);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { steps: Step[]; done: number; total: number; hidden: boolean };
};
const step = async (key: string) => (await guide()).steps.find((s) => s.key === key);

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  await t.db.schoolProfile.update({
    where: { schoolId: t.schoolId },
    data: { address: null, phone: null, setupHiddenAt: null, setupMarked: [] },
  });
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
});
afterAll(async () => {
  await setModule(t, 'staff', true);
  await t?.close();
});

describe('setup guide', () => {
  it('lists the steps in order, with where to do each; only for those who set the school up', async () => {
    const g = await guide();
    expect(g.steps.map((s) => s.key)).toEqual([
      'profile',
      'year',
      'classes',
      'subjects',
      'staff',
      'staff-access',
      'students',
      'modules',
    ]);
    expect(g.total).toBe(8);
    expect(g.hidden).toBe(false);
    const profile = g.steps[0]!;
    expect(profile).toMatchObject({ done: false, canDo: true, path: '/settings' });
    expect(g.steps.find((s) => s.key === 'students')).toMatchObject({ done: false });
    expect((await call('GET', '/setup', teacher)).statusCode).toBe(403);
  });

  it("ticks itself from the school's data", async () => {
    const res = await call('PATCH', '/settings/school', admin, {
      address: '12 Station Road, Cuttack',
      phone: '0671 2345678',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await step('profile'))!.done).toBe(true);

    await setModule(t, 'timetable', false);
    const on = await t.app.inject({
      method: 'PATCH',
      url: '/api/v1/system/modules/timetable',
      headers: bearer(admin),
      payload: { enabled: true },
    });
    expect(on.statusCode, on.body).toBe(200);
    expect((await step('modules'))!.done).toBe(true);
  });

  it('a step can be marked done by hand and taken back; unknown steps are refused', async () => {
    // A step the data surely says isn't done (other test files share this school's staff).
    await t.db.schoolProfile.update({
      where: { schoolId: t.schoolId },
      data: { address: null },
    });
    expect((await step('profile'))!.done).toBe(false);
    let g = (await call('PUT', '/setup', admin, { mark: { key: 'profile', done: true } })).json();
    expect(g.steps.find((s: Step) => s.key === 'profile')).toMatchObject({
      done: true,
      marked: true,
    });
    const before = g.done;
    g = (await call('PUT', '/setup', admin, { mark: { key: 'profile', done: false } })).json();
    expect(g.done).toBe(before - 1);
    expect(
      (await call('PUT', '/setup', admin, { mark: { key: 'nope', done: true } })).statusCode,
    ).toBe(404);
    expect((await call('PUT', '/setup', admin, {})).statusCode).toBe(400);
  });

  it('hides and shows again, audited', async () => {
    const audits = () =>
      t.db.auditLog.count({ where: { schoolId: t.schoolId, action: 'settings.setup.update' } });
    const start = await audits();
    expect((await call('PUT', '/setup', admin, { hidden: true })).json().hidden).toBe(true);
    expect((await guide()).hidden).toBe(true);
    expect((await call('PUT', '/setup', admin, { hidden: false })).json().hidden).toBe(false);
    expect(await audits()).toBe(start + 2);
  });

  it('a module switched off takes its steps with it', async () => {
    await setModule(t, 'staff', false);
    const keys = (await guide()).steps.map((s) => s.key);
    expect(keys).not.toContain('staff');
    expect(keys).not.toContain('staff-access');
    await setModule(t, 'staff', true);
    expect((await guide()).steps.map((s) => s.key)).toContain('staff');
  });
});
