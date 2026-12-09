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

/** Staff leave slice 1 (docs/modules/leave.md, rules §13). */
let t: TestApp;
let admin: string;
let principal: { token: string; id: string };
let office: string;
let teacher: { token: string; id: string };
let otherTeacher: string;
let parentless: string;
let yearId: string;
const staff: Record<string, string> = {};
const type: Record<string, string> = {};

const TODAY = todayIst();
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** The Monday at least a week ahead. */
const MON = (() => {
  let d = addDays(TODAY, 7);
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDays(d, 1);
  return d;
})();
const TUE = addDays(MON, 1);
const WED = addDays(MON, 2);
const SUN = addDays(MON, -1);
const api = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const bell = (userId: string, type: string) =>
  t.db.notification.findMany({ where: { userId, type } });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['staff', 'leave']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  await t.db.staffLeave.deleteMany();
  await t.db.staffLeaveType.deleteMany();
  await t.db.staff.deleteMany();
  await t.db.notification.deleteMany({ where: { type: { startsWith: 'leave.' } } });
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  const pu = await createUser(t.db, 'principal');
  principal = { token: (await login(t.app, pu.email)).token, id: pu.id };
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  const tu = await createUser(t.db, 'teacher');
  teacher = { token: (await login(t.app, tu.email)).token, id: tu.id };
  const ou = await createUser(t.db, 'teacher');
  otherTeacher = (await login(t.app, ou.email)).token;
  parentless = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;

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

  for (const [name, userId] of [
    ['Meena', tu.id],
    ['Ravi', ou.id],
    ['Asha', pu.id],
    ['Gopal', null],
  ] as const) {
    const s = await api('POST', '/staff', admin, {
      firstName: name,
      gender: 'female',
      designation: 'TGT',
    });
    expect(s.statusCode, s.body).toBe(201);
    staff[name] = s.json().id;
    if (userId) await t.db.staff.update({ where: { id: s.json().id }, data: { userId } });
  }
});
afterAll(async () => {
  await t?.close();
});

describe('leave types', () => {
  it('the office adds the starters and its own types; teachers can only read them', async () => {
    const st = await api('POST', '/leave/types/starters', office);
    expect(st.statusCode, st.body).toBe(200);
    expect(st.json().data.map((x: { name: string }) => x.name)).toEqual([
      'Casual leave',
      'Sick leave',
      'Earned leave',
    ]);
    // Running it again adds nothing.
    expect((await api('POST', '/leave/types/starters', office)).json().data).toHaveLength(3);
    for (const x of st.json().data) type[x.name] = x.id;

    const dup = await api('POST', '/leave/types', office, { name: 'casual LEAVE', daysPerYear: 5 });
    expect(dup.statusCode).toBe(400);
    expect(dup.json().errors[0].path).toBe('name');
    const cl = await api('PATCH', `/leave/types/${type['Casual leave']}`, office, {
      daysPerYear: 2,
    });
    expect(cl.json().daysPerYear).toBe(2);
    expect(
      (await api('POST', '/leave/types', teacher.token, { name: 'Study leave', daysPerYear: 5 }))
        .statusCode,
    ).toBe(403);
    expect((await api('GET', '/leave/types', teacher.token)).json().data).toHaveLength(3);
  });
});

