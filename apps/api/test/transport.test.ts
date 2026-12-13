import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

/** Transport slice 1 (transport.md): routes with stops, vehicles, the school's fare rule. */
let t: TestApp;
let incharge: string;
let office: string;
let principal: string;
let accountant: string;
let teacher: string;
let bus1: string;
let van: string;
let north: string;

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
const randomId = () => '01900000-0000-7000-8000-000000000001';
// Only this file's entries: earlier files in the run leave theirs in the audit log.
const since = new Date();
const audits = (action: string) =>
  t.db.auditLog.findMany({ where: { action, at: { gte: since } }, orderBy: { at: 'asc' } });
const overview = (token = incharge) => ok(api('GET', '/transport', token));

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const m of ['academics', 'students', 'transport']) await setModule(t, m, true);
  incharge = (await login(t.app, (await createUser(t.db, 'transport_incharge')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'class_teacher')).email)).token;
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('transport — vehicles (slice 1)', () => {
  it('the transport in-charge adds vehicles; numbers are unique ignoring case and spaces', async () => {
    bus1 = (
      await ok(
        api('POST', '/transport/vehicles', incharge, {
          number: 'mh12 ab 1234',
          kind: 'bus',
          seats: 40,
          driverName: 'Ramesh Pawar',
          driverPhone: '+91 98220 11111',
          attendantName: 'Sunita More',
          attendantPhone: '9822022222',
        }),
        201,
      )
    ).id;
    van = (
      await ok(
        api('POST', '/transport/vehicles', office, { number: 'MH12CD9', kind: 'van', seats: 12 }),
        201,
      )
    ).id;
    const dup = await api('POST', '/transport/vehicles', incharge, {
      number: 'MH12AB 1234',
      kind: 'bus',
      seats: 30,
    });
    expect(dup.statusCode).toBe(400);
    expect(dup.json().errors[0].path).toBe('number');

    const { vehicles } = await overview();
    const b = vehicles.find((v: { id: string }) => v.id === bus1);
    expect(b).toMatchObject({
      number: 'MH12 AB 1234',
      seats: 40,
      driverPhone: '9822011111',
      attendantName: 'Sunita More',
      active: true,
    });
  });

  it('checks the input: seats, phones and kinds', async () => {
    for (const body of [
      { number: 'MH1', kind: 'bus', seats: 0 },
      { number: 'MH14XY1', kind: 'tram', seats: 20 },
      { number: 'MH14XY1', kind: 'bus', seats: 20, driverPhone: '12345' },
    ])
      expect((await api('POST', '/transport/vehicles', incharge, body)).statusCode).toBe(400);
  });

  it('a change is audited without driver or attendant names and phones', async () => {
    await ok(
      api('PATCH', `/transport/vehicles/${van}`, incharge, { seats: 14, driverName: 'Ajay' }),
      204,
    );
    const [created] = await audits('transport.vehicle.create');
    const [changed] = await audits('transport.vehicle.update');
    const text = JSON.stringify([created, changed]);
    expect(text).not.toMatch(/Ramesh|Sunita|Ajay|98220/);
    expect(changed!.after).toMatchObject({ seats: 14, driver: true });
  });

  it('vehicles are switched off, never deleted', async () => {
    await expect(
      tenant.run(t.schoolId, () => t.db.$executeRaw`DELETE FROM tra_vehicles`),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('transport — routes and stops (slice 1)', () => {
  it('adds a route run by a vehicle; names are unique in any case', async () => {
    const r = await ok(
      api('POST', '/transport/routes', incharge, { name: 'North loop', vehicleId: bus1 }),
      201,
    );
    north = r.id;
    expect(r).toMatchObject({ name: 'North loop', vehicleNumber: 'MH12 AB 1234', stops: [] });
    expect(
      (await api('POST', '/transport/routes', incharge, { name: 'north LOOP' })).statusCode,
    ).toBe(400);
    expect(
      (await api('POST', '/transport/routes', incharge, { name: 'Ghost', vehicleId: randomId() }))
        .statusCode,
    ).toBe(400);
  });

  it('saves stops in order with times; saving again keeps existing stops', async () => {
    const r = await ok(
      api('PUT', `/transport/routes/${north}/stops`, incharge, {
        stops: [
          { name: 'Shivaji Chowk', pickupTime: '07:05', dropTime: '14:40' },
          { name: 'Market Yard', pickupTime: '07:15', dropTime: '14:30' },
          { name: 'Station Road', pickupTime: '07:25', dropTime: '14:20' },
        ],
      }),
    );
    expect(r.stops.map((s: { name: string }) => s.name)).toEqual([
      'Shivaji Chowk',
      'Market Yard',
      'Station Road',
    ]);
    const [a, b, c] = r.stops;
    // Reorder, drop Market Yard, add Bus Stand.
    const r2 = await ok(
      api('PUT', `/transport/routes/${north}/stops`, incharge, {
        stops: [
          { id: c.id, name: 'Station Road', pickupTime: '07:00', dropTime: '14:45' },
          { name: 'Bus Stand', pickupTime: '07:10', dropTime: '14:35' },
          { id: a.id, name: 'Shivaji Chowk', pickupTime: '07:20', dropTime: '14:25' },
        ],
      }),
    );
    expect(r2.stops.map((s: { id: string; position: number }) => [s.id, s.position])).toEqual([
      [c.id, 0],
      [r2.stops[1].id, 1],
      [a.id, 2],
    ]);
    expect(r2.stops.some((s: { id: string }) => s.id === b.id)).toBe(false);
  });

  it('refuses bad times, a stop twice and stops of another route', async () => {
    const other = await ok(api('POST', '/transport/routes', incharge, { name: 'South' }), 201);
    const { routes } = await overview();
    const northStop = routes.find((r: { id: string }) => r.id === north).stops[0];
    for (const stops of [
      [{ name: 'Gate', pickupTime: '7:5', dropTime: '14:00' }],
      [
        { name: 'Gate', pickupTime: '07:00', dropTime: '14:00' },
        { name: 'gate', pickupTime: '07:10', dropTime: '14:10' },
      ],
      [{ id: northStop.id, name: 'Gate', pickupTime: '07:00', dropTime: '14:00' }],
    ])
      expect(
        (await api('PUT', `/transport/routes/${other.id}/stops`, incharge, { stops })).statusCode,
      ).toBe(400);
  });

  it('a route can change vehicle and be switched off, not to a switched-off vehicle', async () => {
    await ok(api('PATCH', `/transport/vehicles/${van}`, incharge, { active: false }), 204);
    expect(
      (await api('PATCH', `/transport/routes/${north}`, incharge, { vehicleId: van })).statusCode,
    ).toBe(400);
    await ok(api('PATCH', `/transport/vehicles/${van}`, incharge, { active: true }), 204);
    const r = await ok(api('PATCH', `/transport/routes/${north}`, incharge, { vehicleId: van }));
    expect(r.vehicleNumber).toBe('MH12CD9');
    await ok(api('PATCH', `/transport/routes/${north}`, incharge, { vehicleId: bus1 }));
    expect((await audits('transport.route.stops')).filter((a) => a.entityId === north).length).toBe(
      2,
    );
    await expect(
      tenant.run(t.schoolId, () => t.db.$executeRaw`DELETE FROM tra_routes`),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('transport — fares (slice 1)', () => {
  it('starts with a fare per stop; the accountant or principal sets fares', async () => {
    const o = await overview(accountant);
    expect(o.settings).toEqual({ fareBasis: 'stop', flatFarePaise: null });
    expect(o).toMatchObject({ canManage: false, canFares: true });
    const stops = o.routes.find((r: { id: string }) => r.id === north).stops;
    const res = await ok(
      api('PUT', '/transport/fares', accountant, {
        routes: [],
        stops: [
          { stopId: stops[0].id, farePaise: 120000 },
          { stopId: stops[1].id, farePaise: 100000 },
        ],
      }),
    );
    expect(res.changed).toBe(2);
    // The same again changes nothing and is not audited.
    expect(
      (
        await ok(
          api('PUT', '/transport/fares', accountant, {
            routes: [],
            stops: [{ stopId: stops[0].id, farePaise: 120000 }],
          }),
        )
      ).changed,
    ).toBe(0);
    expect((await audits('transport.fares.update')).length).toBe(1);
    const after = (await overview()).routes.find((r: { id: string }) => r.id === north).stops;
    expect(after.map((s: { farePaise: number | null }) => s.farePaise)).toEqual([
      120000,
      100000,
      null,
    ]);
  });

  it('per route or flat: flat needs a fare; fares stay when the rule changes', async () => {
    await ok(api('PUT', '/transport/settings', principal, { fareBasis: 'route' }));
    await ok(
      api('PUT', '/transport/fares', principal, {
        routes: [{ routeId: north, farePaise: 150000 }],
        stops: [],
      }),
    );
    expect(
      (await api('PUT', '/transport/settings', principal, { fareBasis: 'flat' })).statusCode,
    ).toBe(400);
    const s = await ok(
      api('PUT', '/transport/settings', principal, { fareBasis: 'flat', flatFarePaise: 90000 }),
    );
    expect(s).toEqual({ fareBasis: 'flat', flatFarePaise: 90000 });
    const o = await overview();
    expect(o.routes.find((r: { id: string }) => r.id === north).farePaise).toBe(150000);
    expect(
      (
        await api('PUT', '/transport/fares', accountant, {
          routes: [{ routeId: north, farePaise: 0 }],
          stops: [],
        })
      ).statusCode,
    ).toBe(400);
  });

  it('who may do what', async () => {
    expect((await api('GET', '/transport', teacher)).statusCode).toBe(403);
    expect((await overview(principal)).canManage).toBe(true);
    expect(
      (await api('PUT', '/transport/settings', incharge, { fareBasis: 'stop' })).statusCode,
    ).toBe(403);
    expect(
      (await api('PUT', '/transport/fares', office, { routes: [], stops: [] })).statusCode,
    ).toBe(403);
    expect((await api('POST', '/transport/routes', accountant, { name: 'East' })).statusCode).toBe(
      403,
    );
  });

  it('is off with the module', async () => {
    await setModule(t, 'transport', false);
    expect((await api('GET', '/transport', incharge)).statusCode).toBe(403);
    await setModule(t, 'transport', true);
  });
});
