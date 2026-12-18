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

/** Service book (docs/modules/service-book.md, rules §13). */
let t: TestApp;
const SINCE = new Date();
let admin: string;
let principal: string;
let office: string;
let accountant: string;
let teacher: { token: string; id: string };
let meena: string;
let ravi: string;
const TODAY = todayIst();
const MONTH = TODAY.slice(0, 7);
const prevMonth = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.toISOString().slice(0, 7);
};
const api = (method: 'GET' | 'POST', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const ok = async (p: ReturnType<typeof api>, code = 200) => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(code);
  return res.json();
};

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['staff', 'payroll', 'service-book']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  accountant = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  const tu = await createUser(t.db, 'teacher');
  teacher = { token: (await login(t.app, tu.email)).token, id: tu.id };
  const add = async (firstName: string, joinedOn: string) =>
    (
      await ok(
        api('POST', '/staff', admin, {
          firstName,
          gender: 'female',
          designation: 'TGT',
          joinedOn,
        }),
        201,
      )
    ).id as string;
  meena = await add('Meena', '2019-06-15');
  ravi = await add('Ravi', '2021-07-01');
  await t.db.staff.update({ where: { id: meena }, data: { userId: tu.id } });
  // Two salaries: the second is an increment.
  const setup = await ok(api('GET', '/payroll/setup', accountant));
  const basic = setup.heads.find((h: { isBasic: boolean }) => h.isBasic).id;
  for (const [fromMonth, amountPaise, note] of [
    [prevMonth(MONTH, 13), 3_000_000, null],
    [prevMonth(MONTH, 1), 3_300_000, 'Annual increment'],
  ] as const)
    await ok(
      api('POST', '/payroll/salaries', accountant, {
        staffId: meena,
        fromMonth,
        note,
        lines: [{ headId: basic, amountPaise }],
      }),
      201,
    );
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('service book', () => {
  it('joining from the staff record and salary changes from payroll, oldest first', async () => {
    const b = await ok(api('GET', `/service-book/staff/${meena}`, office));
    expect(b.staff).toMatchObject({ name: 'Meena', joinedOn: '2019-06-15', leftOn: null });
    expect(b).toMatchObject({ canWrite: true, canWriteDisciplinary: false });
    expect(b.lines.map((l: { kind: string; title: string }) => [l.kind, l.title])).toEqual([
      ['joined', 'Joined as TGT'],
      ['salary', 'Salary set at ₹30,000 a month'],
      ['salary', 'Increment: ₹30,000 → ₹33,000 a month'],
    ]);
    expect(b.lines[2].details).toContain('Annual increment');
    const list = await ok(api('GET', '/service-book/staff', principal));
    expect(list.data.map((s: { name: string }) => s.name)).toEqual(
      expect.arrayContaining(['Meena', 'Ravi']),
    );
    await ok(api('GET', `/service-book/staff/${meena}`, accountant), 403);
  });

  it('office writes posts, trainings and awards; only the principal writes disciplinary', async () => {
    await ok(
      api('POST', `/service-book/staff/${meena}/entries`, office, {
        kind: 'post',
        onDate: '2023-04-01',
        title: 'Promoted to Senior TGT',
        orderRef: 'GV/2023/14',
      }),
      201,
    );
    await ok(
      api('POST', `/service-book/staff/${meena}/entries`, office, {
        kind: 'training',
        onDate: '2024-05-20',
        title: 'CBSE capacity building: assessment',
        details: 'Two days, Bhubaneswar',
      }),
      201,
    );
    await ok(
      api('POST', `/service-book/staff/${meena}/entries`, office, {
        kind: 'disciplinary',
        onDate: '2024-08-01',
        title: 'Warning',
      }),
      403,
    );
    await ok(
      api('POST', `/service-book/staff/${meena}/entries`, office, {
        kind: 'award',
        onDate: '2099-01-01',
        title: 'Best teacher',
      }),
      400,
    );
    const d = await ok(
      api('POST', `/service-book/staff/${meena}/entries`, principal, {
        kind: 'disciplinary',
        onDate: '2024-08-01',
        title: 'Written warning for late register',
      }),
      201,
    );
    const audit = await t.db.auditLog.findFirstOrThrow({
      where: { entityId: d.id, at: { gte: SINCE } },
    });
    expect(audit.after).toMatchObject({ kind: 'disciplinary', title: '(disciplinary)' });
    const b = await ok(api('GET', `/service-book/staff/${meena}`, principal));
    expect(b.lines.map((l: { kind: string }) => l.kind)).toEqual([
      'joined',
      'post',
      'training',
      'disciplinary',
      'salary',
      'salary',
    ]);
    const list = await ok(api('GET', '/service-book/staff', principal));
    expect(list.data.find((s: { id: string }) => s.id === meena).entries).toBe(3);
  });

  it('wrong lines are struck out with a reason, never deleted; disciplinary ones by the principal', async () => {
    let b = await ok(api('GET', `/service-book/staff/${meena}`, office));
    const training = b.lines.find((l: { kind: string }) => l.kind === 'training');
    const disc = b.lines.find((l: { kind: string }) => l.kind === 'disciplinary');
    await ok(
      api('POST', `/service-book/entries/${disc.id}/strike`, office, { reason: 'Not right' }),
      403,
    );
    await ok(
      api('POST', `/service-book/entries/${training.id}/strike`, office, { reason: '' }),
      400,
    );
    await ok(
      api('POST', `/service-book/entries/${training.id}/strike`, office, {
        reason: 'Wrong year, entered again',
      }),
    );
    await ok(
      api('POST', `/service-book/entries/${training.id}/strike`, office, { reason: 'Again' }),
      409,
    );
    b = await ok(api('GET', `/service-book/staff/${meena}`, office));
    const struck = b.lines.find((l: { id: string }) => l.id === training.id);
    expect(struck.struck).toMatchObject({ reason: 'Wrong year, entered again' });
  });

  it('staff see their own book only, read-only; relieving shows once they leave', async () => {
    const mine = await ok(api('GET', '/service-book/me', teacher.token));
    expect(mine).toMatchObject({ staff: { id: meena }, canWrite: false });
    expect(mine.lines.some((l: { kind: string }) => l.kind === 'disciplinary')).toBe(true);
    await ok(api('GET', `/service-book/staff/${ravi}`, teacher.token), 403);
    await ok(
      api('POST', `/service-book/staff/${meena}/entries`, teacher.token, {
        kind: 'award',
        onDate: '2024-01-01',
        title: 'Self',
      }),
      403,
    );
    await t.db.staff.update({
      where: { id: ravi },
      data: { status: 'left', leftOn: new Date(`${TODAY}T00:00:00Z`) },
    });
    const b = await ok(api('GET', `/service-book/staff/${ravi}`, office));
    expect(b.lines.at(-1)).toMatchObject({ kind: 'left', title: 'Relieved', onDate: TODAY });
    expect(b.staff.active).toBe(false);
  });
});
