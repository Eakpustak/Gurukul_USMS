import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import { smsOutbox } from '../src/modules/core-auth/index.js';
import { tenant } from '../src/platform/tenant.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Transport slice 2 (transport.md §13 (5)–(9)): students on a route and stop per year. */
let t: TestApp;
let admin: string;
let office: string;
let incharge: string;
let principal: string;
let accountant: string;
let teacher: string;
let thisYear: string;
let yearEnd: string;
let sectionA: string;
const kids = {} as Record<'riya' | 'kabir' | 'asha' | 'dev' | 'left', string>;
const north = { id: '', a: '', b: '' };
const south = { id: '', a: '' };

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT',
  url: string,
  token?: string,
  payload?: object,
) =>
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
// Only this file's entries: earlier files in the run leave theirs in the audit log.
const since = new Date();
const audits = (action: string) =>
  t.db.auditLog.findMany({ where: { action, at: { gte: since } }, orderBy: { at: 'asc' } });
const riders = (q = '', token = office) => ok(api('GET', `/transport/riders${q}`, token));

const admit = async (firstName: string, phone: string) =>
  (
    await ok(
      api('POST', '/students', admin, {
        admittedOn: addDays(TODAY, -60),
        student: { firstName, lastName: 'Test', gender: 'female', dob: '2014-05-02' },
        guardians: [{ name: `${firstName} Parent`, relation: 'mother', phone, isPrimary: true }],
        enrollment: { sectionId: sectionA },
      }),
      201,
    )
  ).id as string;

