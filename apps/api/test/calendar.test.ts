import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  type TestApp,
} from './helpers.js';
import { schoolDay, schoolDays } from '../src/modules/core-settings/index.js';

let t: TestApp;
let admin: string;
let office: string;
let teacher: string;
let yearId: string;

const api = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
  yearId = (
    await api('POST', '/academic-years', admin, {
      label: '2026-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    })
  ).json().id;
});
afterAll(() => t.close());

describe('school calendar', () => {
  it('a new year is open Monday–Saturday', async () => {
    const res = await api('GET', `/academic-years/${yearId}/calendar`, teacher);
    expect(res.statusCode, res.body).toBe(200);
    const c = res.json();
    expect(c.week).toEqual({ weeklyOff: [0], offSaturdays: [] });
    expect(c.summary).toEqual({ schoolDays: 313, holidayDays: 0 }); // 365 days − 52 Sundays
  });

  it('teachers can read it but not change it', async () => {
    const res = await api('PUT', `/academic-years/${yearId}/week`, teacher, {
      weeklyOff: [0],
      offSaturdays: [],
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().required).toBe('settings:calendar:manage');
  });

  it('2nd and 4th Saturdays off', async () => {
    const res = await api('PUT', `/academic-years/${yearId}/week`, office, {
      weeklyOff: [0],
      offSaturdays: [4, 2],
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().week).toEqual({ weeklyOff: [0], offSaturdays: [2, 4] });
    expect(res.json().summary.schoolDays).toBe(313 - 24);
    const bad = await api('PUT', `/academic-years/${yearId}/week`, office, {
      weeklyOff: [0, 6],
      offSaturdays: [2],
    });
    expect(bad.statusCode).toBe(400);
  });

  it('terms must sit inside the year and not overlap', async () => {
    const overlap = await api('PUT', `/academic-years/${yearId}/terms`, office, {
      terms: [
        { name: 'Term 1', startDate: '2026-04-01', endDate: '2026-09-30' },
        { name: 'Term 2', startDate: '2026-09-30', endDate: '2027-03-31' },
      ],
    });
    expect(overlap.statusCode).toBe(409);
    expect(overlap.json().detail).toBe('Term 2 overlaps Term 1.');
    const outside = await api('PUT', `/academic-years/${yearId}/terms`, office, {
      terms: [{ name: 'Term 1', startDate: '2026-03-01', endDate: '2026-09-30' }],
    });
    expect(outside.json().detail).toContain('must fall within 2026-27');
    const ok = await api('PUT', `/academic-years/${yearId}/terms`, office, {
      terms: [
        { name: 'Term 2', startDate: '2026-10-01', endDate: '2027-03-31' },
        { name: 'Term 1', startDate: '2026-04-01', endDate: '2026-09-30' },
      ],
    });
    expect(ok.json().terms.map((x: { name: string }) => x.name)).toEqual(['Term 1', 'Term 2']);
  });

  it('holidays: a range counts only the days it closes the school', async () => {
    // Sat 17 → Sun 25 Oct 2026: 9 days, minus 2 Sundays and the 4th Saturday (24th) = 6.
    const res = await api('POST', `/academic-years/${yearId}/holidays`, office, {
      title: 'Puja vacation',
      startDate: '2026-10-17',
      endDate: '2026-10-25',
      type: 'vacation',
    });
    expect(res.statusCode, res.body).toBe(201);
    const c = res.json();
    expect(c.holidays[0]).toMatchObject({ title: 'Puja vacation', schoolDaysOff: 6 });
    expect(c.summary).toEqual({ schoolDays: 313 - 24 - 6, holidayDays: 6 });

    const dup = await api('POST', `/academic-years/${yearId}/holidays`, office, {
      title: 'puja vacation',
      startDate: '2026-10-17',
    });
    expect(dup.statusCode).toBe(409);
    const outside = await api('POST', `/academic-years/${yearId}/holidays`, office, {
      title: 'Summer',
      startDate: '2027-05-01',
    });
    expect(outside.statusCode).toBe(409);
  });

  it('adds the fixed national holidays once', async () => {
    const res = await api('POST', `/academic-years/${yearId}/holidays/national`, office);
    const names = res
      .json()
      .holidays.map((h: { title: string; startDate: string }) => `${h.startDate} ${h.title}`);
    expect(names).toEqual([
      '2026-08-15 Independence Day',
      '2026-10-02 Gandhi Jayanti',
      '2026-10-17 Puja vacation',
      '2027-01-26 Republic Day',
    ]);
    const again = await api('POST', `/academic-years/${yearId}/holidays/national`, office);
    expect(again.json().holidays).toHaveLength(4);
  });

  it('edit and remove a holiday, all audited', async () => {
    const c = (await api('GET', `/academic-years/${yearId}/calendar`, office)).json();
    const puja = c.holidays.find((h: { title: string }) => h.title === 'Puja vacation');
    const moved = await api('PATCH', `/holidays/${puja.id}`, office, {
      title: 'Puja vacation',
      startDate: '2026-10-19',
      endDate: '2026-10-23',
      type: 'vacation',
    });
    expect(moved.statusCode, moved.body).toBe(200);
    expect((await api('DELETE', `/holidays/${puja.id}`, office)).json().holidays).toHaveLength(3);
    const actions = (
      await t.db.auditLog.findMany({
        where: { action: { startsWith: 'settings.' } },
        select: { action: true },
      })
    ).map((a) => a.action);
    for (const a of [
      'settings.calendar.week',
      'settings.calendar.terms',
      'settings.holiday.create',
      'settings.holiday.national',
      'settings.holiday.update',
      'settings.holiday.delete',
    ])
      expect(actions).toContain(a);
  });

  it('a year cannot be re-dated out from under its terms and holidays', async () => {
    const res = await api('PATCH', `/academic-years/${yearId}`, admin, { endDate: '2026-12-31' });
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toBe(
      '1 term and 1 holiday would fall outside these dates. Move or remove them first.',
    );
  });

  it('public API: is the school open, and which days in a range', async () => {
    expect(await schoolDay(t.db, '2026-08-15')).toEqual({
      open: false,
      reason: { kind: 'holiday', title: 'Independence Day' },
    });
    expect(await schoolDay(t.db, '2026-11-14')).toEqual({
      open: false,
      reason: { kind: 'weekly' },
    }); // 2nd Sat
    expect(await schoolDay(t.db, '2026-11-16')).toEqual({ open: true });
    expect(await schoolDay(t.db, '2025-11-16')).toEqual({
      open: false,
      reason: { kind: 'no-year' },
    });
    // Mon 28 Sep → Sun 4 Oct 2026, Gandhi Jayanti on Fri 2 Oct, Sat 3 Oct is the 1st Saturday (open).
    expect(await schoolDays(t.db, '2026-09-28', '2026-10-04')).toEqual([
      '2026-09-28',
      '2026-09-29',
      '2026-09-30',
      '2026-10-01',
      '2026-10-03',
    ]);
  });
});
