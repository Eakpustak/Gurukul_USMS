import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPushQueue,
  notify,
  type PushQueue,
} from '../src/modules/core-notifications/index.js';
import {
  ALL_PUSH_LINES,
  GENERAL_LINE,
  PUSH_TRANSLATIONS,
  pushLine,
} from '../src/modules/core-notifications/services/push-text.js';
import { upsertOperator } from '../src/platform-admin/service.js';
import { tenant } from '../src/platform/tenant.js';
import { provisionSchool } from '../src/provision.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  PASSWORD,
  TEST_SCHOOL,
  type TestApp,
} from './helpers.js';

/** Push notifications to the Android app (ADR-030 (8)), with a pretend Firebase. */
let t: TestApp;
let queue: PushQueue;
let schoolB: string;
let schoolName: string;
const OTHER = 'push-other';
const APP = 'https://localhost';
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const KEY_FILE = {
  type: 'service_account',
  project_id: 'gurukul-test',
  client_email: 'push@gurukul-test.iam.gserviceaccount.com',
  private_key: privateKey,
  token_uri: 'https://evil.example/token',
};

interface Sent {
  token: string;
  notification: { title: string; body: string };
  data: { n: string; s: string };
}
const sent: Sent[] = [];
const asked: string[] = [];
/** What Firebase answers for a phone; everything else is accepted. */
const answers = new Map<string, () => Response>();
const problem = (status: number, code?: string) => () =>
  new Response(
    JSON.stringify({ error: { status: 'X', details: code ? [{ errorCode: code }] : [] } }),
    { status },
  );

const phone = () => `fcm-${randomBytes(24).toString('hex')}`;
async function appUser(school = TEST_SCHOOL, schoolId?: string, role = 'teacher') {
  const u = await createUser(t.db, role, schoolId);
  return { id: u.id, email: u.email, ...(await appLogin(u.email, school)) };
}
async function appLogin(email: string, school = TEST_SCHOOL) {
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/v1/auth/mobile/login',
    headers: { origin: APP, 'x-school': school },
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode, res.body).toBe(200);
  const b = res.json() as { accessToken: string; refreshToken: string };
  return { token: b.accessToken, refreshToken: b.refreshToken };
}
const put = (token: string, fcm: string) =>
  t.app.inject({
    method: 'PUT',
    url: '/api/v1/notifications/phone',
    headers: bearer(token),
    payload: { token: fcm },
  });
const tell = (userIds: string[], type = 'homework.homework.set', extra = {}) =>
  tenant.run(t.schoolId, () =>
    notify(t.db, {
      userIds,
      type,
      title: 'Aarav: fever, sent home',
      body: 'Temperature 102',
      link: '/family',
      ...extra,
    }),
  );
const waiting = () => t.db.pushMessage.count();

beforeAll(async () => {
  t = await createTestApp();
  schoolB = await provisionSchool(t.db, t.ctx.registry, { slug: OTHER, name: 'Other School' });
  await t.ctx.registry.reload();
  t.ctx.schools.invalidate();
  schoolName = (await t.ctx.schools.byId(t.schoolId))!.name;
  queue = createPushQueue(t.ctx);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await t?.db.platformService.deleteMany({ where: { kind: 'push' } });
  await t?.close();
});

