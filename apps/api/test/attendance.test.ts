import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import { provisionSchool } from '../src/provision.js';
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

/** Attendance slice 1 (docs/modules/attendance.md). Dates are relative to today (IST). */
let t: TestApp;
let admin: string;
let office: string;
let principal: string;
let teacher: string;
let otherTeacher: string;
let yearId: string;
let secA: string;
let secB: string;
const kids: Record<string, string> = {};

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();
const YESTERDAY = addDays(TODAY, -1);
const TOMORROW = addDays(TODAY, 1);

const api = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const sheetUrl = (section: string, date: string) => `/attendance/sections/${section}/${date}`;
const allPresent = (ids: string[]) => ids.map((studentId) => ({ studentId, status: 'present' }));

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'attendance']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staff.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  const tUser = await createUser(t.db, 'teacher');
  teacher = (await login(t.app, tUser.email)).token;
  otherTeacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;

  // A year around today with no weekly offs, so the suite passes on any day of the week.
  const start = addDays(TODAY, -200);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 100),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  yearId = year.json().id;
  await api('PUT', `/academic-years/${yearId}/week`, admin, { weeklyOff: [], offSaturdays: [] });
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '6', sections: ['A', 'B'] }],
  });
  const c6 = (await api('GET', '/academics/classes', admin)).json().data[0];
  secA = c6.sections[0].id;
  secB = c6.sections[1].id;

  for (const [name, sectionId, rollNo] of [
    ['Asha', secA, 2],
    ['Bilal', secA, 1],
    ['Chitra', secA, 3],
    ['Dev', secB, 1],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      student: { firstName: name, gender: 'female', dob: '2015-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone: '9000033333', relation: 'mother' }],
      enrollment: { sectionId, rollNo },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
  }

  // The teacher is class teacher of 6-A only.
  const staff = (
    await api('POST', '/staff', admin, { firstName: 'Meena', gender: 'female', designation: 'TGT' })
  ).json();
  await t.db.staff.update({ where: { id: staff.id }, data: { userId: tUser.id } });
  await api('PUT', `/staff/${staff.id}/class-teacher`, admin, { sectionIds: [secA] });
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

const sectionA = () => [kids.Bilal!, kids.Asha!, kids.Chitra!];

describe('attendance — day view', () => {
  it('lists sections with roster sizes, unmarked, for office staff', async () => {
    const res = await api('GET', `/attendance/day?date=${TODAY}`, office);
    expect(res.statusCode, res.body).toBe(200);
    const day = res.json();
    expect(day).toMatchObject({ date: TODAY, today: TODAY, open: true, closed: null });
    expect(
      day.sections.map((s: { sectionName: string; students: number }) => [
        s.sectionName,
        s.students,
      ]),
    ).toEqual([
      ['A', 3],
      ['B', 1],
    ]);
    expect(day.sections.every((s: { marked: unknown }) => s.marked === null)).toBe(true);
  });

  it('a teacher only sees their own section', async () => {
    const day = (await api('GET', '/attendance/day', teacher)).json();
    expect(day.sections.map((s: { sectionId: string }) => s.sectionId)).toEqual([secA]);
    expect((await api('GET', '/attendance/day', otherTeacher)).json().sections).toEqual([]);
  });

  it('explains closed days and future dates', async () => {
    const future = (await api('GET', `/attendance/day?date=${TOMORROW}`, office)).json();
    expect(future).toMatchObject({ open: false, closed: { kind: 'future' } });
    const outside = (await api('GET', '/attendance/day?date=1999-06-01', office)).json();
    expect(outside).toMatchObject({ open: false, closed: { kind: 'no-year' }, sections: [] });
  });
});

describe('attendance — marking today', () => {
  it('shows the roster by roll no., unmarked and editable for the class teacher', async () => {
    const res = await api('GET', sheetUrl(secA, TODAY), teacher);
    expect(res.statusCode, res.body).toBe(200);
    const sheet = res.json();
    expect(sheet.rows.map((r: { name: string }) => r.name)).toEqual(['Bilal', 'Asha', 'Chitra']);
    expect(sheet).toMatchObject({ canEdit: true, needsReason: false, marked: null, open: true });
    expect(sheet.rows.every((r: { status: unknown }) => r.status === null)).toBe(true);
  });

  it('"all present" with one absentee saves in one request, audited and evented', async () => {
    const records = allPresent(sectionA()).map((r) =>
      r.studentId === kids.Asha ? { ...r, status: 'absent', note: 'Fever' } : r,
    );
    const res = await api('PUT', sheetUrl(secA, TODAY), teacher, { records });
    expect(res.statusCode, res.body).toBe(200);
    const sheet = res.json();
    expect(sheet.marked.counts).toEqual({ present: 2, absent: 1, late: 0, half_day: 0, leave: 0 });
    expect(sheet.rows.find((r: { name: string }) => r.name === 'Asha')).toMatchObject({
      status: 'absent',
      note: 'Fever',
    });

    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'attendance.mark' },
      orderBy: { at: 'desc' },
    });
    expect(audit.after).toMatchObject({ sectionId: secA, date: TODAY, notesChanged: 1 });
    // No names or note text in the audit trail.
    expect(JSON.stringify(audit.after)).not.toMatch(/Asha|Fever/);

    const event = await t.db.eventOutbox.findFirstOrThrow({
      where: { type: 'attendance.marked' },
      orderBy: { createdAt: 'desc' },
    });
    expect(event.payload).toMatchObject({
      sectionId: secA,
      absentStudentIds: [kids.Asha],
      amended: false,
    });

    const day = (await api('GET', `/attendance/day?date=${TODAY}`, office)).json();
    expect(day.sections[0].marked.counts.absent).toBe(1);
  });

  it('can be changed again the same day without a reason', async () => {
    const res = await api('PUT', sheetUrl(secA, TODAY), teacher, {
      records: allPresent(sectionA()).map((r) =>
        r.studentId === kids.Asha ? { ...r, status: 'late' } : r,
      ),
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().marked.counts).toMatchObject({ present: 2, late: 1, absent: 0 });
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'attendance.update' },
      orderBy: { at: 'desc' },
    });
    expect(audit.after).toMatchObject({
      changes: [{ studentId: kids.Asha, from: 'absent', to: 'late' }],
    });
  });

  it('every rostered student exactly once', async () => {
    const missing = await api('PUT', sheetUrl(secA, TODAY), teacher, {
      records: allPresent([kids.Bilal!, kids.Asha!]),
    });
    expect(missing.statusCode).toBe(400);
    const twice = await api('PUT', sheetUrl(secA, TODAY), teacher, {
      records: allPresent([...sectionA(), kids.Bilal!]),
    });
    expect(twice.statusCode).toBe(400);
    const stranger = await api('PUT', sheetUrl(secA, TODAY), teacher, {
      records: allPresent([...sectionA(), kids.Dev!]),
    });
    expect(stranger.statusCode).toBe(400);
  });

  it("teachers can't touch other sections; accountants can't mark", async () => {
    expect((await api('GET', sheetUrl(secB, TODAY), teacher)).statusCode).toBe(403);
    expect(
      (await api('PUT', sheetUrl(secB, TODAY), teacher, { records: allPresent([kids.Dev!]) }))
        .statusCode,
    ).toBe(403);
    expect(
      (await api('PUT', sheetUrl(secA, TODAY), otherTeacher, { records: allPresent(sectionA()) }))
        .statusCode,
    ).toBe(403);
    const accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
    expect((await api('GET', `/attendance/day`, accountant)).statusCode).toBe(403);
  });

  it('refuses future dates, closed days and unknown sections', async () => {
    const future = await api('PUT', sheetUrl(secA, TOMORROW), office, {
      records: allPresent(sectionA()),
    });
    expect(future.statusCode).toBe(409);
    await api('POST', `/academic-years/${yearId}/holidays`, admin, {
      title: 'Founders day',
      startDate: addDays(TODAY, -3),
      type: 'closure',
    });
    const holiday = await api('PUT', sheetUrl(secA, addDays(TODAY, -3)), office, {
      records: allPresent(sectionA()),
      reason: 'Back-filling',
    });
    expect(holiday.statusCode).toBe(409);
    expect(holiday.json().detail).toContain('Founders day');
    const unknown = await api(
      'GET',
      sheetUrl('01890000-0000-7000-8000-000000000000', TODAY),
      office,
    );
    expect(unknown.statusCode).toBe(404);
  });
});

