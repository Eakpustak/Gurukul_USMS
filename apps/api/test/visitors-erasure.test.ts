import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import { tenant } from '../src/platform/tenant.js';
import { yearBefore } from '../src/modules/visitors/services/erasure.service.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  setModule,
  type TestApp,
} from './helpers.js';

/** Visitors slice 4 (visitors.md §13 (4)): visitors' details erased a year after the visit. */
let t: TestApp;
let gate: string;

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const TODAY = todayIst();
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) =>
  ymd(new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000));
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
const run = () => tenant.run(t.schoolId, () => t.ctx.scheduler.runNow('visitors.erase'));
const checkIn = async (name: string, extra: object = {}) =>
  (
    await ok(
      api('POST', '/visitors', gate, {
        name,
        phone: '9844400001',
        purpose: 'meeting',
        purposeNote: 'About Riya in Class 3',
        toMeet: 'Mrs Rao',
        people: 1,
        idType: 'aadhaar',
        idLast4: '1234',
        ...extra,
      }),
      201,
    )
  ).id as string;
const moveTo = (id: string, day: string) =>
  t.db.visitorVisit.update({ where: { id }, data: { visitDate: new Date(`${day}T00:00:00Z`) } });

beforeAll(async () => {
  t = await createTestApp();
  await resetSchoolData(t.db);
  await setModule(t, 'visitors', true);
  gate = (await login(t.app, (await createUser(t.db, 'gate_security')).email)).token;
});
afterAll(async () => {
  await resetSchoolData(t.db);
  await t.close();
});

describe('visitors — erasure after a year (slice 4)', () => {
  let old: string;
  let edge: string;
  let recent: string;

  it('erases name, mobile, whom, note, ID and photo of visits a year old; counts stay', async () => {
    old = await checkIn('Old Visitor', { photo: { fileName: 'v.png', file: PNG } });
    await ok(api('POST', `/visitors/${old}/out`, gate));
    edge = await checkIn('Edge Visitor');
    recent = await checkIn('Recent Visitor');
    const photo = (await t.db.visitorVisit.findUnique({ where: { id: old } }))!.photoFileId!;
    const key = (await t.db.storedFile.findUnique({ where: { id: photo } }))!.key;
    const cutoff = ymd(yearBefore(TODAY));
    await moveTo(old, addDays(cutoff, -30));
    await moveTo(edge, cutoff);
    await moveTo(recent, addDays(cutoff, 1));

    await run();

    const rows = await t.db.visitorVisit.findMany({ orderBy: { createdAt: 'asc' } });
    for (const r of rows.slice(0, 2)) {
      expect(r).toMatchObject({
        name: null,
        phone: null,
        toMeet: null,
        purposeNote: null,
        idType: null,
        idLast4: null,
        photoFileId: null,
        purpose: 'meeting',
        people: 1,
      });
      expect(r.erasedAt).toBeTruthy();
    }
    expect(rows[0]!.outAt).toBeTruthy();
    expect(rows[2]).toMatchObject({ name: 'Recent Visitor', phone: '9844400001', erasedAt: null });

    // The photo is gone for good: row marked and renamed, bytes removed.
    const file = await t.db.storedFile.findUnique({ where: { id: photo } });
    expect(file?.deletedAt).toBeTruthy();
    expect(file?.originalName).toBe('erased');
    await expect(t.ctx.files.storage.get(key)).rejects.toThrow();
  });

  it('shows erased visits in the day register without details and refuses changes', async () => {
    const day = await ok(api('GET', `/visitors?date=${ymd(yearBefore(TODAY))}`, gate));
    expect(day.visits).toEqual([
      expect.objectContaining({ id: edge, erased: true, name: null, phone: null, toMeet: null }),
    ]);
    expect(day.inside).toBe(1);
    const fix = await api('PATCH', `/visitors/${edge}`, gate, { people: 2 });
    expect(fix.statusCode).toBe(409);
    expect(fix.json().reason).toBe('erased');
    expect((await api('POST', `/visitors/${edge}/out`, gate)).statusCode).toBe(409);
    // Search never finds erased visitors.
    const found = await ok(api('GET', `/visitors?date=${ymd(yearBefore(TODAY))}&q=Edge`, gate));
    expect(found.visits).toEqual([]);
  });

  it('audits only counts, and runs again without erasing anything more', async () => {
    const before = await t.db.auditLog.findMany({
      where: { action: 'visitors.visit.erase', at: { gte: since } },
    });
    expect(before).toHaveLength(1);
    expect(before[0]!.after).toMatchObject({ count: 2, photos: 1 });
    await run();
    expect(
      await t.db.auditLog.count({ where: { action: 'visitors.visit.erase', at: { gte: since } } }),
    ).toBe(1);
    expect((await t.db.visitorVisit.findUnique({ where: { id: recent } }))!.name).toBe(
      'Recent Visitor',
    );
  });

  it('the database refuses a half-erased visit', async () => {
    await expect(
      t.db.visitorVisit.update({ where: { id: recent }, data: { erasedAt: new Date() } }),
    ).rejects.toThrow(/vis_visits_erased/);
    await expect(
      t.db.visitorVisit.update({ where: { id: recent }, data: { name: null } }),
    ).rejects.toThrow(/vis_visits_details/);
  });
});