let cookie: string;
const console_ = (method: 'GET' | 'PUT' | 'POST', url: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1/platform${url}`,
    headers: { 'x-usms-platform': '1' },
    cookies: { usms_platform: cookie },
    payload,
  });

beforeEach(async () => {
  sent.length = 0;
  asked.length = 0;
  answers.clear();
  vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
    asked.push(String(url));
    if (String(url) === 'https://oauth2.googleapis.com/token')
      return new Response(JSON.stringify({ access_token: 'google', expires_in: 3600 }));
    if (String(url) !== 'https://fcm.googleapis.com/v1/projects/gurukul-test/messages:send')
      throw new Error(`unexpected request to ${String(url)}`);
    const { message, validate_only } = JSON.parse(String(init?.body)) as {
      message: Sent;
      validate_only?: boolean;
    };
    if (validate_only) return new Response('{}');
    const answer = answers.get(message.token);
    if (answer) return answer();
    sent.push(message);
    return new Response('{}');
  });
  await t.db.pushDevice.deleteMany();
});
afterEach(() => vi.unstubAllGlobals());

describe('setting it up in the console', () => {
  beforeAll(async () => {
    const email = `op.push.${Date.now()}@eakpustak.test`;
    const made = await upsertOperator(t.db, email, 'Push Operator');
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/platform/login',
      headers: { 'x-usms-platform': '1' },
      payload: { email, password: made.temporaryPassword },
    });
    cookie = res.cookies.find((c) => c.name === 'usms_platform')!.value;
    await console_('POST', '/me/password', {
      current: made.temporaryPassword,
      next: 'console-pass-2026',
    });
  });

  it('without it nothing is sent and nothing piles up', async () => {
    const u = await appUser();
    await put(u.token, phone());
    await tell([u.id]);
    expect(await waiting()).toBe(1);
    expect(await queue.drain()).toBe(0);
    expect(await waiting()).toBe(0);
    expect(asked).toEqual([]);
  });

  it('takes only a Firebase key file, for every school at once, and never gives the key back', async () => {
    for (const secret of ['nonsense', '{}', undefined])
      expect((await console_('PUT', '/services/push', { settings: {}, secret })).statusCode).toBe(
        400,
      );
    const save = (more = {}) =>
      console_('PUT', '/services/push', {
        settings: {},
        secret: JSON.stringify(KEY_FILE),
        ...more,
      });
    expect((await save({ schoolId: t.schoolId })).statusCode).toBe(409);
    const res = await save();
    expect(res.statusCode, res.body).toBe(200);
    const list = await console_('GET', '/services');
    expect(list.body).toContain('gurukul-test');
    expect(list.body).not.toContain('PRIVATE KEY');
    const row = await t.db.platformService.findFirstOrThrow({ where: { kind: 'push' } });
    expect(JSON.stringify(row)).not.toContain('PRIVATE KEY');
    const own = await console_('GET', `/services?schoolId=${t.schoolId}`);
    expect(own.json().data.map((s: { kind: string }) => s.kind)).not.toContain('push');
  });

  it('checks the key with Firebase without sending anything, at Google’s own address', async () => {
    const res = await console_('POST', '/services/push/test', {});
    expect(res.statusCode, res.body).toBe(200);
    expect(sent).toEqual([]);
    expect(asked.some((u) => u.includes('evil.example'))).toBe(false);
  });
});

describe('sending', () => {
  it('tells the phone something is new, without saying what', async () => {
    const u = await appUser();
    const p = phone();
    expect((await put(u.token, p)).statusCode).toBe(200);
    await tell([u.id], 'health.visit');
    expect(await queue.drain()).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      token: p,
      // Health to parents says it is about health, and nothing more (decided 2026-12-21).
      notification: { title: schoolName, body: 'There’s a health update about your child.' },
    });
    expect(JSON.stringify(sent[0])).not.toMatch(/Aarav|fever|Temperature|family|sick/i);
    expect(await waiting()).toBe(0);

    // After the tap the app asks for the rest, and only its own person can.
    const get = (token: string) =>
      t.app.inject({ url: `/api/v1/notifications/${sent[0]!.data.n}`, headers: bearer(token) });
    expect((await get(u.token)).json()).toMatchObject({
      title: 'Aarav: fever, sent home',
      link: '/family',
    });
    expect((await get((await appUser()).token)).statusCode).toBe(404);
  });

  it('is undone with the change, and repeats are not sent twice', async () => {
    const u = await appUser();
    await put(u.token, phone());
    await tenant
      .run(t.schoolId, () =>
        t.db.$transaction(async (tx) => {
          await notify(tx, { userIds: [u.id], type: 'fees.reminder', title: 'x' });
          throw new Error('undo');
        }),
      )
      .catch(() => undefined);
    expect(await waiting()).toBe(0);
    await tell([u.id], 'fees.reminder', { dedupeKey: 'once' });
    await tell([u.id], 'fees.reminder', { dedupeKey: 'once' });
    expect(await waiting()).toBe(1);
    expect((await Promise.all([queue.drain(), createPushQueue(t.ctx).drain()])).sort()).toEqual([
      0, 1,
    ]);
    expect(sent).toHaveLength(1);
  });

  it('skips what was read meanwhile and what is a day old', async () => {
    const u = await appUser();
    await put(u.token, phone());
    await tell([u.id]);
    await t.db.notification.updateMany({ where: { userId: u.id }, data: { readAt: new Date() } });
    expect(await queue.drain()).toBe(0);
    await tell([u.id]);
    expect(await queue.drain(new Date(Date.now() + 25 * 3600_000))).toBe(0);
    expect(await waiting()).toBe(0);
  });

  it('tries again later when Firebase is busy, then gives up', async () => {
    const u = await appUser();
    const p = phone();
    await put(u.token, p);
    answers.set(p, problem(503, 'UNAVAILABLE'));
    await tell([u.id]);
    let at = Date.now();
    expect(await queue.drain(new Date(at))).toBe(0);
    expect(await waiting()).toBe(1);
    // Not yet due.
    answers.delete(p);
    expect(await queue.drain(new Date(at + 5_000))).toBe(0);
    expect(await queue.drain(new Date(at + 60_000))).toBe(1);

    answers.set(p, problem(503, 'UNAVAILABLE'));
    await tell([u.id]);
    for (let i = 0; i < 8; i++) await queue.drain(new Date((at += 3 * 3600_000)));
    expect(await waiting()).toBe(0);
    expect(await t.db.pushDevice.count()).toBe(1);
  });

  it('forgets a phone that no longer has the app', async () => {
    const u = await appUser();
    const p = phone();
    await put(u.token, p);
    answers.set(p, problem(404, 'UNREGISTERED'));
    await tell([u.id]);
    await queue.drain();
    expect(await t.db.pushDevice.count()).toBe(0);
    expect(await waiting()).toBe(0);
  });
});

describe('whose phone it is', () => {
  it('only the app’s own sign-ins have one; a new address replaces the old', async () => {
    const u = await appUser();
    const web = (await login(t.app, u.email)).token;
    expect((await put(web, phone())).statusCode).toBe(409);
    const p = phone();
    await put(u.token, phone());
    await put(u.token, p);
    await tell([u.id]);
    await queue.drain();
    expect(sent.map((m) => m.token)).toEqual([p]);
  });

  it('keeps working after the app refreshes, and stops at sign-out', async () => {
    const u = await appUser();
    await put(u.token, phone());
    const next = randomBytes(32).toString('base64url');
    const headers = { origin: APP, 'x-school': TEST_SCHOOL };
    const r = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mobile/refresh',
      headers,
      payload: { refreshToken: u.refreshToken, nextToken: next },
    });
    expect(r.statusCode).toBe(200);
    await tell([u.id]);
    expect(await queue.drain()).toBe(1);
    await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mobile/logout',
      headers,
      payload: { refreshToken: next },
    });
    await tell([u.id]);
    expect(await queue.drain()).toBe(0);
    expect(await t.db.pushDevice.count()).toBe(0);
  });

  it('stops for a disabled login', async () => {
    const u = await appUser();
    await put(u.token, phone());
    await tell([u.id]);
    await t.db.user.update({ where: { id: u.id }, data: { status: 'disabled' } });
    expect(await queue.drain()).toBe(0);
  });

  it('a phone passed on to someone at another school leaves the first one', async () => {
    const a = await appUser();
    const b = await appUser(OTHER, schoolB);
    const p = phone();
    await put(a.token, p);
    expect((await put(b.token, p)).statusCode).toBe(200);
    await tell([a.id]);
    expect(await queue.drain()).toBe(0);
    await tenant.run(schoolB, () => notify(t.db, { userIds: [b.id], type: 'x.y', title: 'Hi' }));
    expect(await queue.drain()).toBe(1);
    expect(sent[0]!.notification.title).toBe('Other School');
  });

  it('another school sees neither phones nor queue', async () => {
    const a = await appUser();
    await put(a.token, phone());
    await tell([a.id]);
    const seen = await tenant.run(schoolB, async () => [
      await t.db.pushDevice.count(),
      await t.db.pushMessage.count(),
    ]);
    expect(seen).toEqual([0, 0]);
  });
});

it('a kind of notification nobody listed gets the general line', () => {
  for (const type of [
    'health.suggestion.asked',
    'privacy.request.decided',
    'hostel.rollcall.absent',
    'new.thing',
  ])
    expect(pushLine(type)).toBe(GENERAL_LINE);
  // Parents' health notices name the area only; the nurse's keep the general line.
  expect(pushLine('health.visit')).toBe('There’s a health update about your child.');
  expect(pushLine('health.suggestion.declined')).toBe('There’s a health update about your child.');
});

it('says the same line in the parent’s language, and English otherwise', () => {
  for (const line of ALL_PUSH_LINES) {
    expect(PUSH_TRANSLATIONS[line]?.hi, line).toBeTruthy();
    expect(PUSH_TRANSLATIONS[line]?.or, line).toBeTruthy();
  }
  expect(pushLine('health.visit', 'hi')).toBe('आपके बच्चे के स्वास्थ्य के बारे में नई जानकारी है।');
  expect(pushLine('attendance.absent', 'or')).toBe('ଉପସ୍ଥିତି ବିଷୟରେ ନୂଆ ଖବର ଅଛି।');
  expect(pushLine('attendance.absent', 'fr')).toBe('There’s an attendance update.');
  expect(pushLine('attendance.absent', null)).toBe('There’s an attendance update.');
});