describe('attendance — past days', () => {
  it('a teacher cannot change yesterday', async () => {
    const sheet = (await api('GET', sheetUrl(secA, YESTERDAY), teacher)).json();
    expect(sheet).toMatchObject({ canEdit: false, needsReason: false });
    const res = await api('PUT', sheetUrl(secA, YESTERDAY), teacher, {
      records: allPresent(sectionA()),
      reason: 'Forgot',
    });
    expect(res.statusCode).toBe(403);
  });

  it('office staff amend a past day only with a reason, audited as an amendment', async () => {
    expect((await api('GET', sheetUrl(secA, YESTERDAY), office)).json()).toMatchObject({
      canEdit: true,
      needsReason: true,
    });
    const noReason = await api('PUT', sheetUrl(secA, YESTERDAY), office, {
      records: allPresent(sectionA()),
    });
    expect(noReason.statusCode).toBe(400);
    const res = await api('PUT', sheetUrl(secA, YESTERDAY), office, {
      records: allPresent(sectionA()),
      reason: 'Register was filled on paper',
    });
    expect(res.statusCode, res.body).toBe(200);
    // Newest first: audit rows outlive resets, and other suites mark yesterday too.
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'attendance.mark', after: { path: ['date'], equals: YESTERDAY } },
      orderBy: { at: 'desc' },
    });
    expect(audit.after).toMatchObject({ reason: 'Register was filled on paper' });
    const again = await api('PUT', sheetUrl(secA, YESTERDAY), office, {
      records: allPresent(sectionA()).map((r) =>
        r.studentId === kids.Chitra ? { ...r, status: 'half_day' } : r,
      ),
      reason: 'Left at noon',
    });
    expect(again.statusCode, again.body).toBe(200);
    expect(
      await t.db.auditLog.count({ where: { action: 'attendance.amend' } }),
    ).toBeGreaterThanOrEqual(1);
  });

  it('the principal can amend past days but not take today', async () => {
    expect((await api('GET', sheetUrl(secA, TODAY), principal)).json().canEdit).toBe(false);
    expect((await api('GET', sheetUrl(secA, YESTERDAY), principal)).json().canEdit).toBe(true);
  });
});

