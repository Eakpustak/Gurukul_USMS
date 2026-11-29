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

/** Events module, slice 1 (docs/modules/events.md). */
let t: TestApp;
let admin: string;
let office: string;
let teacher: string;
let parent: string;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();

const api = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

const ptm = {
  title: 'Parent–teacher meeting',
  category: 'ptm',
  startDate: addDays(TODAY, 3),
  startTime: '09:30',
  endTime: '12:00',
  location: 'Main hall',
  description: 'Bring the report diary.',
};

beforeAll(async () => {
  t = await createTestApp();
  await setModule(t, 'events', true);
  await resetSchoolData(t.db);
  await t.db.schoolEvent.deleteMany();
  await allowParentPasswords(t);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
  parent = (await login(t.app, (await createUser(t.db, 'parent')).email)).token;

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', admin, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 200),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  const hol = await api('POST', `/academic-years/${year.json().id}/holidays`, admin, {
    title: 'Founders Day',
    startDate: addDays(TODAY, 5),
    type: 'other',
  });
  expect(hol.statusCode, hol.body).toBe(201);
});
afterAll(async () => {
  await t.db.schoolEvent.deleteMany();
  await resetSchoolData(t.db);
  await t.close();
});

describe('events', () => {
  let ptmId: string;

  it('the office adds an event; it is audited without the description', async () => {
    const res = await api('POST', '/events', office, ptm);
    expect(res.statusCode, res.body).toBe(201);
    const e = res.json();
    expect(e).toMatchObject({
      title: ptm.title,
      category: 'ptm',
      audience: 'everyone',
      startDate: ptm.startDate,
      endDate: ptm.startDate, // one-day by default
      startTime: '09:30',
      endTime: '12:00',
    });
    ptmId = e.id;
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'events.event.create', entityId: ptmId },
    });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit)).not.toContain('report diary');
  });

  it('refuses bad dates and times', async () => {
    const bad = [
      { ...ptm, endDate: addDays(TODAY, 1) }, // ends before it starts
      { ...ptm, endDate: addDays(ptm.startDate, 31) }, // 32 days
      { ...ptm, startTime: null, endTime: '10:00' }, // end without start
      { ...ptm, endTime: '09:00' }, // ends before it starts (same day)
      { ...ptm, title: 'Hi' },
    ];
    for (const body of bad)
      expect((await api('POST', '/events', office, body)).statusCode).toBe(400);
  });

  it('lists events with holidays; staff see staff-only events, parents do not', async () => {
    const staffOnly = await api('POST', '/events', office, {
      title: 'Staff meeting',
      category: 'meeting',
      audience: 'staff',
      startDate: addDays(TODAY, 1),
    });
    expect(staffOnly.statusCode, staffOnly.body).toBe(201);
    await api('POST', '/events', office, {
      title: 'Annual trip',
      category: 'trip',
      startDate: addDays(TODAY, 60),
      endDate: addDays(TODAY, 62),
    });

    const staff = (await api('GET', '/events', teacher)).json();
    expect(staff).toMatchObject({ from: TODAY, to: addDays(TODAY, 30), canManage: false });
    expect(staff.events.map((e: { title: string }) => e.title)).toEqual([
      'Staff meeting',
      'Parent–teacher meeting',
    ]);
    expect(staff.holidays).toEqual([
      expect.objectContaining({ title: 'Founders Day', startDate: addDays(TODAY, 5) }),
    ]);

    const fam = await api('GET', '/events', parent);
    expect(fam.statusCode, fam.body).toBe(200);
    expect(fam.json().events.map((e: { title: string }) => e.title)).toEqual([
      'Parent–teacher meeting',
    ]);
    expect(fam.json().holidays).toHaveLength(1);
    expect((await api('GET', `/events/${staffOnly.json().id}`, parent)).statusCode).toBe(404);
    expect((await api('GET', `/events/${staffOnly.json().id}`, teacher)).statusCode).toBe(200);

    // A multi-day event shows in a range that only covers its middle.
    const mid = addDays(TODAY, 61);
    const trip = (await api('GET', `/events?from=${mid}&to=${mid}`, office)).json();
    expect(trip.events.map((e: { title: string }) => e.title)).toEqual(['Annual trip']);
    expect(trip.canManage).toBe(true);
    expect(
      (await api('GET', `/events?from=${TODAY}&to=${addDays(TODAY, 100)}`, office)).statusCode,
    ).toBe(400);
  });

  it('the office changes and removes events; others cannot', async () => {
    const put = await api('PUT', `/events/${ptmId}`, office, { ...ptm, location: 'Room 12' });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json().location).toBe('Room 12');
    expect((await api('POST', '/events', teacher, ptm)).statusCode).toBe(403);
    expect((await api('PUT', `/events/${ptmId}`, parent, ptm)).statusCode).toBe(403);
    expect((await api('DELETE', `/events/${ptmId}`, teacher)).statusCode).toBe(403);
    expect((await api('DELETE', `/events/${ptmId}`, office)).statusCode).toBe(200);
    expect((await api('GET', `/events/${ptmId}`, office)).statusCode).toBe(404);
  });

  it('is off with the module', async () => {
    await setModule(t, 'events', false);
    expect((await api('GET', '/events', teacher)).statusCode).toBe(403);
    await setModule(t, 'events', true);
  });
});
