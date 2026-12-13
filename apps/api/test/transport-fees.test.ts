import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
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

/** Transport slice 3 (transport.md §13 (10)–(14)): transport fees raised with each installment. */
let t: TestApp;
let admin: string;
let accountant: string;
let principal: string;
let office: string;
let yearId: string;
let classId: string;
let sectionId: string;
let tuition: string;
let transport: string;
let i1: string;
let i2: string;
let i3: string;
const kids = {} as Record<'asha' | 'bilal' | 'chitra' | 'divya' | 'eshan', string>;
const stop = { a: '', b: '', c: '' };
let routeId: string;

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const monthStart = (iso: string, add: number) => {
  const d = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + add);
  return d.toISOString().slice(0, 10);
};
// The year starts on the 1st, four months ago, so its months are plain calendar months.
const START = monthStart(TODAY, -4);
const m = (i: number) => monthStart(START, i).slice(0, 7);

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
const preview = (id: string) => ok(api('GET', `/fees/installments/${id}/raise`, accountant));
type Line = { headId: string; name: string; periods: number; amountPaise: number };
const linesOf = (
  p: { toRaise: Array<{ studentId: string; lines: Line[] }> },
  who: keyof typeof kids,
) =>
  p.toRaise
    .find((d) => d.studentId === kids[who])
    ?.lines.filter((l) => l.headId === transport)
    .map((l) => ({
      name: l.name,
      periods: l.periods,
      amountPaise: l.amountPaise,
      offPaise: (l as unknown as { offPaise: number }).offPaise,
    }));
const skipOf = (p: { skipped: Array<{ studentId: string; reason: string }> }, who: string) =>
  p.skipped.find((d) => d.studentId === kids[who as keyof typeof kids])?.reason;

const admit = async (firstName: string, phone: string) =>
  (
    await ok(
      api('POST', '/students', admin, {
        admittedOn: addDays(START, -30),
        student: { firstName, lastName: 'Test', gender: 'female', dob: '2015-05-02' },
        guardians: [{ name: `${firstName} Parent`, relation: 'mother', phone, isPrimary: true }],
        enrollment: { sectionId },
      }),
      201,
    )
  ).id as string;
