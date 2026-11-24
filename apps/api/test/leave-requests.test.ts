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
 * Attendance P1: leave requests (docs/modules/attendance.md §leave). A parent asks, the class
 * teacher (own sections) or office decides; approved days show on the register. The year has
 * no weekly offs, so any weekday works.
 */
let t: TestApp;
let admin: string;
let office: string;
let classTeacher: { id: string; token: string };
let otherClassTeacher: string;
let parent: { id: string; token: string };
let sectionId: string;
let asha: string;
let bilal: string;

const PARENT_PHONE = '9876500511';

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: token ? bearer(token) : {},
    payload,
  });

async function ask(
  fromDate: string,
  toDate: string,
  studentId = asha,
  reason = 'Fever, doctor advised rest',
) {
  return api('POST', '/attendance/leave-requests', parent.token, {
    studentId,
    fromDate,
    toDate,
    reason,
  });
}

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'attendance']) await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const ct = await createUser(t.db, 'class_teacher');
  classTeacher = { id: ct.id, token: (await login(t.app, ct.email)).token };
  const ct2 = await createUser(t.db, 'class_teacher');
  otherClassTeacher = (await login(t.app, ct2.email)).token;

  const start = addDays(TODAY, -200);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 150),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  await api('PUT', `/academic-years/${year.json().id}/week`, admin, {
    weeklyOff: [],
    offSaturdays: [],
  });
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '3', sections: ['A', 'B'] }],
  });
  const c3 = (await api('GET', '/academics/classes', admin)).json().data[0];
  sectionId = c3.sections[0].id;

  const admit = async (firstName: string, phone: string, name: string) => {
    const res = await api('POST', '/students', admin, {
      student: { firstName, gender: 'female', dob: '2018-01-01' },
      guardians: [{ name, phone, relation: 'mother' }],
      enrollment: { sectionId, rollNo: null },
    });
    expect(res.statusCode, res.body).toBe(201);
    return { id: res.json().id as string, guardianId: res.json().guardians[0].id as string };
  };
  const a = await admit('Asha', PARENT_PHONE, 'Meena Rao');
  asha = a.id;
  bilal = (await admit('Bilal', '9876500522', 'Ravi Khan')).id;

  // Class teacher of 3-A; the other class teacher has 3-B.
  for (const [user, sec] of [
    [ct.id, sectionId],
    [ct2.id, c3.sections[1].id],
  ] as const) {
    const staff = (
      await api('POST', '/staff', admin, { firstName: 'T', gender: 'female', designation: 'PRT' })
    ).json();
    await t.db.staff.update({ where: { id: staff.id }, data: { userId: user } });
    await api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [sec] });
  }

  expect((await api('POST', `/students/guardians/${a.guardianId}/access`, office)).statusCode).toBe(
    200,
  );
  await t.db.otpChallenge.deleteMany();
  smsOutbox.length = 0;
  await api('POST', '/auth/otp/request', undefined, { phone: PARENT_PHONE });
  const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
  const res = await api('POST', '/auth/otp/verify', undefined, { phone: PARENT_PHONE, code });
  expect(res.statusCode, res.body).toBe(200);
  parent = { id: res.json().user.id, token: res.json().accessToken };
});
afterAll(async () => {
  await t.db.leaveRequest.deleteMany();
  await t.close();
});

