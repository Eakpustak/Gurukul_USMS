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

/** Staff attendance (docs/modules/staff-attendance.md, rules §13): office marks, leave fills in. */
let t: TestApp;
const SINCE = new Date();
let admin: string;
let office: string;
let principal: string;
let accountant: string;
let yearId: string;
const staff: Record<string, string> = {};
const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** The two most recent school days before today (filled in beforeAll). */
let DAY1 = '';
let DAY2 = '';
const api = (method: 'GET' | 'PUT' | 'POST', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['staff', 'leave', 'staff-attendance']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staffLeave.deleteMany();
  await t.db.staffLeaveType.deleteMany();
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  const start = addDays(TODAY, -60);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 300),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  yearId = year.json().id;
  // Staff made by earlier test files aren't part of this register.
  await t.db.staff.updateMany({ where: { status: 'active' }, data: { status: 'left' } });
  for (const name of ['Meena', 'Ravi', 'Asha']) {
    const s = await api('POST', '/staff', admin, {
      firstName: name,
      gender: 'female',
      designation: 'TGT',
    });
    expect(s.statusCode, s.body).toBe(201);
    staff[name] = s.json().id;
  }
  for (let d = addDays(TODAY, -1); !DAY2; d = addDays(d, -1)) {
    const r = (await api('GET', `/staff-attendance/day?date=${d}`, office)).json();
    if (r.closed) continue;
    if (!DAY1) DAY1 = d;
    else DAY2 = d;
  }
  // Ravi on approved leave all of DAY2; Asha half of DAY1.
  const type = await t.db.staffLeaveType.create({
    data: { schoolId: t.schoolId, name: 'Casual', daysPerYear: 12 },
  });
  const leave = (staffId: string, date: string, halfDay: 'first' | null) =>
    t.db.staffLeave.create({
      data: {
        schoolId: t.schoolId,
        academicYearId: yearId,
        staffId,
        typeId: type.id,
        fromDate: new Date(`${date}T00:00:00Z`),
        toDate: new Date(`${date}T00:00:00Z`),
        halfDay,
        halves: halfDay ? 1 : 2,
        status: 'approved',
        decidedAt: new Date(),
      },
    });
  await leave(staff.Ravi!, DAY2, null);
  await leave(staff.Asha!, DAY1, 'first');
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('staff attendance — the day register', () => {
  it('shows active staff with leave filled in; only principal and office see it', async () => {
    const r = await api('GET', `/staff-attendance/day?date=${DAY2}`, office);
    expect(r.statusCode, r.body).toBe(200);
    const day = r.json();
    expect(day).toMatchObject({ closed: null, canMark: true, markedBy: null });
    expect(day.rows.map((x: { staff: { name: string } }) => x.staff.name).sort()).toEqual([
      'Asha',
      'Meena',
      'Ravi',
    ]);
    const ravi = day.rows.find((x: { staff: { id: string } }) => x.staff.id === staff.Ravi);
    expect(ravi).toMatchObject({ mark: null, leave: { type: 'Casual', halfDay: null } });
    expect((await api('GET', '/staff-attendance/day', principal)).statusCode).toBe(200);
    expect((await api('GET', '/staff-attendance/day', accountant)).statusCode).toBe(403);
  });

  it('the office marks a day; leave all day can’t be marked; corrections are audited', async () => {
    const bad = await api('PUT', '/staff-attendance/day', office, {
      date: DAY2,
      marks: [{ staffId: staff.Ravi, mark: 'present' }],
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.body).toContain('On leave all day');
    const saved = await api('PUT', '/staff-attendance/day', office, {
      date: DAY2,
      marks: [
        { staffId: staff.Meena, mark: 'late', note: 'Bus late' },
        { staffId: staff.Asha, mark: 'absent' },
      ],
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().markedBy).toBeTruthy();
    const fix = await api('PUT', '/staff-attendance/day', principal, {
      date: DAY2,
      marks: [{ staffId: staff.Asha, mark: 'present' }],
    });
    expect(fix.statusCode, fix.body).toBe(200);
    const rows = fix.json().rows as { staff: { id: string }; mark: string; note: string }[];
    expect(rows.find((x) => x.staff.id === staff.Asha)!.mark).toBe('present');
    expect(rows.find((x) => x.staff.id === staff.Meena)).toMatchObject({
      mark: 'late',
      note: 'Bus late',
    });
    const audits = await t.db.auditLog.findMany({
      where: { action: { startsWith: 'staff-attendance.day' }, at: { gte: SINCE } },
      orderBy: { at: 'asc' },
    });
    expect(audits.map((a) => a.action)).toEqual([
      'staff-attendance.day.mark',
      'staff-attendance.day.update',
    ]);
    expect(audits[1]!.before).toEqual({ [staff.Asha!]: 'absent' });
  });

  it('half-day leave can still be marked; no future days, closed days or left staff', async () => {
    const ok = await api('PUT', '/staff-attendance/day', office, {
      date: DAY1,
      marks: [
        { staffId: staff.Asha, mark: 'half_day' },
        { staffId: staff.Meena, mark: 'present' },
        { staffId: staff.Ravi, mark: 'present' },
      ],
    });
    expect(ok.statusCode, ok.body).toBe(200);
    const future = await api('PUT', '/staff-attendance/day', office, {
      date: addDays(TODAY, 1),
      marks: [{ staffId: staff.Meena, mark: 'present' }],
    });
    expect(future.statusCode).toBe(400);
    let closed = addDays(TODAY, -1);
    while (!(await api('GET', `/staff-attendance/day?date=${closed}`, office)).json().closed)
      closed = addDays(closed, -1);
    const shut = await api('PUT', '/staff-attendance/day', office, {
      date: closed,
      marks: [{ staffId: staff.Meena, mark: 'present' }],
    });
    expect(shut.statusCode).toBe(409);
    const g = await api('POST', '/staff', admin, {
      firstName: 'Gopal',
      gender: 'male',
      designation: 'PRT',
    });
    const gone = await t.db.staff.update({
      where: { id: g.json().id },
      data: { status: 'left' },
    });
    const left = await api('PUT', '/staff-attendance/day', office, {
      date: DAY1,
      marks: [{ staffId: gone.id, mark: 'present' }],
    });
    expect(left.statusCode).toBe(400);
  });
});

describe('staff attendance — the month', () => {
  it('counts per person with leave and days not marked; CSV', async () => {
    const month = DAY1.slice(0, 7);
    const r = await api('GET', `/staff-attendance/month?month=${month}`, principal);
    expect(r.statusCode, r.body).toBe(200);
    const m = r.json();
    const row = (id: string) => m.rows.find((x: { staff: { id: string } }) => x.staff.id === id);
    const inMonth = (d: string) => d.startsWith(month);
    const marked = [DAY1, DAY2].filter(inMonth).length;
    expect(m.schoolDays).toBeGreaterThanOrEqual(marked);
    if (inMonth(DAY2)) {
      expect(row(staff.Meena!)).toMatchObject({ late: 1 });
      expect(row(staff.Ravi!).leave).toBeGreaterThanOrEqual(1);
    }
    expect(row(staff.Asha!)).toMatchObject({ halfDay: 1, leave: inMonth(DAY1) ? 0.5 : 0 });
    // Ravi's all-day leave isn't "not marked"; every other unmarked school day is.
    const ravi = row(staff.Ravi!);
    expect(ravi.notMarked).toBe(m.schoolDays - ravi.present - (inMonth(DAY2) ? 1 : 0));
    const csv = await api('GET', `/staff-attendance/month.csv?month=${month}`, office);
    expect(csv.statusCode).toBe(200);
    expect(csv.body.split('\r\n')[0]).toBe(
      'Staff,Designation,Present,Late,Half day,Absent,Leave,Not marked',
    );
  });
});