describe('attendance — only the class teacher takes it (issue #34)', () => {
  it('a subject teacher sees the register but can neither mark it nor ask for corrections', async () => {
    const u = await createUser(t.db, 'teacher');
    const token = (await login(t.app, u.email)).token;
    const staff = (
      await api('POST', '/staff', admin, {
        firstName: 'Subject',
        gender: 'female',
        designation: 'TGT',
      })
    ).json();
    await t.db.staff.update({ where: { id: staff.id }, data: { userId: u.id } });
    const subject = (
      await api('POST', '/academics/subjects', admin, { name: 'Civics', code: 'CIV' })
    ).json();
    const classId = (await api('GET', '/academics/classes', admin)).json().data[0].id;
    await api('PUT', `/academics/classes/${classId}/subjects`, admin, {
      subjects: [{ subjectId: subject.id }],
    });
    const set = await api('PUT', `/staff/${staff.id}/subjects`, admin, {
      assignments: [{ sectionId: secA, subjectId: subject.id }],
    });
    expect(set.statusCode, set.body).toBe(200);

    const day = (await api('GET', '/attendance/day', token)).json();
    expect(day.sections).toEqual([expect.objectContaining({ sectionId: secA, canMark: false })]);
    expect((await api('GET', sheetUrl(secA, TODAY), token)).json()).toMatchObject({
      canEdit: false,
      canRequestCorrection: false,
    });
    const save = await api('PUT', sheetUrl(secA, TODAY), token, {
      records: allPresent(sectionA()),
    });
    expect(save.statusCode).toBe(403);
    const mine = (await api('GET', '/attendance/day', teacher)).json();
    expect(mine.sections[0].canMark).toBe(true);
    const all = (await api('GET', '/attendance/day', office)).json();
    expect(all.sections.every((s: { canMark: boolean }) => s.canMark)).toBe(true);
  });
});

describe('attendance — module toggle and tenancy', () => {
  it('is off → 403 MODULE_DISABLED', async () => {
    await setModule(t, 'attendance', false);
    try {
      const res = await api('GET', '/attendance/day', office);
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe('MODULE_DISABLED');
    } finally {
      await setModule(t, 'attendance', true);
    }
  });

  it("another school sees none of this school's attendance", async () => {
    const other = await provisionSchool(t.db, t.ctx.registry, { slug: 'att-other', name: 'Other' });
    for (const key of ['academics', 'students', 'attendance']) {
      await t.db.moduleState.update({
        where: { schoolId_key: { schoolId: other, key } },
        data: { enabled: true },
      });
    }
    await t.ctx.registry.reload();
    const otherAdmin = (
      await login(
        t.app,
        (await createUser(t.db, 'super_admin', other)).email,
        PASSWORD,
        'att-other',
      )
    ).token;
    expect((await api('GET', `/attendance/day?date=${TODAY}`, otherAdmin)).json().sections).toEqual(
      [],
    );
    expect((await api('GET', sheetUrl(secA, TODAY), otherAdmin)).statusCode).toBe(404);
  });
});
