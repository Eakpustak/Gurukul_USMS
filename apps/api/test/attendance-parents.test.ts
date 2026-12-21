import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
 * Parent view of attendance + absence alerts (docs/modules/attendance.md §parents).
 * Dates are relative to today (IST); the year has no weekly offs so any weekday works.
 */
let t: TestApp;
let admin: string;
let teacher: string;
let parent: string;
let parentUserId: string;
let sectionId: string;
let asha: string;
let bilal: string;
let chitra: string;

const PARENT_PHONE = '9876500311';
const FLAG = 'attendance.absence-alerts';

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();
const YESTERDAY = addDays(TODAY, -1);

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: token ? bearer(token) : {},
    payload,
  });

const childUrl = (id: string, month?: string) =>
  `/attendance/children/${id}${month ? `?month=${month}` : ''}`;

/** Saves the whole section: Asha gets `ashaStatus`, everyone else present. */
async function mark(date: string, ashaStatus: string, reason?: string) {
  const res = await api('PUT', `/attendance/sections/${sectionId}/${date}`, admin, {
    records: [
      { studentId: asha, status: ashaStatus },
      { studentId: bilal, status: 'present' },
      { studentId: chitra, status: 'absent' },
    ],
    ...(reason ? { reason } : {}),
  });
  expect(res.statusCode, res.body).toBe(200);
}

async function drain() {
  while ((await t.ctx.events.dispatchOnce()) > 0);
}

async function setFlag(enabled: boolean) {
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key: FLAG } },
    data: { enabled },
  });
  await t.ctx.registry.reload();
}

const parentAlerts = () =>
  t.db.notification.findMany({
    where: { userId: parentUserId, type: { startsWith: 'attendance.' } },
    orderBy: { createdAt: 'asc' },
  });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'attendance']) await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;

  const start = addDays(TODAY, -200);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 100),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  await api('PUT', `/academic-years/${year.json().id}/week`, admin, {
    weeklyOff: [],
    offSaturdays: [],
  });
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '4', sections: ['A'] }],
  });
  sectionId = (await api('GET', '/academics/classes', admin)).json().data[0].sections[0].id;

  const admit = async (firstName: string, phone: string, name: string) => {
    const res = await api('POST', '/students', admin, {
      student: { firstName, gender: 'female', dob: '2017-01-01' },
      guardians: [{ name, phone, relation: 'mother' }],
      enrollment: { sectionId, rollNo: null },
    });
    expect(res.statusCode, res.body).toBe(201);
    return { id: res.json().id as string, guardianId: res.json().guardians[0].id as string };
  };
  const a = await admit('Asha', PARENT_PHONE, 'Meena Rao');
  asha = a.id;
  bilal = (await admit('Bilal', '9876500322', 'Ravi Khan')).id;
  // Chitra's guardian has no app login: absent, but nobody to tell.
  chitra = (await admit('Chitra', '9876500333', 'Sunita Das')).id;

  expect((await api('POST', `/students/guardians/${a.guardianId}/access`, admin)).statusCode).toBe(
    200,
  );
  await t.db.otpChallenge.deleteMany();
  smsOutbox.length = 0;
  await api('POST', '/auth/otp/request', undefined, { phone: PARENT_PHONE });
  const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
  const res = await api('POST', '/auth/otp/verify', undefined, { phone: PARENT_PHONE, code });
  expect(res.statusCode, res.body).toBe(200);
  parent = res.json().accessToken;
  parentUserId = res.json().user.id;
});
afterAll(() => t.close());
beforeEach(drain);

describe('parent view of attendance', () => {
  it('shows today as not taken until the class is marked', async () => {
    const res = await api('GET', childUrl(asha), parent);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      studentId: asha,
      month: TODAY.slice(0, 7),
      today: TODAY,
      todayStatus: { open: true, closed: null, status: null },
    });
    expect(body.days.at(-1)).toEqual({ date: TODAY, status: null });
  });

  it('only for their own child; staff use the register instead', async () => {
    expect((await api('GET', childUrl(bilal), parent)).statusCode).toBe(404);
    expect((await api('GET', childUrl('not-a-uuid'), parent)).statusCode).toBe(400);
    const staff = await api('GET', childUrl(asha), teacher);
    expect(staff.statusCode).toBe(403);
    expect((await api('GET', '/attendance/day', parent)).statusCode).toBe(403);
  });

  it("shows the day's mark and the month's counts, without teacher notes", async () => {
    await mark(TODAY, 'late');
    const body = (await api('GET', childUrl(asha), parent)).json();
    expect(body.todayStatus.status).toBe('late');
    expect(body.days.at(-1)).toEqual({ date: TODAY, status: 'late' });
    expect(body.counts.late).toBe(1);
    expect(JSON.stringify(body)).not.toContain('note');
  });

  it('other months: past ones have days, future ones are empty, bad ones are refused', async () => {
    const prev = addDays(`${TODAY.slice(0, 7)}-01`, -1).slice(0, 7);
    const past = (await api('GET', childUrl(asha, prev), parent)).json();
    expect(past.month).toBe(prev);
    expect(past.days.length).toBeGreaterThan(0);
    expect(past.days.every((d: { date: string }) => d.date.startsWith(prev))).toBe(true);
    // Today's mark is still reported while browsing another month.
    expect(past.todayStatus.status).toBe('late');

    const next = addDays(`${TODAY.slice(0, 7)}-01`, 40).slice(0, 7);
    expect((await api('GET', childUrl(asha, next), parent)).json().days).toEqual([]);
    expect((await api('GET', childUrl(asha, '2026-13'), parent)).statusCode).toBe(400);
  });
});

describe('absence alerts', () => {
  it('stay quiet while the flag is off (the default)', async () => {
    await setFlag(false);
    await mark(TODAY, 'absent');
    await drain();
    expect(await parentAlerts()).toEqual([]);
  });

  it('no "corrected" message for an absence the parent was never told about', async () => {
    await setFlag(true);
    await mark(TODAY, 'present');
    await drain();
    expect(await parentAlerts()).toEqual([]);
  });

  it("tell the child's parents once when marked absent today", async () => {
    await mark(TODAY, 'absent');
    await drain();
    await mark(TODAY, 'absent'); // saving again doesn't repeat the alert
    await drain();
    const alerts = await parentAlerts();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      type: 'attendance.absent',
      title: 'Asha is marked absent today',
      link: `/family?child=${asha}#attendance.child`,
    });
    // Only the parent's own child; Chitra's guardian has no login, so no one else is told.
    expect(
      await t.db.notification.count({
        where: { type: 'attendance.absent', NOT: { userId: parentUserId } },
      }),
    ).toBe(0);
  });

  it('follow up when the absence is corrected the same day', async () => {
    await mark(TODAY, 'present');
    await drain();
    const alerts = await parentAlerts();
    expect(alerts.map((a) => a.type)).toEqual(['attendance.absent', 'attendance.corrected']);
    expect(alerts[1]).toMatchObject({
      title: "Asha's attendance today was corrected",
      body: 'Now marked Present.',
    });
  });

  it('amending a past day sends nothing', async () => {
    await mark(YESTERDAY, 'absent', 'Register entered late');
    await drain();
    expect(await parentAlerts()).toHaveLength(2);
    await setFlag(false);
  });
});