const ride = (studentId: string, stopId: string, startsOn: string) =>
  ok(api('POST', '/transport/riders', office, { studentId, routeId, stopId, startsOn }), 201);

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const k of ['academics', 'students', 'fees', 'transport']) await setModule(t, k, true);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;

  const y = Number(START.slice(0, 4));
  yearId = (
    await ok(
      api('POST', '/academic-years', admin, {
        label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
        startDate: START,
        endDate: addDays(monthStart(START, 12), -1),
        makeCurrent: true,
      }),
      201,
    )
  ).id;
  await ok(
    api('POST', '/academics/classes/quick-setup', admin, {
      yearId,
      classes: [{ name: '5', sections: ['A'] }],
    }),
  );
  const cls = (await ok(api('GET', `/academics/classes?yearId=${yearId}`, admin))).data[0];
  classId = cls.id;
  sectionId = cls.sections[0].id;
  kids.asha = await admit('Asha', '9811100001');
  kids.bilal = await admit('Bilal', '9811100002');
  kids.chitra = await admit('Chitra', '9811100003');
  kids.divya = await admit('Divya', '9811100004');
  kids.eshan = await admit('Eshan', '9811100005');

  // Transport: one route, three stops; fares per stop (C has none yet).
  const r = await ok(api('POST', '/transport/routes', office, { name: 'North' }), 201);
  routeId = r.id;
  const saved = await ok(
    api('PUT', `/transport/routes/${routeId}/stops`, office, {
      stops: ['Station', 'Market', 'Temple'].map((name, i) => ({
        name,
        pickupTime: `07:1${i}`,
        dropTime: `14:1${i}`,
      })),
    }),
  );
  [stop.a, stop.b, stop.c] = saved.stops.map((s: { id: string }) => s.id);
  await ok(
    api('PUT', '/transport/fares', principal, {
      routes: [],
      stops: [
        { stopId: stop.a, farePaise: 80_000 },
        { stopId: stop.b, farePaise: 60_000 },
      ],
    }),
  );
  await ride(kids.asha, stop.a, START);
  // Divya moves from Market to Station in the middle of the third month.
  const d = await ride(kids.divya, stop.b, START);
  await ok(
    api('POST', `/transport/riders/${d.id}/change`, office, {
      on: `${m(2)}-11`,
      routeId,
      stopId: stop.a,
    }),
  );
  await ride(kids.eshan, stop.c, START);

  tuition = (
    await ok(
      api('POST', '/fees/heads', accountant, { name: 'Tuition fee', frequency: 'monthly' }),
      201,
    )
  ).id;
  await ok(
    api('PUT', `/fees/structures/${classId}`, accountant, {
      items: [{ headId: tuition, amountPaise: 100_000 }],
    }),
  );
  const mk = async (name: string, days: number) =>
    (
      await ok(
        api('POST', '/fees/installments', accountant, {
          yearId,
          name,
          dueOn: addDays(START, days),
        }),
        201,
      )
    ).id as string;
  i1 = await mk('Term 1', 5);
  i2 = await mk('Term 2', 125);
  i3 = await mk('Term 3', 245);
  await ok(
    api('PUT', `/fees/plan/${tuition}`, accountant, {
      yearId,
      installments: [
        { installmentId: i1, periods: 4 },
        { installmentId: i2, periods: 4 },
        { installmentId: i3, periods: 4 },
      ],
    }),
  );
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('transport fees — the transport head (slice 3)', () => {
  it('one monthly head is charged by Transport; it never goes in a class structure', async () => {
    const bad = await api('POST', '/fees/heads', accountant, {
      name: 'Bus',
      frequency: 'annual',
      source: 'transport',
    });
    expect(bad.statusCode).toBe(400);
    transport = (
      await ok(
        api('POST', '/fees/heads', accountant, {
          name: 'Transport',
          frequency: 'monthly',
          source: 'transport',
        }),
        201,
      )
    ).id;
    const second = await api('POST', '/fees/heads', accountant, {
      name: 'Van fee',
      frequency: 'monthly',
      source: 'transport',
    });
    expect(second.statusCode).toBe(400);
    expect(second.json().errors[0].path).toBe('source');
    const inClass = await api('PUT', `/fees/structures/${classId}`, accountant, {
      items: [
        { headId: tuition, amountPaise: 100_000 },
        { headId: transport, amountPaise: 50_000 },
      ],
    });
    expect(inClass.statusCode).toBe(400);
    expect(
      (await api('PATCH', `/fees/heads/${transport}`, accountant, { frequency: 'quarterly' }))
        .statusCode,
    ).toBe(400);
  });

  it('raising waits until the transport head is placed for the whole year', async () => {
    expect((await preview(i1)).blockedBy).toEqual([{ headId: transport, name: 'Transport' }]);
    await ok(
      api('PUT', `/fees/plan/${transport}`, accountant, {
        yearId,
        installments: [
          { installmentId: i1, periods: 4 },
          { installmentId: i2, periods: 4 },
          { installmentId: i3, periods: 4 },
        ],
      }),
    );
    expect((await preview(i1)).blockedBy).toEqual([]);
  });
});

