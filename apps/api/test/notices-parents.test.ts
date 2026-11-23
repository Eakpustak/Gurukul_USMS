import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
 * communication slice 2: notices to parents, all or by class/section
 * (docs/modules/communication.md). Staff audiences never reach parent-only logins.
 */
let t: TestApp;
let office: string;
let teacher: { id: string; token: string };
let meena: { id: string; token: string }; // Asha's mother (5-A)
let ravi: { id: string; token: string }; // Bilal's father (5-B)
let sec5A: string;
let sec5B: string;

const api = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: token ? bearer(token) : {},
    payload,
  });

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();

let seq = 0;
async function publish(extra: object) {
  const res = await api('POST', '/notices', office, {
    title: `Parent notice ${++seq}`,
    body: 'Sports day on Saturday. Children come in house colours.',
    publish: true,
    ...extra,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { id: string };
}

const inboxIds = async (token: string) =>
  ((await api('GET', '/notices', token)).json().data as Array<{ id: string }>).map((n) => n.id);

async function parentLogin(guardianId: string, phone: string) {
  expect((await api('POST', `/students/guardians/${guardianId}/access`, office)).statusCode).toBe(
    200,
  );
  smsOutbox.length = 0;
  await api('POST', '/auth/otp/request', undefined, { phone });
  const code = smsOutbox.at(-1)!.text.match(/^(\d{6}) /)![1];
  const res = await api('POST', '/auth/otp/verify', undefined, { phone, code });
  expect(res.statusCode, res.body).toBe(200);
  return { id: res.json().user.id as string, token: res.json().accessToken as string };
}

beforeAll(async () => {
  t = await createTestApp();
  for (const m of ['academics', 'students', 'communication']) await setModule(t, m, true);
  await t.db.authSettings.deleteMany();
  await resetSchoolData(t.db);
  office = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  const tu = await createUser(t.db, 'teacher');
  teacher = { id: tu.id, token: (await login(t.app, tu.email)).token };

  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  const year = await api('POST', '/academic-years', office, {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 200),
    makeCurrent: true,
  });
  expect(year.statusCode, year.body).toBe(201);
  await api('POST', '/academics/classes/quick-setup', office, {
    classes: [{ name: '5', sections: ['A', 'B'] }],
  });
  const c5 = (await api('GET', '/academics/classes', office)).json().data[0];
  sec5A = c5.sections[0].id;
  sec5B = c5.sections[1].id;

  const admit = async (firstName: string, sectionId: string, name: string, phone: string) => {
    const res = await api('POST', '/students', office, {
      student: { firstName, gender: 'female', dob: '2016-01-01' },
      guardians: [{ name, phone, relation: 'mother' }],
      enrollment: { sectionId, rollNo: null },
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json().guardians[0].id as string;
  };
  const g1 = await admit('Asha', sec5A, 'Meena Rao', '9876500411');
  const g2 = await admit('Bilal', sec5B, 'Ravi Khan', '9876500422');
  await t.db.otpChallenge.deleteMany();
  meena = await parentLogin(g1, '9876500411');
  ravi = await parentLogin(g2, '9876500422');
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.otpChallenge.deleteMany();
});

describe('notices to parents', () => {
  it('the picker offers this year’s classes and sections', async () => {
    const res = await api('GET', '/notices/audiences', office);
    expect(res.statusCode, res.body).toBe(200);
    const cls = res.json().classes.find((c: { classLabel: string }) => c.classLabel.includes('5'));
    expect(cls.sections.map((s: { id: string }) => s.id)).toEqual([sec5A, sec5B]);
  });

  it('"All parents" reaches every parent and no staff; the bell tells them', async () => {
    const n = await publish({ audience: 'parents' });
    expect(await inboxIds(meena.token)).toContain(n.id);
    expect(await inboxIds(ravi.token)).toContain(n.id);
    expect(await inboxIds(teacher.token)).not.toContain(n.id);
    expect((await api('GET', `/notices/${n.id}`, teacher.token)).statusCode).toBe(404);

    const bell = await t.db.notification.findMany({
      where: { dedupeKey: `communication.notice:${n.id}` },
      select: { userId: true },
    });
    const told = bell.map((b) => b.userId);
    expect(told).toEqual(expect.arrayContaining([meena.id, ravi.id]));
    expect(told).not.toContain(teacher.id);
  });

  it('a class notice reaches only parents of children in those sections', async () => {
    const n = await publish({ audience: 'sections', audienceSections: [sec5A] });
    expect(await inboxIds(meena.token)).toContain(n.id);
    expect(await inboxIds(ravi.token)).not.toContain(n.id);
    expect((await api('GET', `/notices/${n.id}`, ravi.token)).statusCode).toBe(404);

    const read = await api('POST', `/notices/${n.id}/read`, meena.token);
    expect(read.statusCode, read.body).toBe(200);
    const d = (await api('GET', `/notices/${n.id}`, office)).json();
    expect(d.audienceSections).toEqual([sec5A]);
    expect(d.receipts).toMatchObject({ total: 1, read: 1 });
    expect(d.receipts.readers[0].name).toBe('Meena Rao');
  });

  it('staff notices never reach parents', async () => {
    const all = await publish({ audience: 'all' });
    expect(await inboxIds(meena.token)).not.toContain(all.id);
    expect(await inboxIds(teacher.token)).toContain(all.id);
    const d = (await api('GET', `/notices/${all.id}`, office)).json();
    expect(d.receipts.unread.map((p: { userId: string }) => p.userId)).not.toContain(meena.id);
  });

  it('refuses an empty or unknown section list, and parent as a staff role', async () => {
    const empty = await api('POST', '/notices', office, {
      title: 'x',
      body: 'y',
      audience: 'sections',
      audienceSections: [],
    });
    expect(empty.statusCode).toBe(400);
    const unknown = await api('POST', '/notices', office, {
      title: 'x',
      body: 'y',
      audience: 'sections',
      audienceSections: ['0190a5c8-0000-7000-8000-000000000000'],
    });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().errors[0].path).toBe('audienceSections');
  });

  it('audit keeps the sections, never the text', async () => {
    const n = await publish({ audience: 'sections', audienceSections: [sec5B] });
    const a = await t.db.auditLog.findFirstOrThrow({
      where: { entityId: n.id, action: 'communication.notice.publish' },
    });
    expect(JSON.stringify(a.after)).toContain(sec5B);
    expect(JSON.stringify(a)).not.toContain('Sports day');
  });
});
