import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SAMPLE_BELL_SCHEDULE, todayIst, weekdaysLabel } from '@usms/shared';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Timetable slice 1: bell schedules (timetable.md §13 (1)). */
let t: TestApp;
let admin: string;
let office: string;
let principal: string;
let teacher: string;
let acc: string;
let regular: string;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const api = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1/timetable${url}`, headers: bearer(token), payload });

type Period = { id?: string; name: string; kind: 'period' | 'break'; start: string; end: string };
type Plan = { id?: string; weekdays: number[]; periods: Period[] };
const p = (name: string, start: string, end: string, kind: Period['kind'] = 'period'): Period => ({
  name,
  kind,
  start,
  end,
});
const primary = (over: object = {}) => ({
  name: 'Primary',
  classNames: ['1', '2'],
  plans: [
    {
      weekdays: [1, 2, 3, 4, 5],
      periods: [
        p('P1', '08:00', '08:35'),
        p('Recess', '08:35', '08:50', 'break'),
        p('P2', '08:50', '09:25'),
      ],
    },
  ],
  ...over,
});
const errPath = (body: string) => JSON.stringify(JSON.parse(body).errors ?? []);
/** Audit rows of this file only (other suites leave theirs behind). */
const startedAt = new Date();
const audits = (action: string) =>
  t.db.auditLog.count({ where: { action, at: { gte: startedAt } } });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'staff', 'timetable']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  const start = addDays(TODAY, -30);
  const y = Number(start.slice(0, 4));
  await t.app.inject({
    method: 'POST',
    url: '/api/v1/academic-years',
    headers: bearer(admin),
    payload: {
      label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
      startDate: start,
      endDate: addDays(start, 360),
      makeCurrent: true,
    },
  });
  await t.app.inject({
    method: 'POST',
    url: '/api/v1/academics/classes/quick-setup',
    headers: bearer(admin),
    payload: {
      classes: ['Nursery', '1', '2', '6', '7'].map((name) => ({ name, sections: ['A'] })),
    },
  });
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('timetable: bell schedules', () => {
  it('teachers read, office and principal change, accountants see nothing', async () => {
    const res = await api('GET', '/bell-schedules', teacher);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ data: [], canManage: false });
    expect(res.json().classNames).toEqual(expect.arrayContaining(['Nursery', '1', '2', '6', '7']));
    expect((await api('GET', '/bell-schedules', office)).json().canManage).toBe(true);
    expect((await api('GET', '/bell-schedules', acc)).statusCode).toBe(403);
    expect((await api('POST', '/bell-schedules', teacher, SAMPLE_BELL_SCHEDULE)).statusCode).toBe(
      403,
    );
  });

  it('the sample is valid; the first schedule is the default; days come from the plans', async () => {
    const res = await api('POST', '/bell-schedules', office, {
      ...SAMPLE_BELL_SCHEDULE,
      isDefault: false,
    });
    expect(res.statusCode, res.body).toBe(201);
    const s = res.json();
    regular = s.id;
    expect(s).toMatchObject({ name: 'Regular', isDefault: true, days: [1, 2, 3, 4, 5, 6] });
    expect(s.plans.map((x: Plan) => weekdaysLabel(x.weekdays))).toEqual(['Mon–Fri', 'Sat']);
    expect(s.plans[0].periods).toHaveLength(11);
    expect(s.plans[0].periods[1]).toMatchObject({
      id: expect.any(String),
      name: 'Period 1',
      kind: 'period',
      start: '08:05',
      end: '08:45',
    });
    expect(await audits('timetable.bell.create')).toBe(1);
  });

  it('refuses bad days and periods, naming the row', async () => {
    const bad = async (plans: Plan[], path: string) => {
      const res = await api('POST', '/bell-schedules', office, primary({ plans }));
      expect(res.statusCode, res.body).toBe(400);
      expect(errPath(res.body)).toContain(path);
    };
    const ok = [p('P1', '08:00', '08:40')];
    await bad([], 'plans');
    await bad(
      [
        { weekdays: [1, 2], periods: ok },
        { weekdays: [2, 3], periods: ok },
      ],
      'plans.1.weekdays',
    );
    await bad(
      [{ weekdays: [1], periods: [p('Lunch', '12:00', '12:30', 'break')] }],
      'plans.0.periods',
    );
    await bad([{ weekdays: [1], periods: [p('P1', '08:40', '08:40')] }], 'plans.0.periods.0.end');
    await bad(
      [{ weekdays: [1], periods: [p('P1', '08:00', '08:40'), p('P2', '08:30', '09:10')] }],
      'plans.0.periods.1.start',
    );
    await bad(
      [{ weekdays: [1], periods: [p('P1', '08:00', '08:40'), p('p1', '08:40', '09:20')] }],
      'plans.0.periods.1.name',
    );
    await bad([{ weekdays: [1], periods: [p('P1', '8:00', '08:40')] }], 'plans.0.periods.0.start');
    await bad([{ weekdays: [8], periods: ok }], 'plans.0.weekdays');
  });

  it('a class in one schedule only; names unique in any case', async () => {
    const res = await api('POST', '/bell-schedules', office, primary());
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      isDefault: false,
      classNames: ['1', '2'],
      days: [1, 2, 3, 4, 5],
    });
    const again = await api(
      'POST',
      '/bell-schedules',
      office,
      primary({ name: 'Junior', classNames: ['2'] }),
    );
    expect(again.statusCode).toBe(400);
    expect(again.json().errors[0]).toMatchObject({ path: 'classNames' });
    expect(again.json().errors[0].message).toMatch(/Class 2 already uses Primary/);
    const dup = await api(
      'POST',
      '/bell-schedules',
      office,
      primary({ name: 'PRIMARY', classNames: [] }),
    );
    expect(dup.statusCode).toBe(400);
    expect(dup.json().errors[0].path).toBe('name');
  });

  it('editing keeps period ids, adds and drops the rest; the same again is a no-op', async () => {
    const list = (await api('GET', '/bell-schedules', office)).json().data as Array<{
      id: string;
      name: string;
      plans: Plan[];
    }>;
    expect(list.map((s) => s.name)).toEqual(['Regular', 'Primary']);
    const prim = list[1]!;
    const [p1, recess, p2] = prim.plans[0]!.periods;
    // P1 runs longer, P2 goes, P3 is new; Saturday half day added.
    const body = primary({
      plans: [
        {
          id: prim.plans[0]!.id,
          weekdays: [1, 2, 3, 4, 5],
          periods: [
            { ...p1, end: '08:40' },
            { ...recess, start: '08:40', end: '08:55' },
            p('P3', '08:55', '09:30'),
          ],
        },
        { weekdays: [6], periods: [p('P1', '08:00', '08:35')] },
      ],
    });
    const res = await api('PUT', `/bell-schedules/${prim.id}`, office, body);
    expect(res.statusCode, res.body).toBe(200);
    const s = res.json();
    expect(s.days).toEqual([1, 2, 3, 4, 5, 6]);
    expect(s.plans[0].id).toBe(prim.plans[0]!.id);
    expect(s.plans[0].periods.map((x: Period) => [x.id === p1!.id, x.name, x.end])).toEqual([
      [true, 'P1', '08:40'],
      [false, 'Recess', '08:55'],
      [false, 'P3', '09:30'],
    ]);
    expect(s.plans[0].periods[1].id).toBe(recess!.id);
    expect(await t.db.ttPeriod.count({ where: { id: p2!.id } })).toBe(0);
    const before = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'timetable.bell.update', entityId: prim.id },
    });
    expect(before.before).toMatchObject({
      plans: [{ periods: [{ end: '08:35' }, {}, { name: 'P2' }] }],
    });

    const n = await audits('timetable.bell.update');
    const same = await api('PUT', `/bell-schedules/${prim.id}`, office, {
      ...body,
      plans: s.plans,
    });
    expect(same.statusCode, same.body).toBe(200);
    expect(await audits('timetable.bell.update')).toBe(n);
  });

  /** An id that surely isn't `id`: its last digit changed (setting it to '0' was a no-op 1 time in 16). */
  const otherId = (id: string) => id.slice(0, -1) + (id.endsWith('0') ? '1' : '0');

  it('ids of another schedule are refused', async () => {
    const reg = (await api('GET', '/bell-schedules', office)).json().data[0];
    const prim = (await api('GET', '/bell-schedules', office)).json().data[1];
    const res = await api('PUT', `/bell-schedules/${prim.id}`, office, {
      ...primary(),
      plans: [{ weekdays: [1], periods: [{ ...reg.plans[0].periods[1] }] }],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0].path).toBe('plans.0.periods.0.id');
    expect(
      (await api('PUT', `/bell-schedules/${otherId(regular)}`, office, primary())).statusCode,
    ).toBe(404);
  });

  it('the default moves but never disappears', async () => {
    const prim = (await api('GET', '/bell-schedules', office)).json().data[1];
    const off = await api('PUT', `/bell-schedules/${regular}`, principal, {
      ...SAMPLE_BELL_SCHEDULE,
      isDefault: false,
    });
    expect(off.statusCode).toBe(400);
    expect(off.json().errors[0].path).toBe('isDefault');
    const del = await api('DELETE', `/bell-schedules/${regular}`, principal);
    expect(del.statusCode).toBe(409);

    const move = await api('PUT', `/bell-schedules/${prim.id}`, principal, {
      name: prim.name,
      classNames: prim.classNames,
      isDefault: true,
      plans: prim.plans,
    });
    expect(move.statusCode, move.body).toBe(200);
    const list = (await api('GET', '/bell-schedules', office)).json().data;
    expect(list.map((s: { name: string; isDefault: boolean }) => [s.name, s.isDefault])).toEqual([
      ['Primary', true],
      ['Regular', false],
    ]);
    expect((await api('DELETE', `/bell-schedules/${regular}`, office)).statusCode).toBe(200);
    expect(await audits('timetable.bell.delete')).toBe(1);
    // Removing it removed its plans and periods too.
    expect(await t.db.ttDayPlan.count({ where: { scheduleId: regular } })).toBe(0);
  });

  it('switched off → MODULE_DISABLED; schedules kept', async () => {
    await setModule(t, 'timetable', false);
    const off = await api('GET', '/bell-schedules', office);
    expect(off.statusCode).toBe(403);
    expect(off.json().code).toBe('MODULE_DISABLED');
    expect(await t.db.ttBellSchedule.count()).toBe(1);
    await setModule(t, 'timetable', true);
  });
});
