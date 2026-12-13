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

/** Visitors slice 1 (visitors.md): the gate register. */
let t: TestApp;
let gate: string;
let office: string;
let principal: string;
let teacher: string;

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const api = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: object) =>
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
const since = new Date();
const audits = (action: string) =>
  t.db.auditLog.findMany({ where: { action, at: { gte: since } }, orderBy: { at: 'asc' } });
const visitor = (over: object = {}) => ({
  name: '  Ramesh   Kulkarni ',
  phone: '+91 98220 33333',
  purpose: 'meeting',
  toMeet: 'Principal',
  people: 1,
  ...over,
});

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  await setModule(t, 'visitors', true);
  gate = (await login(t.app, (await createUser(t.db, 'gate_security')).email)).token;
  office = (await login(t.app, (await createUser(t.db, 'admin_staff')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'class_teacher')).email)).token;
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('visitors — the gate register (slice 1)', () => {
  let first: string;
  let second: string;

  it('gate security checks visitors in with numbers per day, a photo and only the last 4 of an ID', async () => {
    const a = await ok(
      api(
        'POST',
        '/visitors',
        gate,
        visitor({
          idType: 'aadhaar',
          idLast4: ' 1234 ',
          purposeNote: 'About the annual day',
          photo: { fileName: 'gate.png', file: PNG },
        }),
      ),
      201,
    );
    expect(a).toMatchObject({
      date: todayIst(),
      number: 1,
      name: 'Ramesh Kulkarni',
      phone: '9822033333',
      purpose: 'meeting',
      purposeNote: 'About the annual day',
      toMeet: 'Principal',
      idType: 'aadhaar',
      idLast4: '1234',
      outAt: null,
    });
    expect(a.photoUrl).toMatch(/^\/api\/v1\/files\//);
    expect(a.recordedBy).toBeTruthy();
    first = a.id;

    const b = await ok(
      api(
        'POST',
        '/visitors',
        office,
        visitor({ name: 'Courier', purpose: 'delivery', toMeet: 'Office', people: 2 }),
      ),
      201,
    );
    expect(b).toMatchObject({ number: 2, idType: null, idLast4: null, photoUrl: null });
    second = b.id;

    // The photo is a core.files row owned by the visit.
    const file = await t.db.storedFile.findFirst({ where: { ownerType: 'visitor_visit' } });
    expect(file?.ownerId).toBe(first);
  });

  it('refuses a full ID number, an ID type without digits, and a bad mobile', async () => {
    const full = await api(
      'POST',
      '/visitors',
      gate,
      visitor({ idType: 'aadhaar', idLast4: '123456789012' }),
    );
    expect(full.statusCode).toBe(400);
    expect(full.json().errors[0].path).toContain('idLast4');
    const half = await api('POST', '/visitors', gate, visitor({ idType: 'pan' }));
    expect(half.statusCode).toBe(400);
    expect(half.json().errors[0].path).toContain('idLast4');
    const noType = await api('POST', '/visitors', gate, visitor({ idLast4: '9876' }));
    expect(noType.statusCode).toBe(400);
    const phone = await api('POST', '/visitors', gate, visitor({ phone: '12345' }));
    expect(phone.statusCode).toBe(400);
    expect(await t.db.visitorVisit.count()).toBe(2);
  });

  it('lists the day with inside first and counts people; search by name, mobile or number', async () => {
    const day = await ok(api('GET', '/visitors', gate));
    expect(day).toMatchObject({ date: todayIst(), inside: 3, left: 0 });
    expect(day.visits.map((v: { number: number }) => v.number)).toEqual([2, 1]);
    const byName = await ok(api('GET', '/visitors?q=kulk', office));
    expect(byName.visits.map((v: { id: string }) => v.id)).toEqual([first]);
    const byPhone = await ok(api('GET', '/visitors?q=98220%2033', office));
    expect(byPhone.visits).toHaveLength(2);
    const byNumber = await ok(api('GET', '/visitors?q=%232', office));
    expect(byNumber.visits.map((v: { id: string }) => v.id)).toEqual([second]);
    const other = await ok(api('GET', '/visitors?date=2020-01-01', principal));
    expect(other).toEqual({ date: '2020-01-01', inside: 0, left: 0, visits: [] });
  });

  it('corrects details while inside, then checks out once; corrections stop after leaving', async () => {
    const fixed = await ok(
      api('PATCH', `/visitors/${first}`, gate, { toMeet: 'Mrs Rao, Class 5A', people: 2 }),
    );
    expect(fixed).toMatchObject({ toMeet: 'Mrs Rao, Class 5A', people: 2, idLast4: '1234' });
    const clear = await ok(
      api('PATCH', `/visitors/${first}`, gate, { idType: null, idLast4: null }),
    );
    expect(clear).toMatchObject({ idType: null, idLast4: null });
    const half = await api('PATCH', `/visitors/${first}`, gate, { idType: 'pan' });
    expect(half.statusCode).toBe(400);

    const out = await ok(api('POST', `/visitors/${first}/out`, gate));
    expect(out.outAt).toBeTruthy();
    const again = await api('POST', `/visitors/${first}/out`, office);
    expect(again.statusCode).toBe(409);
    expect(again.json().reason).toBe('checked_out');
    const late = await api('PATCH', `/visitors/${first}`, gate, { people: 3 });
    expect(late.statusCode).toBe(409);

    const day = await ok(api('GET', '/visitors', gate));
    expect(day).toMatchObject({ inside: 2, left: 2 });
    expect(day.visits.map((v: { id: string }) => v.id)).toEqual([second, first]);
  });

  it('audits by visit number and purpose only, never name, phone or ID', async () => {
    const ins = await audits('visitors.visit.in');
    expect(ins).toHaveLength(2);
    expect(ins[0]!.after).toMatchObject({ number: 1, purpose: 'meeting', photo: true });
    expect(await audits('visitors.visit.update')).toHaveLength(2);
    expect(await audits('visitors.visit.out')).toHaveLength(1);
    const text = JSON.stringify(
      await t.db.auditLog.findMany({
        where: { action: { startsWith: 'visitors.' }, at: { gte: since } },
      }),
    );
    expect(text).not.toContain('Kulkarni');
    expect(text).not.toContain('9822033333');
    expect(text).not.toContain('1234"');
  });

  it('teachers and anyone signed out can not see or write the register', async () => {
    expect((await api('GET', '/visitors', teacher)).statusCode).toBe(403);
    expect((await api('POST', '/visitors', teacher, visitor())).statusCode).toBe(403);
    expect((await api('POST', `/visitors/${second}/out`, teacher)).statusCode).toBe(403);
    expect((await api('GET', '/visitors')).statusCode).toBe(401);
    // Gate security sees nothing else.
    expect((await api('GET', '/students', gate)).statusCode).toBe(403);
  });
});