describe('leave requests', () => {
  let first: string;

  it('a parent asks for leave; the class teacher is told (no reason in the alert)', async () => {
    const res = await ask(addDays(TODAY, 1), addDays(TODAY, 2));
    expect(res.statusCode, res.body).toBe(201);
    first = res.json().id;
    expect(res.json()).toMatchObject({
      studentId: asha,
      studentName: 'Asha',
      status: 'pending',
      schoolDays: 2,
      requestedBy: 'Meena Rao',
      canWithdraw: true,
      canDecide: false,
    });
    const told = await t.db.notification.findFirstOrThrow({
      where: { userId: classTeacher.id, type: 'attendance.leave.requested' },
    });
    expect(told.title).toContain('Asha');
    expect(JSON.stringify(told)).not.toContain('Fever');

    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'attendance.leave.request', entityId: first },
    });
    expect(JSON.stringify(audit)).not.toContain('Fever');
  });

  it('only for their own child, within the allowed dates, without overlaps', async () => {
    expect((await ask(addDays(TODAY, 5), addDays(TODAY, 5), bilal)).statusCode).toBe(404);
    expect((await ask(addDays(TODAY, -8), addDays(TODAY, -8))).statusCode).toBe(400);
    expect((await ask(addDays(TODAY, 3), addDays(TODAY, 40))).statusCode).toBe(400);
    expect((await ask(addDays(TODAY, 3), addDays(TODAY, 2))).statusCode).toBe(400);
    expect((await ask(addDays(TODAY, 2), addDays(TODAY, 4))).statusCode).toBe(409);
    expect((await ask(TODAY, TODAY, asha, 'no')).statusCode).toBe(400);
  });

  it('reviewers see requests of their own sections only; staff can’t ask', async () => {
    const mine = (await api('GET', '/attendance/leave-requests', classTeacher.token)).json();
    expect(mine.data.map((r: { id: string }) => r.id)).toContain(first);
    expect(mine.data.find((r: { id: string }) => r.id === first).canDecide).toBe(true);
    const other = (await api('GET', '/attendance/leave-requests', otherClassTeacher)).json();
    expect(other.data).toEqual([]);
    expect(
      (await api('POST', `/attendance/leave-requests/${first}/approve`, otherClassTeacher, {}))
        .statusCode,
    ).toBe(404);
    expect((await api('GET', '/attendance/leave-requests', parent.token)).statusCode).toBe(403);
    expect(
      (
        await api('POST', '/attendance/leave-requests', office, {
          studentId: asha,
          fromDate: TODAY,
          toDate: TODAY,
          reason: 'Office trying',
        })
      ).statusCode,
    ).toBe(403);
  });

  it('approving tells the parent; approved days show on the register', async () => {
    const res = await api(
      'POST',
      `/attendance/leave-requests/${first}/approve`,
      classTeacher.token,
      {
        note: 'Get well soon',
      },
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ status: 'approved', decisionNote: 'Get well soon' });
    expect(
      (await api('POST', `/attendance/leave-requests/${first}/reject`, office, {})).statusCode,
    ).toBe(409);

    const told = await t.db.notification.findFirstOrThrow({
      where: { userId: parent.id, type: 'attendance.leave.approved' },
    });
    expect(told.title).toBe('Leave for Asha approved');
    // The class teacher's "new request" alert is cleared.
    const pending = await t.db.notification.findFirstOrThrow({
      where: { userId: classTeacher.id, dedupeKey: `attendance.leave:${first}` },
    });
    expect(pending.readAt).not.toBeNull();

    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'attendance.leave.approve', entityId: first },
    });
    expect(JSON.stringify(audit)).not.toContain('Get well');

    // Tomorrow is a future date (no sheet yet); check the leave flag through the repo-backed
    // sheet for today with a same-day request instead.
    const today = await ask(TODAY, TODAY);
    expect(today.statusCode, today.body).toBe(201);
    await api('POST', `/attendance/leave-requests/${today.json().id}/approve`, office, {});
    const sheet = (await api('GET', `/attendance/sections/${sectionId}/${TODAY}`, office)).json();
    const row = (id: string) => sheet.rows.find((r: { studentId: string }) => r.studentId === id);
    expect(row(asha).onLeave).toBe(true);
    expect(row(bilal).onLeave).toBe(false);
  });

  it('the parent sees their requests and can withdraw one still waiting', async () => {
    const later = await ask(addDays(TODAY, 10), addDays(TODAY, 10));
    expect(later.statusCode).toBe(201);
    const list = (
      await api('GET', `/attendance/leave-requests/mine?studentId=${asha}`, parent.token)
    ).json();
    expect(list.data.map((r: { status: string }) => r.status)).toEqual([
      'pending',
      'approved',
      'approved',
    ]);
    const w = await api(
      'POST',
      `/attendance/leave-requests/${later.json().id}/withdraw`,
      parent.token,
    );
    expect(w.statusCode, w.body).toBe(200);
    expect(w.json().status).toBe('withdrawn');
    expect(
      (await api('POST', `/attendance/leave-requests/${first}/withdraw`, parent.token)).statusCode,
    ).toBe(409);
    expect(
      (await api('GET', `/attendance/leave-requests/mine?studentId=${bilal}`, parent.token))
        .statusCode,
    ).toBe(404);
  });

  it('rejecting tells the parent; the days are free to ask again', async () => {
    const r = await ask(addDays(TODAY, 20), addDays(TODAY, 21));
    const res = await api('POST', `/attendance/leave-requests/${r.json().id}/reject`, office);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe('rejected');
    const told = await t.db.notification.findFirstOrThrow({
      where: { userId: parent.id, type: 'attendance.leave.rejected' },
    });
    expect(told.title).toBe('Leave for Asha was not approved');
    expect((await ask(addDays(TODAY, 20), addDays(TODAY, 20))).statusCode).toBe(201);
  });

  it('no absence alert for a child on approved leave', async () => {
    await t.db.featureFlag.update({
      where: { schoolId_key: { schoolId: t.schoolId, key: 'attendance.absence-alerts' } },
      data: { enabled: true },
    });
    await t.ctx.registry.reload();
    const res = await api('PUT', `/attendance/sections/${sectionId}/${TODAY}`, office, {
      records: [
        { studentId: asha, status: 'absent' },
        { studentId: bilal, status: 'present' },
      ],
    });
    expect(res.statusCode, res.body).toBe(200);
    while ((await t.ctx.events.dispatchOnce()) > 0);
    expect(
      await t.db.notification.count({ where: { userId: parent.id, type: 'attendance.absent' } }),
    ).toBe(0);
    await t.db.featureFlag.update({
      where: { schoolId_key: { schoolId: t.schoolId, key: 'attendance.absence-alerts' } },
      data: { enabled: false },
    });
    await t.ctx.registry.reload();
  });
});
