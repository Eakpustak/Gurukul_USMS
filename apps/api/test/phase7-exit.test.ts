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
 * Phase 7 exit check (docs/PHASES.md): each campus module runs one real workflow, through the
 * same endpoints its people use, and switches off cleanly.
 *
 * Class 7-A has Asha, a day scholar on the bus, and Bilal, a boarder. The transport in-charge puts
 * Asha on the North route; the warden gives Bilal a bed. Raising Term 1 charges Asha four months
 * of bus fare and Bilal four months of hostel fee. Asha returns a library book three days late:
 * ₹3 lands on her fees. At night Bilal is missing at roll-call: the principal and his father are
 * told. Next day the warden lets him out with his father, who brings him back. Asha has a fever:
 * the nurse sends her home and her mother is told; the office sees only her alert line. The gate
 * logs a visitor and lets Asha leave with her mother on an approved pass; the register shows
 * Left early. The store keeper takes chalk in, gives it out and counts it short; the principal
 * writes it off and approves throwing away a broken projector. Her mother sees the bus and the
 * library book on the parent app.
 */
let t: TestApp;
const tok = {} as Record<
  | 'admin'
  | 'office'
  | 'principal'
  | 'acc'
  | 'incharge'
  | 'warden'
  | 'librarian'
  | 'gate'
  | 'nurse'
  | 'store'
  | 'mother',
  string
>;
let principalId: string;
let yearId: string;
let sectionId: string;
let term1: string;
let routeId: string;
let stopId: string;
let blockId: string;
const kid = {} as Record<'asha' | 'bilal', string>;
const guardian = {} as Record<'asha' | 'bilal', string>;
const parentUser = {} as Record<'asha' | 'bilal', string>;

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
// The year starts on the 1st, four months ago, so Term 1 is four plain calendar months.
const START = monthStart(TODAY, -4);
const FARE = 80_000; // ₹800 a month
const HOSTEL = 300_000; // ₹3,000 a month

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
const notes = (userId: string, type: string) =>
  t.db.notification.findMany({ where: { userId, type } });

const MODULES = ['transport', 'library-books', 'hostel', 'visitors', 'health', 'inventory'];

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'staff', 'fees', 'attendance', ...MODULES])
    await setModule(t, m, true);
  await resetSchoolData(t.db);
  const as = async (role: string) =>
    (await login(t.app, (await createUser(t.db, role)).email)).token;
  tok.admin = await as('super_admin');
  tok.office = await as('admin_staff');
  tok.acc = await as('accountant');
  tok.incharge = await as('transport_incharge');
  tok.warden = await as('warden');
  tok.librarian = await as('librarian');
  tok.gate = await as('gate_security');
  tok.nurse = await as('school_nurse');
  tok.store = await as('store_keeper');
  const p = await createUser(t.db, 'principal');
  principalId = p.id;
  tok.principal = (await login(t.app, p.email)).token;

  const y = Number(START.slice(0, 4));
  yearId = (
    await ok(
      api('POST', '/academic-years', tok.admin, {
        label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
        startDate: START,
        endDate: addDays(monthStart(START, 12), -1),
        makeCurrent: true,
      }),
      201,
    )
  ).id;
  await ok(
    api('POST', '/academics/classes/quick-setup', tok.admin, {
      yearId,
      classes: [{ name: '7', sections: ['A'] }],
    }),
  );
  sectionId = (await ok(api('GET', `/academics/classes?yearId=${yearId}`, tok.admin))).data[0]
    .sections[0].id;
  const admit = async (
    k: 'asha' | 'bilal',
    gender: string,
    parent: { name: string; relation: string; phone: string },
  ) => {
    const s = await ok(
      api('POST', '/students', tok.admin, {
        admittedOn: addDays(START, -30),
        student: {
          firstName: k === 'asha' ? 'Asha' : 'Bilal',
          lastName: 'Panda',
          gender,
          dob: '2013-04-10',
        },
        guardians: [{ ...parent, isPrimary: true }],
        enrollment: { sectionId },
      }),
      201,
    );
    kid[k] = s.id;
    guardian[k] = s.guardians[0].id;
    await ok(api('POST', `/students/guardians/${guardian[k]}/access`, tok.admin));
    parentUser[k] = (await t.db.guardian.findUnique({ where: { id: guardian[k] } }))!.userId!;
  };
  await admit('asha', 'female', { name: 'Sunita Panda', relation: 'mother', phone: '9844400010' });
  await admit('bilal', 'male', { name: 'Imran Khan', relation: 'father', phone: '9844400020' });

  await t.db.otpChallenge.deleteMany();
  smsOutbox.length = 0;
  await api('POST', '/auth/otp/request', undefined, { phone: '9844400010' });
  const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
  tok.mother = (
    await ok(api('POST', '/auth/otp/verify', undefined, { phone: '9844400010', code }))
  ).accessToken;

  // Fees: the bus and hostel heads, each placed across three terms of four months.
  const head = async (name: string, source: string) =>
    (await ok(api('POST', '/fees/heads', tok.acc, { name, frequency: 'monthly', source }), 201))
      .id as string;
  const heads = [await head('Transport', 'transport'), await head('Hostel fee', 'hostel')];
  const inst = async (name: string, days: number) =>
    (
      await ok(
        api('POST', '/fees/installments', tok.acc, {
          yearId,
          name,
          dueOn: addDays(START, days),
        }),
        201,
      )
    ).id as string;
  term1 = await inst('Term 1', 5);
  const term2 = await inst('Term 2', 125);
  const term3 = await inst('Term 3', 245);
  for (const h of heads)
    await ok(
      api('PUT', `/fees/plan/${h}`, tok.acc, {
        yearId,
        installments: [term1, term2, term3].map((installmentId) => ({
          installmentId,
          periods: 4,
        })),
      }),
    );
});

afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('Phase 7 exit: transport', () => {
  it('the in-charge sets up the North route; the principal sets the fare; Asha rides from the 1st', async () => {
    routeId = (await ok(api('POST', '/transport/routes', tok.incharge, { name: 'North' }), 201)).id;
    const saved = await ok(
      api('PUT', `/transport/routes/${routeId}/stops`, tok.incharge, {
        stops: [
          { name: 'Station', pickupTime: '07:10', dropTime: '14:10' },
          { name: 'Market', pickupTime: '07:20', dropTime: '14:20' },
        ],
      }),
    );
    stopId = saved.stops[0].id;
    await ok(
      api('PUT', '/transport/fares', tok.principal, {
        routes: [],
        stops: [{ stopId, farePaise: FARE }],
      }),
    );
    await ok(
      api('POST', '/transport/riders', tok.office, {
        studentId: kid.asha,
        routeId,
        stopId,
        startsOn: START,
      }),
      201,
    );
    const card = await ok(api('GET', `/transport/children/${kid.asha}`, tok.mother));
    expect(card.now).toMatchObject({
      routeName: 'North',
      stopName: 'Station',
    });
  });
});

describe('Phase 7 exit: hostel', () => {
  it('the warden gives Bilal a bed; the accountant sets the room fee', async () => {
    await ok(api('POST', '/hostel/room-types', tok.warden, { name: 'Three-bed' }), 201);
    await ok(api('POST', '/hostel/blocks', tok.warden, { name: 'Mahanadi', kind: 'boys' }), 201);
    let s = await ok(api('GET', '/hostel/setup', tok.warden));
    blockId = s.blocks[0].id;
    const type = s.roomTypes[0].id;
    await ok(
      api('POST', '/hostel/rooms', tok.warden, { blockId, name: '201', roomTypeId: type, beds: 3 }),
      201,
    );
    await ok(api('PUT', `/hostel/room-types/${type}/fee`, tok.acc, { monthlyFeePaise: HOSTEL }));
    s = await ok(api('GET', '/hostel/setup', tok.warden));
    await ok(
      api('POST', '/hostel/stays', tok.warden, {
        studentId: kid.bilal,
        bedId: s.blocks[0].rooms[0].beds[0].id,
        startsOn: START,
      }),
      201,
    );
    expect((await ok(api('GET', '/hostel/setup', tok.office))).totals).toEqual({
      beds: 3,
      taken: 1,
      free: 2,
    });
  });
});

describe('Phase 7 exit: Term 1 charges the bus and the hostel', () => {
  it('Asha owes four months of fare, Bilal four months of hostel fee', async () => {
    expect(await ok(api('POST', `/fees/installments/${term1}/raise`, tok.acc))).toMatchObject({
      raised: 2,
    });
    const dues = (id: string) => ok(api('GET', `/fees/students/${id}/dues`, tok.acc));
    expect((await dues(kid.asha)).balancePaise).toBe(4 * FARE);
    expect((await dues(kid.bilal)).balancePaise).toBe(4 * HOSTEL);
  });
});