describe('asking for leave', () => {
  it('a teacher asks for their own; school days only; the principal is told', async () => {
    const opts = (await api('GET', '/leave/options', teacher.token)).json();
    expect(opts).toMatchObject({
      me: { id: staff.Meena },
      canApplyForOthers: false,
      canApprove: false,
      canManageTypes: false,
    });
    expect(opts.staff).toHaveLength(1);

    const res = await api('POST', '/leave/requests', teacher.token, {
      typeId: type['Casual leave'],
      fromDate: MON,
      toDate: WED,
      reason: 'Family function in the village.',
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      staffId: staff.Meena,
      days: 3,
      status: 'pending',
      canDecide: false,
      canCancel: true,
    });
    const told = await bell(principal.id, 'leave.request.created');
    expect(told).toHaveLength(1);
    expect(JSON.stringify(told)).not.toContain('village');

    // For someone else: refused; overlapping: refused; Sunday only: no school days.
    expect(
      (
        await api('POST', '/leave/requests', teacher.token, {
          staffId: staff.Ravi,
          typeId: type['Sick leave'],
          fromDate: MON,
          toDate: MON,
        })
      ).statusCode,
    ).toBe(403);
    const clash = await api('POST', '/leave/requests', teacher.token, {
      typeId: type['Sick leave'],
      fromDate: TUE,
      toDate: TUE,
    });
    expect(clash.statusCode).toBe(409);
    const sunday = await api('POST', '/leave/requests', teacher.token, {
      typeId: type['Sick leave'],
      fromDate: SUN,
      toDate: SUN,
    });
    expect(sunday.statusCode).toBe(400);
    expect(sunday.json().errors[0].path).toBe('toDate');
    const halfSpan = await api('POST', '/leave/requests', teacher.token, {
      typeId: type['Sick leave'],
      fromDate: MON,
      toDate: TUE,
      halfDay: 'first',
    });
    expect(halfSpan.statusCode).toBe(400);
  });

  it('holidays inside a range are not counted; two halves of one day can both be asked', async () => {
    const h = await api('POST', `/academic-years/${yearId}/holidays`, office, {
      title: 'Local festival',
      startDate: addDays(MON, 8),
      endDate: addDays(MON, 8),
      type: 'festival',
    });
    expect(h.statusCode, h.body).toBe(201);
    const r = await api('POST', '/leave/requests', office, {
      staffId: staff.Ravi,
      typeId: type['Sick leave'],
      fromDate: addDays(MON, 7),
      toDate: addDays(MON, 9),
    });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().days).toBe(2);

    const first = await api('POST', '/leave/requests', office, {
      staffId: staff.Gopal,
      typeId: type['Casual leave'],
      fromDate: MON,
      toDate: MON,
      halfDay: 'first',
    });
    expect(first.json().days).toBe(0.5);
    const second = await api('POST', '/leave/requests', office, {
      staffId: staff.Gopal,
      typeId: type['Casual leave'],
      fromDate: MON,
      toDate: MON,
      halfDay: 'second',
    });
    expect(second.statusCode, second.body).toBe(201);
    const again = await api('POST', '/leave/requests', office, {
      staffId: staff.Gopal,
      typeId: type['Casual leave'],
      fromDate: MON,
      toDate: MON,
      halfDay: 'first',
    });
    expect(again.statusCode).toBe(409);
  });

  it('teachers see only their own leave; reasons stay with the person and approvers', async () => {
    const mine = (await api('GET', '/leave/requests', teacher.token)).json().data;
    expect(mine.map((x: { staffId: string }) => x.staffId)).toEqual([staff.Meena]);
    expect(mine[0].reason).toBe('Family function in the village.');
    expect((await api('GET', '/leave/requests', otherTeacher)).json().data).toHaveLength(1);
    expect(
      (await api('GET', `/leave/requests?staffId=${staff.Meena}`, otherTeacher)).json().data,
    ).toEqual([]);
    expect(
      (await api('GET', `/leave/balance?staffId=${staff.Meena}`, otherTeacher)).statusCode,
    ).toBe(403);
    // An accountant without a staff record sees nothing and can't ask without choosing someone.
    expect((await api('GET', '/leave/requests', parentless)).json().data).toEqual([]);
    expect(
      (
        await api('POST', '/leave/requests', parentless, {
          typeId: type['Sick leave'],
          fromDate: MON,
          toDate: MON,
        })
      ).statusCode,
    ).toBe(400);
    const all = (await api('GET', '/leave/requests', principal.token)).json().data;
    expect(all).toHaveLength(4);
  });
});

