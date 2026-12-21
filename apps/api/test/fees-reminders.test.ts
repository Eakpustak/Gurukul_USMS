import { randomUUID } from 'node:crypto';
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

/** Fees slice 10: fee reminders to parents, by hand and daily (docs/modules/fees.md §13). */
let t: TestApp;
let admin: string;
let principal: string;
let acc: string;
let office: string;
let yearId: string;
const kids = {} as Record<'Asha' | 'Bilal' | 'Chitra', string>;
const parentIds: Record<string, string> = {};
const FLAG = 'fees.parent_view';

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();

const api = (method: 'GET' | 'POST' | 'PUT', url: string, token?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? bearer(token) : {}, payload });
const setFlag = async (enabled: boolean) => {
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key: FLAG } },
    data: { enabled },
  });
  await t.ctx.registry.reload();
};
const remind = (studentIds: string[], token = acc) =>
  api('POST', '/fees/reminders', token, { studentIds });

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'fees']) await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  acc = (await login(t.app, (await createUser(t.db, 'accountant')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;

  const start = addDays(TODAY, -150);
  const y = Number(start.slice(0, 4));
  yearId = (
    await api('POST', '/academic-years', admin, {
      label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
      startDate: start,
      endDate: addDays(start, 364),
      makeCurrent: true,
    })
  ).json().id;
  await api('POST', '/academics/classes/quick-setup', admin, {
    classes: [{ name: '5', sections: ['A'] }],
  });
  const cls = (await api('GET', '/academics/classes', admin)).json().data[0];
  let roll = 1;
  for (const [name, phone, app] of [
    ['Asha', '9876509911', true],
    ['Bilal', '9876509922', false],
    ['Chitra', '9876509933', true],
  ] as const) {
    const res = await api('POST', '/students', admin, {
      admittedOn: '2020-04-01',
      student: { firstName: name, gender: 'female', dob: '2015-01-01' },
      guardians: [{ name: `Parent of ${name}`, phone, relation: 'mother' }],
      enrollment: { sectionId: cls.sections[0].id, rollNo: roll++ },
    });
    expect(res.statusCode, res.body).toBe(201);
    kids[name] = res.json().id;
    if (!app) continue;
    const g = res.json().guardians[0].id;
    expect((await api('POST', `/students/guardians/${g}/access`, admin)).statusCode).toBe(200);
    await t.db.otpChallenge.deleteMany();
    smsOutbox.length = 0;
    await api('POST', '/auth/otp/request', undefined, { phone });
    const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
    const v = await api('POST', '/auth/otp/verify', undefined, { phone, code });
    expect(v.statusCode, v.body).toBe(200);
    parentIds[name] = v.json().user.id;
  }

  const tuition = (
    await api('POST', '/fees/heads', acc, { name: 'Tuition fee', frequency: 'monthly' })
  ).json().id;
  await api('PUT', `/fees/structures/${cls.id}`, acc, {
    items: [{ headId: tuition, amountPaise: 200_000 }],
  });
  const mk = async (name: string, dueOn: string) =>
    (await api('POST', '/fees/installments', acc, { yearId, name, dueOn })).json().id as string;
  const t1 = await mk('Term 1', addDays(start, 10));
  const t2 = await mk('Term 2', addDays(TODAY, 3));
  await api('PUT', `/fees/plan/${tuition}`, acc, {
    yearId,
    installments: [
      { installmentId: t1, periods: 6 },
      { installmentId: t2, periods: 6 },
    ],
  });
  for (const id of [t1, t2])
    expect((await api('POST', `/fees/installments/${id}/raise`, acc)).statusCode).toBe(200);
  // Chitra has paid Term 1.
  const p = await api('POST', '/fees/payments', acc, {
    studentId: kids.Chitra,
    yearId,
    amountPaise: 1_200_000,
    mode: 'cash',
    idempotencyKey: randomUUID(),
  });
  expect(p.statusCode, p.body).toBe(201);
});
afterAll(async () => {
  await setFlag(false);
  await resetSchoolData(t.db);
  await t.close();
});

describe('fees: reminders by hand', () => {
  it('are refused while parents cannot see fees', async () => {
    expect((await remind([kids.Asha])).statusCode).toBe(409);
    const d = (await api('GET', '/fees/reports/defaulters', acc)).json();
    expect(d).toMatchObject({ canRemind: false, parentViewOn: false });
  });

  it('go to parents who use the app, for what is overdue; others are listed as skipped', async () => {
    await setFlag(true);
    expect((await api('GET', '/fees/reports/defaulters', acc)).json().canRemind).toBe(true);
    const res = await remind([kids.Asha, kids.Bilal, kids.Chitra]);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().sent).toBe(1);
    expect(res.json().skipped).toEqual(
      expect.arrayContaining([
        { studentId: kids.Bilal, reason: 'no_parent_app' },
        { studentId: kids.Chitra, reason: 'nothing_owed' },
      ]),
    );
    const n = await t.db.notification.findFirst({
      where: { userId: parentIds.Asha, type: 'fees.reminder' },
    });
    expect(n?.title).toBe('Fee reminder for Asha');
    expect(n?.body).toContain('₹12,000 is overdue (Term 1');
    // Opens the parent home on this child's Fees card.
    expect(n?.link).toBe(`/family?child=${kids.Asha}#fees.child`);
    const d = (await api('GET', '/fees/reports/defaulters', acc)).json();
    expect(
      d.data.find((r: { studentId: string }) => r.studentId === kids.Asha).lastRemindedAt,
    ).toBeTruthy();
  });

  it('a child is reminded at most once in 7 days; office staff cannot send', async () => {
    const again = (await remind([kids.Asha])).json();
    expect(again).toEqual({ sent: 0, skipped: [{ studentId: kids.Asha, reason: 'recent' }] });
    expect((await remind([kids.Asha], office)).statusCode).toBe(403);
    expect(await t.db.feeReminder.count({ where: { studentId: kids.Asha } })).toBe(1);
  });
});

