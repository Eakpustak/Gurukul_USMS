import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetSchoolData,
  type TestApp,
} from './helpers.js';

let t: TestApp;
let admin: string;
let principal: string;
let teacher: string;
const startedAt = new Date();

beforeAll(async () => {
  t = await createTestApp();
  // Years are global, so this file starts from an empty table (each run has its own schema).
  await resetSchoolData(t.db);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;
});
afterAll(() => t.close());

const call = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  token: string,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(token), payload });

describe('core.settings — school profile', () => {
  it('returns the profile, created from SCHOOL_NAME on first read', async () => {
    const res = await call('GET', '/settings/school', admin);
    expect(res.statusCode).toBe(200);
    expect(res.json().name).toBeTruthy();
  });

  it('updates the profile, normalises blanks to null, and audits before/after', async () => {
    const res = await call('PATCH', '/settings/school', admin, {
      name: 'Sunrise Public School',
      udiseCode: '21010203040',
      email: 'Office@Sunrise.in',
      website: '',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      name: 'Sunrise Public School',
      udiseCode: '21010203040',
      email: 'office@sunrise.in',
      website: null,
    });
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'settings.profile.update' },
      orderBy: { at: 'desc' },
    });
    expect((audit?.after as { name: string }).name).toBe('Sunrise Public School');

    const boot = await call('GET', '/system/bootstrap', teacher);
    expect(boot.json().settings.school.name).toBe('Sunrise Public School');
  });

  it('stores the board, and rejects one we do not know', async () => {
    const ok = await call('PATCH', '/settings/school', admin, {
      board: 'state',
      boardName: 'BSE Odisha',
    });
    expect(ok.json()).toMatchObject({ board: 'state', boardName: 'BSE Odisha' });
    const bad = await call('PATCH', '/settings/school', admin, { board: 'ib' });
    expect(bad.statusCode).toBe(400);
  });

  it('rejects a malformed UDISE+ code with a field error', async () => {
    const res = await call('PATCH', '/settings/school', admin, { udiseCode: '123' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('VALIDATION_ERROR');
  });

  it('principal can read but not edit; teacher can do neither', async () => {
    expect((await call('GET', '/settings/school', principal)).statusCode).toBe(200);
    const edit = await call('PATCH', '/settings/school', principal, { name: 'Nope' });
    expect(edit.statusCode).toBe(403);
    expect(edit.json().required).toBe('settings:profile:manage');
    expect((await call('GET', '/settings/school', teacher)).statusCode).toBe(403);
  });
});

describe('core.settings — academic years', () => {
  let first: string;
  let second: string;

  it('bootstrap has no current year before one exists', async () => {
    const boot = await call('GET', '/system/bootstrap', admin);
    expect(boot.json().settings.academicYear).toBeNull();
  });

  it('the first year added becomes current automatically', async () => {
    const res = await call('POST', '/academic-years', admin, {
      label: '2026-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ label: '2026-27', isCurrent: true });
    first = res.json().id;
    const boot = await call('GET', '/system/bootstrap', teacher);
    expect(boot.json().settings.academicYear).toEqual({ id: first, label: '2026-27' });
  });

  it('a later year is added without taking over', async () => {
    const res = await call('POST', '/academic-years', admin, {
      label: '2027-28',
      startDate: '2027-04-01',
      endDate: '2028-03-31',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().isCurrent).toBe(false);
    second = res.json().id;
  });

  it('rejects overlapping dates, duplicate labels, and end before start', async () => {
    const overlap = await call('POST', '/academic-years', admin, {
      label: '2028-29',
      startDate: '2028-03-01',
      endDate: '2029-03-31',
    });
    expect(overlap.statusCode).toBe(409);
    expect(overlap.json().detail).toContain('2027-28');

    const dup = await call('POST', '/academic-years', admin, {
      label: '2026-27',
      startDate: '2030-04-01',
      endDate: '2031-03-31',
    });
    expect(dup.statusCode).toBe(409);

    const backwards = await call('POST', '/academic-years', admin, {
      label: '2031-32',
      startDate: '2032-03-31',
      endDate: '2031-04-01',
    });
    expect(backwards.statusCode).toBe(400);
  });

  it('switching the current year leaves exactly one current, audited', async () => {
    const res = await call('POST', `/academic-years/${second}/current`, admin);
    expect(res.statusCode).toBe(200);
    const list = (await call('GET', '/academic-years', admin)).json().data as Array<{
      id: string;
      isCurrent: boolean;
    }>;
    expect(list.filter((y) => y.isCurrent).map((y) => y.id)).toEqual([second]);
    expect(list.map((y) => y.id)).toEqual([second, first]); // newest first
    const audit = await t.db.auditLog.findFirst({
      where: { action: 'settings.year.current', entityId: second },
    });
    expect(audit?.before).toEqual({ current: '2026-27' });
    expect(audit?.after).toEqual({ current: '2027-28' });
  });

  it('editing dates is overlap-checked against other years only', async () => {
    const ok = await call('PATCH', `/academic-years/${first}`, admin, { endDate: '2027-03-30' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().endDate).toBe('2027-03-30');
    const clash = await call('PATCH', `/academic-years/${first}`, admin, {
      endDate: '2027-06-30',
    });
    expect(clash.statusCode).toBe(409);
  });

  it('principal can list years but not change them', async () => {
    expect((await call('GET', '/academic-years', principal)).statusCode).toBe(200);
    expect((await call('POST', `/academic-years/${first}/current`, principal)).statusCode).toBe(
      403,
    );
  });
});

describe('core.settings — school logo', () => {
  /** 1×1 PNG. */
  const file =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

  it('Super Admin sets one logo, anyone signed in gets a working link', async () => {
    expect((await call('GET', '/settings/logo', teacher)).json()).toEqual({ url: null });
    const body = { fileName: 'logo.png', file };
    expect((await call('PUT', '/settings/logo', teacher, body)).statusCode).toBe(403);
    expect((await call('PUT', '/settings/logo', principal, body)).statusCode).toBe(403);
    const set = await call('PUT', '/settings/logo', admin, body);
    expect(set.statusCode, set.body).toBe(200);
    const { url } = (await call('GET', '/settings/logo', teacher)).json() as { url: string };
    const img = await t.app.inject({ method: 'GET', url });
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect((await t.app.inject({ method: 'GET', url: '/api/v1/settings/logo' })).statusCode).toBe(
      401,
    );
  });

  it('takes PNG and JPG only, because PDFs print nothing else', async () => {
    const webp = Buffer.concat([Buffer.from('RIFF0000WEBP'), Buffer.alloc(20)]).toString('base64');
    const res = await call('PUT', '/settings/logo', admin, { fileName: 'l.webp', file: webp });
    expect(res.statusCode).toBe(400);
    expect(res.json().detail).toBe('Use a PNG or JPG image.');
    // The one already there stays.
    expect((await call('GET', '/settings/logo', admin)).json().url).toEqual(expect.any(String));
  });

  it('removing it needs the same permission and is audited, once', async () => {
    expect((await call('DELETE', '/settings/logo', principal)).statusCode).toBe(403);
    for (let i = 0; i < 2; i++)
      expect((await call('DELETE', '/settings/logo', admin)).json()).toEqual({ url: null });
    expect((await call('GET', '/settings/logo', teacher)).json()).toEqual({ url: null });
    const audit = await t.db.auditLog.findMany({
      where: { action: { startsWith: 'settings.logo.' }, at: { gte: startedAt } },
      orderBy: { at: 'asc' },
    });
    expect(audit.map((a) => a.action)).toEqual(['settings.logo.set', 'settings.logo.remove']);
  });
});