describe('transport fees — raising with the installment (slice 3)', () => {
  it('charges each month ridden at the fare of the record riding on its first day', async () => {
    const p = await preview(i1);
    expect(linesOf(p, 'asha')).toEqual([
      { name: 'Transport', periods: 4, amountPaise: 80_000, offPaise: 0 },
    ]);
    // Market for months 1–3 (the change is mid-month 3), Station from month 4.
    expect(linesOf(p, 'divya')).toEqual([
      { name: 'Transport', periods: 3, amountPaise: 60_000, offPaise: 0 },
      { name: 'Transport', periods: 1, amountPaise: 80_000, offPaise: 0 },
    ]);
    expect(linesOf(p, 'chitra')).toEqual([]);
    expect(skipOf(p, 'eshan')).toBe('no_transport_fare');
  });

  it('raises them with the installment and records each month charged', async () => {
    const res = await ok(api('POST', `/fees/installments/${i1}/raise`, accountant));
    expect(res.raised).toBe(4); // Eshan waits for a fare
    const months = await t.db.feeTransportMonth.findMany({
      where: { studentId: kids.divya },
      orderBy: { month: 'asc' },
    });
    expect(months.map((x) => [x.month, x.farePaise])).toEqual([
      [m(0), 60_000],
      [m(1), 60_000],
      [m(2), 60_000],
      [m(3), 80_000],
    ]);
    const dues = await ok(api('GET', `/fees/students/${kids.asha}/dues`, accountant));
    expect(dues.dues[0].totalPaise).toBe(4 * 100_000 + 4 * 80_000);
    await expect(
      tenant.run(t.schoolId, () => t.db.$executeRaw`DELETE FROM fees_transport_months`),
    ).rejects.toThrow(/permission denied/);
  });

  it('a student skipped for a missing fare is raised once it is set', async () => {
    await ok(
      api('PUT', '/transport/fares', accountant, {
        routes: [],
        stops: [{ stopId: stop.c, farePaise: 50_000 }],
      }),
    );
    const res = await ok(api('POST', `/fees/installments/${i1}/raise`, accountant));
    expect(res.raised).toBe(1);
  });

  it('a late starter’s earlier months come with the next installment, once', async () => {
    // Bilal starts in the middle of month 2, after Term 1 was raised.
    await ride(kids.bilal, stop.a, `${m(1)}-15`);
    // A concession on the transport head applies like any other (approved at once here).
    await ok(
      api('PUT', '/fees/settings', principal, {
        concessionApproval: false,
        concessionStacking: 'stack',
      }),
    );
    await ok(
      api('POST', '/fees/concessions', accountant, {
        studentId: kids.asha,
        yearId,
        kind: 'sibling',
        mode: 'percent',
        value: 5000,
        headIds: [transport],
        reason: 'Second child',
      }),
      201,
    );
    const p = await preview(i2);
    expect(linesOf(p, 'bilal')).toEqual([
      { name: 'Transport', periods: 4, amountPaise: 80_000, offPaise: 0 },
      { name: 'Transport (earlier months)', periods: 3, amountPaise: 80_000, offPaise: 0 },
    ]);
    expect(linesOf(p, 'asha')).toEqual([
      { name: 'Transport', periods: 4, amountPaise: 80_000, offPaise: 40_000 },
    ]);
    await ok(api('POST', `/fees/installments/${i2}/raise`, accountant));
    // Nothing from Term 1's months is left to catch up in Term 3.
    expect(linesOf(await preview(i3), 'bilal')).toEqual([
      { name: 'Transport', periods: 4, amountPaise: 80_000, offPaise: 0 },
    ]);
  });

  it('stopping before an installment leaves its months uncharged; raised months stay', async () => {
    const asha = (await ok(api('GET', '/transport/riders', office))).data.find(
      (r: { studentId: string }) => r.studentId === kids.asha,
    );
    // Last day in month 9: months 9 counts, 10–12 don't.
    await ok(api('POST', `/transport/riders/${asha.id}/end`, office, { on: `${m(8)}-05` }));
    expect(linesOf(await preview(i3), 'asha')).toEqual([
      { name: 'Transport', periods: 1, amountPaise: 80_000, offPaise: 40_000 },
    ]);
    expect(await t.db.feeTransportMonth.count({ where: { studentId: kids.asha } })).toBe(8);
  });

  it('with Transport switched off, nothing from it is raised', async () => {
    await setModule(t, 'transport', false);
    try {
      const p = await preview(i3);
      expect(linesOf(p, 'bilal')).toEqual([]);
      expect(p.blockedBy).toEqual([]);
    } finally {
      await setModule(t, 'transport', true);
    }
  });
});