describe('fees: daily reminders', () => {
  it('only the principal sets the schedule; overdue reminders are at least 7 days apart', async () => {
    const base = { concessionApproval: true, concessionStacking: 'stack' };
    expect(
      (
        await api('PUT', '/fees/settings', principal, {
          ...base,
          reminders: { beforeDays: 3, overdueEveryDays: 3 },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await api('PUT', '/fees/settings', acc, {
          ...base,
          reminders: { beforeDays: 3, overdueEveryDays: 7 },
        })
      ).statusCode,
    ).toBe(403);
    const ok = await api('PUT', '/fees/settings', principal, {
      ...base,
      reminders: { beforeDays: 3, overdueEveryDays: 7 },
    });
    expect(ok.json().reminders).toEqual({ beforeDays: 3, overdueEveryDays: 7 });
  });

  it('reminds days before a due date, respecting the 7-day limit', async () => {
    await tenant.run(t.schoolId, () => t.ctx.scheduler.runNow('fees.reminders'));
    const chitra = await t.db.feeReminder.findMany({ where: { studentId: kids.Chitra } });
    expect(chitra).toHaveLength(1);
    expect(chitra[0]).toMatchObject({ kind: 'before_due', amountPaise: 1_200_000 });
    expect(chitra[0]!.text).toContain('Term 2 is due on');
    // Asha was reminded today by hand: nothing more.
    expect(await t.db.feeReminder.count({ where: { studentId: kids.Asha } })).toBe(1);
  });

  it('the scheduler runs a job once per school and day, not before 09:00 IST', async () => {
    const tomorrow = addDays(TODAY, 1);
    const early = new Date(`${tomorrow}T07:00:00+05:30`);
    await t.ctx.scheduler.tick(undefined, early);
    const runs = () =>
      t.db.scheduledRun.count({
        where: {
          schoolId: t.schoolId,
          job: 'fees.reminders',
          day: new Date(`${tomorrow}T00:00:00Z`),
        },
      });
    expect(await runs()).toBe(0);
    const later = new Date(`${tomorrow}T10:00:00+05:30`);
    await t.ctx.scheduler.tick(undefined, later);
    await t.ctx.scheduler.tick(undefined, later);
    expect(await runs()).toBe(1);
  });
});