describe('Phase 7 exit: library books', () => {
  it('Asha returns a book three days late: ₹3 goes on her fees; her mother saw it on the card', async () => {
    const book = await ok(
      api('POST', '/library-books/titles', tok.librarian, {
        title: 'Malgudi Days',
        copies: { count: 2, pricePaise: 20_000 },
      }),
      201,
    );
    const loan = await ok(
      api('POST', '/library-books/loans', tok.librarian, {
        borrower: { kind: 'student', id: kid.asha },
        accessionNo: book.copyList[0].accessionNo,
      }),
      201,
    );
    await t.db.libraryLoan.update({
      where: { id: loan.id },
      data: {
        issuedOn: new Date(`${addDays(TODAY, -17)}T00:00:00Z`),
        dueOn: new Date(`${addDays(TODAY, -3)}T00:00:00Z`),
      },
    });
    const card = await ok(api('GET', `/library-books/children/${kid.asha}`, tok.mother));
    expect(card.out).toEqual([
      expect.objectContaining({ title: 'Malgudi Days', daysLate: 3, finePaise: 300 }),
    ]);
    const back = await ok(api('POST', `/library-books/loans/${loan.id}/return`, tok.librarian, {}));
    expect(back).toMatchObject({ outcome: 'returned', finePaise: 300, fineCharged: true });
    const dues = await ok(api('GET', `/fees/students/${kid.asha}/dues`, tok.acc));
    expect(dues.balancePaise).toBe(4 * FARE + 300);
  });
});

describe('Phase 7 exit: hostel nights', () => {
  it('Bilal is missing at roll-call: the principal and his father are told once', async () => {
    const rc = await ok(api('GET', `/hostel/roll-call?blockId=${blockId}`, tok.warden));
    expect(rc.boarders.map((b: { name: string }) => b.name)).toEqual(['Bilal Panda']);
    const body = {
      blockId,
      date: TODAY,
      marks: [{ studentId: kid.bilal, mark: 'absent', note: 'Not in room at 9' }],
    };
    await ok(api('PUT', '/hostel/roll-call', tok.warden, body));
    await ok(api('PUT', '/hostel/roll-call', tok.warden, body));
    expect(await notes(principalId, 'hostel.rollcall.absent')).toHaveLength(1);
    expect(await notes(parentUser.bilal, 'hostel.rollcall.absent')).toHaveLength(1);
  });

  it('the warden lets him out with his father; the gate hands him over and notes him back', async () => {
    const o = await ok(
      api('POST', '/hostel/outings', tok.warden, {
        studentId: kid.bilal,
        kind: 'outing',
        leavesAt: new Date(Date.now() + 600_000).toISOString(),
        returnsBy: new Date(Date.now() + 4 * 3600_000).toISOString(),
        reason: 'Haircut and lunch with father',
      }),
      201,
    );
    expect(o.status).toBe('approved');
    expect(o.pickup).toEqual(['Imran Khan (father)']);
    await ok(
      api('POST', `/hostel/outings/${o.id}/out`, tok.gate, { handedTo: 'Imran Khan (father)' }),
    );
    expect(await ok(api('POST', `/hostel/outings/${o.id}/back`, tok.gate))).toMatchObject({
      status: 'returned',
      late: false,
    });
  });
});

describe('Phase 7 exit: health', () => {
  it('the nurse keeps Asha’s record; the office sees only the alert line', async () => {
    await ok(
      api('PUT', `/health/students/${kid.asha}`, tok.nurse, {
        alert: 'Asthma — inhaler in school bag',
        emergency: 'Two puffs of the inhaler; call the parents.',
        conditions: 'Mild asthma since 2021',
      }),
    );
    const office = await ok(api('GET', `/health/students/${kid.asha}`, tok.office));
    expect(office).toMatchObject({
      level: 'alert',
      alert: 'Asthma — inhaler in school bag',
      profile: null,
    });
    expect(JSON.stringify(office)).not.toContain('2021');
  });

  it('Asha has a fever; sent home, her mother is told', async () => {
    const v = await ok(
      api('POST', '/health/visits', tok.nurse, {
        studentId: kid.asha,
        complaint: 'Fever 101°F',
        treatment: 'Rested, paracetamol as the parents allow',
        outcome: 'home',
      }),
      201,
    );
    expect(v.parentsTold).toBe(1);
    expect(await notes(parentUser.asha, 'health.visit')).toHaveLength(1);
  });
});

describe('Phase 7 exit: visitors', () => {
  it('the gate logs a visitor in and out', async () => {
    const v = await ok(
      api('POST', '/visitors', tok.gate, {
        name: 'Courier',
        phone: '9844411111',
        purpose: 'delivery',
        toMeet: 'Office',
        people: 1,
      }),
      201,
    );
    expect(v).toMatchObject({ date: TODAY, number: 1, outAt: null });
    expect((await ok(api('POST', `/visitors/${v.id}/out`, tok.gate))).outAt).toBeTruthy();
  });

  it('Asha leaves with her mother on a pass the office approves; the register shows Left early', async () => {
    const pass = await ok(
      api('POST', '/visitors/passes', tok.gate, {
        studentId: kid.asha,
        collector: { kind: 'guardian', guardianId: guardian.asha },
        reason: 'Fever; sent home by the nurse',
      }),
      201,
    );
    await ok(api('POST', `/visitors/passes/${pass.id}/approve`, tok.gate, {}), 403);
    await ok(api('POST', `/visitors/passes/${pass.id}/approve`, tok.office, {}));
    expect(await notes(parentUser.asha, 'visitors.pass.approved')).toHaveLength(1);
    expect((await ok(api('POST', `/visitors/passes/${pass.id}/handover`, tok.gate))).status).toBe(
      'left',
    );
    const sheet = await ok(api('GET', `/attendance/sections/${sectionId}/${TODAY}`, tok.admin));
    const row = (id: string) => sheet.rows.find((x: { studentId: string }) => x.studentId === id);
    expect(row(kid.asha).leftEarly).toMatchObject({
      with: expect.stringContaining('Sunita Panda'),
    });
    expect(row(kid.bilal).leftEarly).toBeNull();
  });
});