beforeAll(async () => {
  t = await createTestApp();
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  for (const m of ['academics', 'students', 'transport']) await setModule(t, m, true);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  incharge = (await login(t.app, (await createUser(t.db, 'transport_incharge')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'class_teacher')).email)).token;

  const start = addDays(TODAY, -100);
  yearEnd = addDays(start, 364);
  const y = Number(start.slice(0, 4));
  thisYear = (
    await ok(
      api('POST', '/academic-years', admin, {
        label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
        startDate: start,
        endDate: yearEnd,
        makeCurrent: true,
      }),
      201,
    )
  ).id;
  await ok(
    api('POST', '/academics/classes/quick-setup', admin, {
      yearId: thisYear,
      classes: [{ name: '1', sections: ['A'] }],
    }),
  );
  sectionA = (await ok(api('GET', `/academics/classes?yearId=${thisYear}`, admin))).data[0]
    .sections[0].id;
  kids.riya = await admit('Riya', '9811100001');
  kids.kabir = await admit('Kabir', '9811100002');
  kids.asha = await admit('Asha', '9811100003');
  kids.dev = await admit('Dev', '9811100004');
  kids.left = await admit('Meera', '9811100005');
  await ok(api('PATCH', `/students/${kids.left}`, admin, { status: 'left' }));

  const bus = (
    await ok(
      api('POST', '/transport/vehicles', office, { number: 'MH12AB1', kind: 'bus', seats: 40 }),
      201,
    )
  ).id;
  const van = (
    await ok(
      api('POST', '/transport/vehicles', office, { number: 'MH12VN2', kind: 'van', seats: 2 }),
      201,
    )
  ).id;
  const route = async (name: string, vehicleId: string, stops: string[]) => {
    const r = await ok(api('POST', '/transport/routes', office, { name, vehicleId }), 201);
    return ok(
      api('PUT', `/transport/routes/${r.id}/stops`, office, {
        stops: stops.map((s, i) => ({
          name: s,
          pickupTime: `07:${String(10 + i * 5)}`,
          dropTime: `14:${String(10 + i * 5)}`,
        })),
      }),
    );
  };
  const n = await route('North', bus, ['Station', 'Market', 'Temple']);
  north.id = n.id;
  north.a = n.stops[0].id;
  north.b = n.stops[1].id;
  const s = await route('South', van, ['Lake']);
  south.id = s.id;
  south.a = s.stops[0].id;
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('transport — riders (slice 2)', () => {
  it('the office puts a student on a route and stop from a day', async () => {
    const r = await ok(
      api('POST', '/transport/riders', office, {
        studentId: kids.riya,
        routeId: north.id,
        stopId: north.a,
        startsOn: addDays(TODAY, -30),
      }),
      201,
    );
    expect(r).toMatchObject({
      name: 'Riya Test',
      classLabel: expect.stringContaining('A'),
      routeName: 'North',
      stopName: 'Station',
      pickupTime: '07:10',
      startsOn: addDays(TODAY, -30),
      endsOn: null,
      overSeats: false,
    });
    const list = await riders();
    expect(list.year.id).toBe(thisYear);
    expect(list.data.map((d: { studentId: string }) => d.studentId)).toEqual([kids.riya]);
    expect(list.routes.find((x: { id: string }) => x.id === north.id)).toMatchObject({
      seats: 40,
      riders: 1,
    });
    expect((await ok(api('GET', '/transport', office))).routes[0]).toMatchObject({
      name: 'North',
      riders: 1,
    });
    const [a] = await audits('transport.rider.create');
    expect(a!.after).toMatchObject({ studentId: kids.riya, routeId: north.id });
  });

  it('refuses overlaps, students not on the roll, wrong stops and days outside a year', async () => {
    const base = { studentId: kids.riya, routeId: north.id, stopId: north.a };
    const r1 = await api('POST', '/transport/riders', office, { ...base, startsOn: TODAY });
    expect(r1.statusCode).toBe(409);
    expect(r1.json().detail).toMatch(/already rides/);
    const r2 = await api('POST', '/transport/riders', office, {
      ...base,
      studentId: kids.left,
      startsOn: TODAY,
    });
    expect(r2.statusCode).toBe(409);
    const r3 = await api('POST', '/transport/riders', office, {
      ...base,
      studentId: kids.kabir,
      stopId: south.a,
      startsOn: TODAY,
    });
    expect(r3.statusCode).toBe(400);
    expect(r3.json().errors[0].path).toBe('stopId');
    const r4 = await api('POST', '/transport/riders', office, {
      ...base,
      studentId: kids.kabir,
      startsOn: addDays(yearEnd, 10),
    });
    expect(r4.statusCode).toBe(400);
    expect(r4.json().errors[0].path).toBe('startsOn');
  });

  it('a full vehicle blocks; only the principal adds beyond the seats, with a reason', async () => {
    const add = (studentId: string, token = office, overSeatsReason?: string) =>
      api('POST', '/transport/riders', token, {
        studentId,
        routeId: south.id,
        stopId: south.a,
        startsOn: TODAY,
        ...(overSeatsReason ? { overSeatsReason } : {}),
      });
    await ok(add(kids.kabir), 201);
    await ok(add(kids.asha, incharge), 201);
    const full = await add(kids.dev);
    expect(full.statusCode).toBe(409);
    expect(full.json()).toMatchObject({ reason: 'seats_full', seats: 2, taken: 2 });
    expect((await add(kids.dev, office, 'Sibling on this van')).statusCode).toBe(403);
    const r = await ok(add(kids.dev, principal, 'Sibling on this van'), 201);
    expect(r.overSeats).toBe(true);
    const [a] = (await audits('transport.rider.create')).slice(-1);
    expect(a!.after).toMatchObject({ overSeats: true });
    const list = await riders(`?routeId=${south.id}`);
    expect(list.data).toHaveLength(3);
    expect(list.canOverride).toBe(false);
    expect((await riders('', principal)).canOverride).toBe(true);
  });

  it('a seat frees up from the day after a rider ends', async () => {
    const dev = (await riders(`?routeId=${south.id}`)).data.find(
      (d: { studentId: string }) => d.studentId === kids.dev,
    );
    const asha = (await riders(`?routeId=${south.id}`)).data.find(
      (d: { studentId: string }) => d.studentId === kids.asha,
    );
    await ok(api('POST', `/transport/riders/${dev.id}/end`, office, { on: addDays(TODAY, 5) }));
    await ok(api('POST', `/transport/riders/${asha.id}/end`, office, { on: addDays(TODAY, 5) }));
    // Riya moves onto the van after both leave: 1 of 2 seats taken then.
    const riya = (await riders(`?routeId=${north.id}`)).data[0];
    const tooSoon = await api('POST', `/transport/riders/${riya.id}/change`, office, {
      on: addDays(TODAY, 5),
      routeId: south.id,
      stopId: south.a,
    });
    expect(tooSoon.statusCode).toBe(409);
    const moved = await ok(
      api('POST', `/transport/riders/${riya.id}/change`, office, {
        on: addDays(TODAY, 6),
        routeId: south.id,
        stopId: south.a,
      }),
    );
    expect(moved).toMatchObject({ routeName: 'South', startsOn: addDays(TODAY, 6), endsOn: null });
    const old = await t.db.transportRider.findUniqueOrThrow({ where: { id: riya.id } });
    expect(old.endsOn!.toISOString().slice(0, 10)).toBe(addDays(TODAY, 5));
    expect(old.endReason).toBe('Moved to South · Lake');
  });

  it('a change on the first day corrects in place; a change can’t go before the start', async () => {
    const mine = await t.db.transportRider.findMany({ where: { studentId: kids.riya } });
    expect(mine).toHaveLength(2);
    const later = mine.find((m) => m.endsOn === null)!;
    const fixed = await ok(
      api('POST', `/transport/riders/${later.id}/change`, office, {
        on: addDays(TODAY, 6),
        routeId: north.id,
        stopId: north.b,
      }),
    );
    expect(fixed).toMatchObject({ id: later.id, routeName: 'North', stopName: 'Market' });
    expect(await t.db.transportRider.count({ where: { studentId: kids.riya } })).toBe(2);
    const before = await api('POST', `/transport/riders/${later.id}/change`, office, {
      on: TODAY,
      routeId: north.id,
      stopId: north.a,
    });
    expect(before.statusCode).toBe(400);
    const same = await api('POST', `/transport/riders/${later.id}/change`, office, {
      on: addDays(TODAY, 8),
      routeId: north.id,
      stopId: north.b,
    });
    expect(same.statusCode).toBe(400);
    expect((await audits('transport.rider.change')).length).toBe(2);
  });

  it('ending: once, not before the start, not after the year', async () => {
    const kabir = (await t.db.transportRider.findFirstOrThrow({ where: { studentId: kids.kabir } }))
      .id;
    expect(
      (await api('POST', `/transport/riders/${kabir}/end`, office, { on: addDays(TODAY, -1) }))
        .statusCode,
    ).toBe(400);
    expect(
      (await api('POST', `/transport/riders/${kabir}/end`, office, { on: addDays(yearEnd, 1) }))
        .statusCode,
    ).toBe(400);
    const ended = await ok(
      api('POST', `/transport/riders/${kabir}/end`, office, {
        on: addDays(TODAY, 20),
        reason: 'Family moved',
      }),
    );
    expect(ended).toMatchObject({ endsOn: addDays(TODAY, 20), endReason: 'Family moved' });
    expect(
      (await api('POST', `/transport/riders/${kabir}/end`, office, { on: addDays(TODAY, 30) }))
        .statusCode,
    ).toBe(409);
    const [a] = (await audits('transport.rider.end')).slice(-1);
    expect(a!.after).toEqual({ endsOn: addDays(TODAY, 20), withReason: true });
  });

  it('lists what ended apart from what is riding now or later', async () => {
    const now = await riders();
    const ended = await riders('?show=ended');
    // Ended before today: none yet (every end above is today or later).
    expect(ended.data).toHaveLength(0);
    expect(now.data.length).toBe(5);
  });

  it('a route with riders can’t be switched off; a stop ridden from can’t be removed', async () => {
    const off = await api('PATCH', `/transport/routes/${north.id}`, office, { active: false });
    expect(off.statusCode).toBe(409);
    expect(off.json().detail).toMatch(/students? ride/);
    const route = (await ok(api('GET', '/transport', office))).routes.find(
      (r: { id: string }) => r.id === north.id,
    );
    const res = await api('PUT', `/transport/routes/${north.id}/stops`, office, {
      stops: route.stops
        .filter((s: { id: string }) => s.id !== north.a)
        .map((s: { id: string; name: string; pickupTime: string; dropTime: string }) => ({
          id: s.id,
          name: s.name,
          pickupTime: s.pickupTime,
          dropTime: s.dropTime,
        })),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().detail).toMatch(/Station/);
    // A stop nobody used goes.
    await ok(
      api('PUT', `/transport/routes/${north.id}/stops`, office, {
        stops: route.stops
          .slice(0, 2)
          .map((s: { id: string; name: string; pickupTime: string; dropTime: string }) => ({
            id: s.id,
            name: s.name,
            pickupTime: s.pickupTime,
            dropTime: s.dropTime,
          })),
      }),
    );
  });

  it('who may do what; spans are never deleted', async () => {
    expect((await riders('', accountant)).canManage).toBe(false);
    expect(
      (
        await api('POST', '/transport/riders', accountant, {
          studentId: kids.dev,
          routeId: north.id,
          stopId: north.a,
          startsOn: addDays(TODAY, 30),
        })
      ).statusCode,
    ).toBe(403);
    expect((await api('GET', '/transport/riders', teacher)).statusCode).toBe(403);
    await expect(
      tenant.run(t.schoolId, () => t.db.$executeRaw`DELETE FROM tra_riders`),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('transport — the parent card (slice 4)', () => {
  it('a parent sees their child’s route, stop, times, vehicle and attendant, never the driver', async () => {
    const res = await ok(
      api('POST', '/students', admin, {
        admittedOn: addDays(TODAY, -60),
        student: { firstName: 'Zoya', lastName: 'Test', gender: 'female', dob: '2014-05-02' },
        guardians: [
          { name: 'Zoya Parent', relation: 'mother', phone: '9876500933', isPrimary: true },
        ],
        enrollment: { sectionId: sectionA },
      }),
      201,
    );
    const zoya = res.id as string;
    await ok(api('POST', `/students/guardians/${res.guardians[0].id}/access`, admin));
    await t.db.otpChallenge.deleteMany();
    smsOutbox.length = 0;
    await api('POST', '/auth/otp/request', undefined, { phone: '9876500933' });
    const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
    const parent = (
      await ok(api('POST', '/auth/otp/verify', undefined, { phone: '9876500933', code }))
    ).accessToken as string;

    // Not on the bus: nothing to show.
    expect(await ok(api('GET', `/transport/children/${zoya}`, parent))).toEqual({
      now: null,
      next: null,
    });
    const bus = (await ok(api('GET', '/transport', office))).vehicles.find(
      (v: { number: string }) => v.number === 'MH12AB1',
    );
    await ok(
      api('PATCH', `/transport/vehicles/${bus.id}`, office, {
        driverName: 'Ramesh Pawar',
        driverPhone: '9822011111',
        attendantName: 'Sunita More',
        attendantPhone: '9822022222',
      }),
      204,
    );
    const r = await ok(
      api('POST', '/transport/riders', office, {
        studentId: zoya,
        routeId: north.id,
        stopId: north.a,
        startsOn: TODAY,
      }),
      201,
    );
    await ok(
      api('POST', `/transport/riders/${r.id}/change`, office, {
        on: addDays(TODAY, 3),
        routeId: north.id,
        stopId: north.b,
      }),
    );
    const card = await ok(api('GET', `/transport/children/${zoya}`, parent));
    expect(card.now).toEqual({
      routeName: 'North',
      stopName: 'Station',
      pickupTime: '07:10',
      dropTime: '14:10',
      startsOn: TODAY,
      endsOn: addDays(TODAY, 2),
      vehicleNumber: 'MH12AB1',
      vehicleKind: 'bus',
      attendantName: 'Sunita More',
      attendantPhone: '9822022222',
    });
    expect(card.next).toMatchObject({ stopName: 'Market', startsOn: addDays(TODAY, 3) });
    expect(JSON.stringify(card)).not.toMatch(/Ramesh|9822011111/);

    // Someone else's child, and staff without the parent permission, are kept out.
    expect((await api('GET', `/transport/children/${kids.riya}`, parent)).statusCode).toBe(404);
    expect((await api('GET', `/transport/children/${zoya}`, office)).statusCode).toBe(403);
  });
});