describe('deciding', () => {
  it('only the principal decides; days beyond the balance are without pay', async () => {
    const [req] = (
      await api('GET', `/leave/requests?staffId=${staff.Meena}`, principal.token)
    ).json().data;
    expect(req.canDecide).toBe(true);
    expect((await api('POST', `/leave/requests/${req.id}/approve`, office, {})).statusCode).toBe(
      403,
    );
    const ok = await api('POST', `/leave/requests/${req.id}/approve`, principal.token, {
      note: 'Enjoy the function',
    });
    expect(ok.statusCode, ok.body).toBe(200);
    // Casual leave is 2 days a year; 3 asked → 1 without pay.
    expect(ok.json()).toMatchObject({ status: 'approved', days: 3, unpaidDays: 1 });
    expect(await bell(teacher.id, 'leave.request.approved')).toHaveLength(1);
    expect(
      (await api('POST', `/leave/requests/${req.id}/approve`, principal.token, {})).statusCode,
    ).toBe(409);

    const bal = (await api('GET', '/leave/balance', teacher.token)).json();
    expect(bal.data.find((x: { typeName: string }) => x.typeName === 'Casual leave')).toEqual(
      expect.objectContaining({ allowed: 2, taken: 2, unpaid: 1, waiting: 0, left: 0 }),
    );
  });

  it('declining needs a reason; the principal never decides their own leave', async () => {
    const [ravi] = (
      await api('GET', `/leave/requests?staffId=${staff.Ravi}`, principal.token)
    ).json().data;
    expect(
      (await api('POST', `/leave/requests/${ravi.id}/decline`, principal.token, { note: '' }))
        .statusCode,
    ).toBe(400);
    const no = await api('POST', `/leave/requests/${ravi.id}/decline`, principal.token, {
      note: 'Exams that week',
    });
    expect(no.json()).toMatchObject({ status: 'declined', decisionNote: 'Exams that week' });

    const own = await api('POST', '/leave/requests', principal.token, {
      typeId: type['Earned leave'],
      fromDate: addDays(MON, 14),
      toDate: addDays(MON, 14),
    });
    expect(own.statusCode, own.body).toBe(201);
    expect(own.json().canDecide).toBe(false);
    expect(
      (await api('POST', `/leave/requests/${own.json().id}/approve`, principal.token, {}))
        .statusCode,
    ).toBe(403);
    // The school owner (all permissions) can approve the principal's leave.
    expect(
      (await api('POST', `/leave/requests/${own.json().id}/approve`, admin, {})).statusCode,
    ).toBe(200);
  });

  it('cancelling: the person while waiting; approved leave only by the principal', async () => {
    const w = await api('POST', '/leave/requests', teacher.token, {
      typeId: type['Sick leave'],
      fromDate: addDays(MON, 21),
      toDate: addDays(MON, 21),
    });
    const c = await api('POST', `/leave/requests/${w.json().id}/cancel`, teacher.token, {});
    expect(c.json().status).toBe('cancelled');
    expect(
      (await api('POST', `/leave/requests/${w.json().id}/cancel`, teacher.token, {})).statusCode,
    ).toBe(409);

    const [approved] = (await api('GET', '/leave/requests?status=approved', teacher.token)).json()
      .data;
    expect(approved.canCancel).toBe(false);
    expect(
      (await api('POST', `/leave/requests/${approved.id}/cancel`, teacher.token, {})).statusCode,
    ).toBe(403);
    const back = await api('POST', `/leave/requests/${approved.id}/cancel`, principal.token, {
      note: 'Function postponed',
    });
    expect(back.json().status).toBe('cancelled');
    expect(await bell(teacher.id, 'leave.request.cancelled')).toHaveLength(1);
    const bal = (await api('GET', '/leave/balance', teacher.token)).json();
    expect(bal.data.find((x: { typeName: string }) => x.typeName === 'Casual leave')).toEqual(
      expect.objectContaining({ taken: 0, unpaid: 0, left: 2 }),
    );

    // Audited in order, never with the reason.
    const trail = await t.db.auditLog.findMany({
      where: { entity: 'leave_request', entityId: approved.id },
      orderBy: { at: 'asc' },
    });
    expect(trail.map((e) => e.action)).toEqual([
      'leave.request.create',
      'leave.request.approve',
      'leave.request.cancel',
    ]);
    expect(JSON.stringify(trail)).not.toContain('village');
  });

  it('is off when the module is off', async () => {
    await setModule(t, 'leave', false);
    expect((await api('GET', '/leave/options', office)).statusCode).toBe(403);
    await setModule(t, 'leave', true);
  });
});