describe('Phase 7 exit: inventory', () => {
  it('chalk in, out to the staff room, counted short; the principal writes off the gap', async () => {
    await ok(
      api('POST', '/inventory/items', tok.store, {
        name: 'Chalk (white)',
        unit: 'box',
        reorderLevel: 10,
      }),
      201,
    );
    const item = (await ok(api('GET', '/inventory/items', tok.store))).data[0];
    await ok(
      api('POST', '/inventory/stock-in', tok.store, {
        itemId: item.id,
        qty: 50,
        unitPricePaise: 4_500,
        supplier: 'Utkal Stationers',
        billNo: 'B-4150',
        onDate: TODAY,
      }),
      201,
    );
    await ok(
      api('POST', '/inventory/issue', tok.store, {
        itemId: item.id,
        qty: 42,
        toPlace: 'Staff room',
        onDate: TODAY,
      }),
      201,
    );
    const low = await ok(api('GET', '/inventory/items?low=1', tok.store));
    expect(low.data).toEqual([expect.objectContaining({ onHand: 8, low: true })]);
    const w = await ok(
      api('POST', '/inventory/count', tok.store, {
        itemId: item.id,
        counted: 6,
        reason: 'Two boxes damp in the store',
      }),
      201,
    );
    expect(w).toMatchObject({ kind: 'adjust', qty: -2, status: 'pending' });
    await ok(
      api('POST', `/inventory/write-offs/${w.id}/decide`, tok.store, { decision: 'approve' }),
      403,
    );
    await ok(
      api('POST', `/inventory/write-offs/${w.id}/decide`, tok.principal, { decision: 'approve' }),
    );
    expect((await ok(api('GET', '/inventory/items', tok.acc))).data[0].onHand).toBe(6);
  });

  it('a broken projector is disposed of only with the principal', async () => {
    const a = await ok(
      api('POST', '/inventory/assets', tok.store, {
        name: 'Projector',
        location: 'Room 7A',
        condition: 'broken',
        pricePaise: 3_800_000,
      }),
      201,
    );
    expect(a.tag).toBe('AST-0001');
    await ok(
      api('POST', `/inventory/assets/${a.id}/dispose`, tok.store, {
        reason: 'Lamp and board burnt; repair costs more than a new one',
      }),
    );
    await ok(
      api('POST', `/inventory/assets/${a.id}/decide`, tok.office, { decision: 'approve' }),
      403,
    );
    const done = await ok(
      api('POST', `/inventory/assets/${a.id}/decide`, tok.principal, { decision: 'approve' }),
    );
    expect(done).toMatchObject({ status: 'disposed', disposedOn: TODAY });
  });
});

describe('Phase 7 exit: switching modules off', () => {
  it('each campus module answers 403 MODULE_DISABLED when off and works again when on', async () => {
    const probe: Record<string, string> = {
      transport: '/transport',
      'library-books': '/library-books/titles',
      hostel: '/hostel/setup',
      visitors: '/visitors',
      health: '/health/alerts',
      inventory: '/inventory/items',
    };
    for (const m of MODULES) {
      await setModule(t, m, false);
      const off = await api('GET', probe[m]!, tok.admin);
      expect(off.statusCode, m).toBe(403);
      expect(off.json().code, m).toBe('MODULE_DISABLED');
      await setModule(t, m, true);
      expect((await api('GET', probe[m]!, tok.admin)).statusCode, m).toBe(200);
    }
  });

  it('every step is on the audit trail', async () => {
    const count = (action: string) => t.db.auditLog.count({ where: { action } });
    for (const action of [
      'transport.rider.create',
      'hostel.rollcall.save',
      'hostel.outing.return',
      'library-books.loan.return',
      'health.visit.record',
      'visitors.pass.handover',
      'inventory.writeoff.approve',
      'inventory.asset.dispose_approve',
    ])
      expect(await count(action), action).toBeGreaterThan(0);
  });
});
