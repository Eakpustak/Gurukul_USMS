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

/** Hostel slices 1–4 (hostel.md §13): beds, monthly fees through fees, roll-call, outings. */
let t: TestApp;
let admin: string;
let warden: string;
let accountant: string;
let principal: string;
let principalId: string;
let office: string;
let gate: string;
let yearId: string;
let classId: string;
let sectionId: string;
let i1: string;
let hostelHead: string;
let blockId: string;
const beds: Record<string, string> = {};
const kids = {} as Record<'asha' | 'bilal' | 'chitra' | 'divya', string>;
const guardianOf: Record<string, string> = {};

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
const START = monthStart(TODAY, -4);
const m = (i: number) => monthStart(START, i).slice(0, 7);

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.body ? res.json() : null;
};
const setup = () => ok(api('GET', '/hostel/setup', warden));

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  for (const k of ['academics', 'students', 'fees', 'hostel']) await setModule(t, k, true);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  warden = (await login(t.app, (await createUser(t.db, 'warden')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  const p = await createUser(t.db, 'principal');
  principalId = p.id;
  principal = (await login(t.app, p.email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  gate = (await login(t.app, (await createUser(t.db, 'gate_security')).email)).token;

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
      classes: [{ name: '9', sections: ['A'] }],
    }),
  );
  const cls = (await ok(api('GET', `/academics/classes?yearId=${yearId}`, admin))).data[0];
  classId = cls.id;
  sectionId = cls.sections[0].id;
  let n = 1;
  for (const name of ['asha', 'bilal', 'chitra', 'divya'] as const) {
    const first = name[0]!.toUpperCase() + name.slice(1);
    const res = await ok(
      api('POST', '/students', admin, {
        admittedOn: addDays(START, -30),
        student: { firstName: first, lastName: 'Test', gender: 'female', dob: '2011-05-02' },
        guardians: [
          {
            name: `${first} Parent`,
            relation: 'mother',
            phone: `98222000${n++}0`,
            isPrimary: true,
          },
        ],
        enrollment: { sectionId },
      }),
      201,
    );
    kids[name] = res.id;
    guardianOf[name] = res.guardians[0].id;
  }
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('hostel — rooms and beds (slice 1)', () => {
  it('the warden sets up blocks, rooms and beds; the accountant sets the fee', async () => {
    await ok(api('POST', '/hostel/room-types', office, { name: 'Three-bed' }), 403);
    await ok(api('POST', '/hostel/room-types', warden, { name: 'Three-bed' }), 201);
    await ok(api('POST', '/hostel/room-types', warden, { name: 'Dorm' }), 201);
    await ok(api('POST', '/hostel/room-types', warden, { name: 'dorm ' }), 201); // names differ by case only: allowed
    await ok(api('POST', '/hostel/blocks', warden, { name: 'Ganga', kind: 'girls' }), 201);
    let s = await setup();
    blockId = s.blocks[0].id;
    const [three, dorm] = ['Three-bed', 'Dorm'].map(
      (x) => s.roomTypes.find((r: { name: string }) => r.name === x).id,
    );
    await ok(
      api('POST', '/hostel/rooms', warden, { blockId, name: '101', roomTypeId: three, beds: 3 }),
      201,
    );
    await ok(
      api('POST', '/hostel/rooms', warden, { blockId, name: '101', roomTypeId: three, beds: 1 }),
      400,
    );
    await ok(
      api('POST', '/hostel/rooms', warden, { blockId, name: '102', roomTypeId: dorm, beds: 2 }),
      201,
    );
    await ok(
      api('PUT', `/hostel/room-types/${three}/fee`, warden, { monthlyFeePaise: 300_000 }),
      403,
    );
    await ok(
      api('PUT', `/hostel/room-types/${three}/fee`, accountant, { monthlyFeePaise: 300_000 }),
    );
    s = await setup();
    for (const r of s.blocks[0].rooms) for (const b of r.beds) beds[`${r.name}${b.label}`] = b.id;
    expect(Object.keys(beds).sort()).toEqual(['101A', '101B', '101C', '102A', '102B']);
    expect(s.totals).toEqual({ beds: 5, taken: 0, free: 5 });
    expect(s.roomTypes.find((r: { name: string }) => r.name === 'Three-bed').monthlyFeePaise).toBe(
      300_000,
    );
  });
});

describe('hostel — stays (slice 2)', () => {
  it('one bed per student and one student per bed; moves and ends keep history', async () => {
    await ok(
      api('POST', '/hostel/stays', warden, {
        studentId: kids.asha,
        bedId: beds['101A'],
        startsOn: START,
      }),
      201,
    );
    const b = await ok(
      api('POST', '/hostel/stays', warden, {
        studentId: kids.bilal,
        bedId: beds['101B'],
        startsOn: `${m(1)}-15`,
      }),
      201,
    );
    await ok(
      api('POST', '/hostel/stays', warden, {
        studentId: kids.chitra,
        bedId: beds['101A'],
        startsOn: TODAY,
      }),
      409,
    );
    await ok(
      api('POST', '/hostel/stays', warden, {
        studentId: kids.asha,
        bedId: beds['101C'],
        startsOn: TODAY,
      }),
      409,
    );
    await ok(
      api('POST', '/hostel/stays', office, {
        studentId: kids.chitra,
        bedId: beds['101C'],
        startsOn: TODAY,
      }),
      403,
    );
    const moved = await ok(
      api('POST', `/hostel/stays/${b.id}/move`, warden, {
        bedId: beds['101C'],
        from: `${m(2)}-11`,
      }),
    );
    expect(moved.bed).toMatchObject({ room: '101', label: 'C' });
    await ok(
      api('POST', `/hostel/stays/${moved.id}/end`, warden, {
        endsOn: `${m(3)}-20`,
        reason: 'Became a day scholar',
      }),
    );
    await ok(
      api('POST', '/hostel/stays', warden, {
        studentId: kids.divya,
        bedId: beds['102A'],
        startsOn: START,
      }),
      201,
    );
    const all = await ok(api('GET', '/hostel/stays?view=all', office));
    expect(all.data).toHaveLength(4);
    const now = await ok(api('GET', '/hostel/stays', office));
    expect(now.data.map((x: { student: { id: string } }) => x.student.id).sort()).toEqual(
      [kids.asha, kids.divya].sort(),
    );
    expect((await setup()).totals).toEqual({ beds: 5, taken: 2, free: 3 });
  });
});

describe('hostel — fees (slice 2, hostel.md §13 (2))', () => {
  it('raises each boarder’s months at the room type’s fee; no fee set → skipped', async () => {
    hostelHead = (
      await ok(
        api('POST', '/fees/heads', accountant, {
          name: 'Hostel fee',
          frequency: 'monthly',
          source: 'hostel',
        }),
        201,
      )
    ).id;
    await ok(
      api('POST', '/fees/heads', accountant, {
        name: 'Boarding',
        frequency: 'monthly',
        source: 'hostel',
      }),
      400,
    );
    await ok(
      api('PUT', `/fees/structures/${classId}`, accountant, {
        items: [{ headId: hostelHead, amountPaise: 1 }],
      }),
      400,
    );
    i1 = (
      await ok(
        api('POST', '/fees/installments', accountant, {
          yearId,
          name: 'Term 1',
          dueOn: addDays(START, 5),
        }),
        201,
      )
    ).id;
    const i2 = (
      await ok(
        api('POST', '/fees/installments', accountant, {
          yearId,
          name: 'Term 2',
          dueOn: addDays(START, 125),
        }),
        201,
      )
    ).id;
    const i3 = (
      await ok(
        api('POST', '/fees/installments', accountant, {
          yearId,
          name: 'Term 3',
          dueOn: addDays(START, 245),
        }),
        201,
      )
    ).id;
    await ok(
      api('PUT', `/fees/plan/${hostelHead}`, accountant, {
        yearId,
        installments: [
          { installmentId: i1, periods: 4 },
          { installmentId: i2, periods: 4 },
          { installmentId: i3, periods: 4 },
        ],
      }),
    );
    const p = await ok(api('GET', `/fees/installments/${i1}/raise`, accountant));
    const lines = (k: keyof typeof kids) =>
      p.toRaise.find((d: { studentId: string }) => d.studentId === kids[k])?.lines;
    expect(lines('asha')).toEqual([
      expect.objectContaining({ name: 'Hostel fee', periods: 4, amountPaise: 300_000 }),
    ]);
    // Bilal: from the middle of month 2 to month 4, every month in full.
    expect(lines('bilal')).toEqual([expect.objectContaining({ periods: 3, amountPaise: 300_000 })]);
    expect(p.skipped.find((d: { studentId: string }) => d.studentId === kids.divya).reason).toBe(
      'no_hostel_fee',
    );
    expect(lines('chitra')).toBeUndefined();
    const r = await ok(api('POST', `/fees/installments/${i1}/raise`, accountant));
    expect(r.raised).toBe(2);
    const again = await ok(api('GET', `/fees/installments/${i1}/raise`, accountant));
    expect(again.raisedCount).toBe(2);
  });
});

describe('hostel — night roll-call (slice 3)', () => {
  it('the warden marks tonight; a missing boarder is flagged to the principal once', async () => {
    const rc = await ok(api('GET', `/hostel/roll-call?blockId=${blockId}`, warden));
    expect(rc.boarders.map((b: { name: string }) => b.name)).toEqual(['Asha Test', 'Divya Test']);
    const body = {
      blockId,
      date: TODAY,
      marks: [
        { studentId: kids.asha, mark: 'present' },
        { studentId: kids.divya, mark: 'absent', note: 'Not in room at 9' },
      ],
    };
    await ok(api('PUT', '/hostel/roll-call', principal, body), 403);
    await ok(
      api('PUT', '/hostel/roll-call', warden, {
        ...body,
        marks: [{ studentId: kids.chitra, mark: 'present' }],
      }),
      400,
    );
    const saved = await ok(api('PUT', '/hostel/roll-call', warden, body));
    expect(saved).toMatchObject({ taken: true });
    await ok(api('PUT', '/hostel/roll-call', warden, body));
    const alerts = await t.db.notification.findMany({
      where: { type: 'hostel.rollcall.absent', userId: principalId },
    });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.title).toContain('Divya Test');
    expect(
      (await ok(api('GET', `/hostel/roll-call?blockId=${blockId}`, principal))).boarders[1].mark,
    ).toBe('absent');
  });
});

describe('hostel — outings (slice 4)', () => {
  it('a parent asks, the warden approves, the gate hands over to the pickup list, late back is flagged', async () => {
    await ok(api('POST', `/students/guardians/${guardianOf.asha}/access`, admin));
    await t.db.otpChallenge.deleteMany();
    smsOutbox.length = 0;
    await api('POST', '/auth/otp/request', undefined, { phone: '9822200010' });
    const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
    const parent = (
      await ok(api('POST', '/auth/otp/verify', undefined, { phone: '9822200010', code }))
    ).accessToken;

    const leaves = new Date(Date.now() + 3600_000).toISOString();
    const returnsBy = new Date(Date.now() + 5 * 3600_000).toISOString();
    const ask = {
      studentId: kids.asha,
      kind: 'outing',
      leavesAt: leaves,
      returnsBy,
      reason: 'Dentist visit',
    };
    await ok(api('POST', '/hostel/outings', parent, { ...ask, studentId: kids.divya }), 404);
    const o = await ok(api('POST', '/hostel/outings', parent, ask), 201);
    expect(o).toMatchObject({ status: 'requested', askedVia: 'parent' });
    await ok(api('POST', '/hostel/outings', parent, ask), 409);
    expect((await ok(api('GET', '/hostel/outings', warden))).counts.waiting).toBe(1);
    await ok(api('POST', `/hostel/outings/${o.id}/decide`, parent, { decision: 'approve' }), 403);
    const a = await ok(
      api('POST', `/hostel/outings/${o.id}/decide`, warden, { decision: 'approve' }),
    );
    expect(a.pickup).toEqual(['Asha Parent (mother)']);
    await ok(
      api('POST', `/hostel/outings/${o.id}/out`, gate, { handedTo: 'Someone Else (uncle)' }),
      400,
    );
    const out = await ok(
      api('POST', `/hostel/outings/${o.id}/out`, gate, { handedTo: 'Asha Parent (mother)' }),
    );
    expect(out).toMatchObject({ status: 'out', handedTo: 'Asha Parent (mother)', late: false });
    // The time to be back passes while out.
    await t.db.hostelOuting.update({
      where: { id: o.id },
      data: {
        leavesAt: new Date(Date.now() - 4 * 3600_000),
        returnsBy: new Date(Date.now() - 60_000),
      },
    });
    expect((await ok(api('GET', '/hostel/outings?view=out', warden))).counts).toMatchObject({
      out: 1,
      late: 1,
    });
    const back = await ok(api('POST', `/hostel/outings/${o.id}/back`, gate));
    expect(back).toMatchObject({ status: 'returned', late: true });
    const told = await t.db.notification.findMany({
      where: { type: { startsWith: 'hostel.outing.' } },
      select: { type: true },
    });
    expect(new Set(told.map((x) => x.type))).toEqual(
      new Set([
        'hostel.outing.requested',
        'hostel.outing.approved',
        'hostel.outing.out',
        'hostel.outing.returned',
      ]),
    );

    const card = await ok(api('GET', `/hostel/children/${kids.asha}`, parent));
    expect(card.stay).toMatchObject({ block: 'Ganga', room: '101', bed: 'A', since: START });
    expect(card.outings[0]).toMatchObject({ id: o.id, status: 'returned', late: true });
    await ok(api('GET', `/hostel/children/${kids.divya}`, parent), 404);
    await ok(api('GET', '/hostel/stays', parent), 403);
  });
});
