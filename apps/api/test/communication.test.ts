import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayIst } from '@usms/shared';
import { provisionSchool } from '../src/provision.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  PASSWORD,
  setModule,
  type TestApp,
} from './helpers.js';

/**
 * communication slice 1 — staff notices (docs/modules/communication.md). The test database is
 * shared with other suites, so audiences hold more people than the ones made here: assertions
 * check membership, not exact totals.
 */
let t: TestApp;
type Who = { id: string; token: string };
let admin: Who;
let office: Who;
let principal: Who;
let teacher: Who;
let teacher2: Who;
let accountant: Who;

const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  who: Who,
  payload?: object,
) => t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(who.token), payload });

async function user(role: string, schoolId?: string, slug?: string): Promise<Who> {
  const u = await createUser(t.db, role, schoolId);
  return { id: u.id, token: (await login(t.app, u.email, PASSWORD, slug)).token };
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayIst();

let seq = 0;
async function publish(by: Who, extra: object = {}) {
  const res = await api('POST', '/notices', by, {
    title: `Staff meeting ${++seq}`,
    body: 'Friday 3 pm in the library.\nBring your registers.',
    audience: 'roles',
    audienceRoles: ['teacher'],
    publish: true,
    ...extra,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { id: string; title: string; status: string };
}

const inboxIds = async (who: Who) =>
  ((await api('GET', '/notices', who)).json().data as Array<{ id: string }>).map((n) => n.id);

const notificationsFor = (userId: string, noticeId: string) =>
  t.db.notification.findMany({
    where: { userId, dedupeKey: `communication.notice:${noticeId}` },
  });

beforeAll(async () => {
  t = await createTestApp();
  await setModule(t, 'students', true);
  await setModule(t, 'communication', true);
  admin = await user('super_admin');
  office = await user('admin_staff');
  principal = await user('principal');
  teacher = await user('teacher');
  teacher2 = await user('teacher');
  accountant = await user('accountant');
});
afterAll(() => t.close());

describe('communication — notices', () => {
  it('publishing to Teachers reaches teachers only, with a notification', async () => {
    const n = await publish(office);
    expect(n.status).toBe('published');

    const forTeacher = (await api('GET', '/notices', teacher)).json();
    const item = forTeacher.data.find((x: { id: string }) => x.id === n.id);
    expect(item).toMatchObject({
      title: n.title,
      excerpt: 'Friday 3 pm in the library. Bring your registers.',
      readAt: null,
    });
    expect(forTeacher.unread).toBeGreaterThan(0);
    expect(await notificationsFor(teacher.id, n.id)).toHaveLength(1);
    expect((await notificationsFor(teacher.id, n.id))[0]).toMatchObject({
      link: `/notices/${n.id}`,
      readAt: null,
    });

    // Not addressed to accountants: absent from their list and 404 by id (no leaking).
    expect(await inboxIds(accountant)).not.toContain(n.id);
    expect((await api('GET', `/notices/${n.id}`, accountant)).statusCode).toBe(404);
    expect((await api('POST', `/notices/${n.id}/read`, accountant)).statusCode).toBe(404);
    expect(await notificationsFor(accountant.id, n.id)).toHaveLength(0);
    // The publisher isn't notified about their own notice.
    expect(await notificationsFor(office.id, n.id)).toHaveLength(0);
  });

  it('everyone notices reach all staff who can read notices', async () => {
    const n = await publish(office, { audience: 'all', audienceRoles: [] });
    for (const who of [teacher, accountant, principal]) expect(await inboxIds(who)).toContain(n.id);
  });

  it('opening records a receipt once and clears the notification; managers see who read it', async () => {
    const n = await publish(office);
    const first = await api('POST', `/notices/${n.id}/read`, teacher);
    expect(first.statusCode, first.body).toBe(200);
    const again = await api('POST', `/notices/${n.id}/read`, teacher);
    expect(again.json().readAt).toBe(first.json().readAt);
    expect((await notificationsFor(teacher.id, n.id))[0]!.readAt).not.toBeNull();

    const mine = (await api('GET', `/notices/${n.id}`, teacher)).json();
    expect(mine).toMatchObject({ readAt: first.json().readAt, canManage: false, receipts: null });

    const view = (await api('GET', `/notices/${n.id}`, office)).json();
    expect(view.canManage).toBe(true);
    expect(view.receipts.readers.map((r: { userId: string }) => r.userId)).toContain(teacher.id);
    expect(view.receipts.unread.map((r: { userId: string }) => r.userId)).toContain(teacher2.id);
    expect(view.receipts.unread.map((r: { userId: string }) => r.userId)).not.toContain(
      accountant.id,
    );
    expect(view.receipts.read + view.receipts.unread.length).toBe(view.receipts.total);

    const list = (await api('GET', '/notices/manage', office)).json();
    const row = list.data.find((x: { id: string }) => x.id === n.id);
    expect(row.reads).toEqual({ read: view.receipts.read, total: view.receipts.total });

    // A manager outside the audience can open it, but that isn't a receipt.
    const officeRead = await api('POST', `/notices/${n.id}/read`, office);
    expect(officeRead.json()).toEqual({ readAt: null });
  });

  it('drafts are invisible to recipients until published', async () => {
    const res = await api('POST', '/notices', office, {
      title: 'Exam duty list',
      body: 'Draft for now.',
      audience: 'roles',
      audienceRoles: ['teacher'],
    });
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json().id;
    expect(res.json()).toMatchObject({ status: 'draft', receipts: null });
    expect(await inboxIds(teacher)).not.toContain(id);
    expect((await api('GET', `/notices/${id}`, teacher)).statusCode).toBe(404);
    expect(await notificationsFor(teacher.id, id)).toHaveLength(0);

    const edit = await api('PATCH', `/notices/${id}`, office, { title: 'Exam duty list (final)' });
    expect(edit.json().title).toBe('Exam duty list (final)');
    const pub = await api('POST', `/notices/${id}/publish`, office);
    expect(pub.statusCode, pub.body).toBe(200);
    expect(pub.json().status).toBe('published');
    expect(await inboxIds(teacher)).toContain(id);
    expect(await notificationsFor(teacher.id, id)).toHaveLength(1);
    expect((await api('POST', `/notices/${id}/publish`, office)).statusCode).toBe(409);
  });

  it('locks text after publishing; pin and last day can change; archive hides it', async () => {
    const n = await publish(office);
    const text = await api('PATCH', `/notices/${n.id}`, office, { body: 'Changed' });
    expect(text.statusCode).toBe(409);
    const aud = await api('PATCH', `/notices/${n.id}`, office, { audience: 'all' });
    expect(aud.statusCode).toBe(409);

    const pin = await api('PATCH', `/notices/${n.id}`, office, {
      pinned: true,
      expiresOn: addDays(TODAY, 7),
    });
    expect(pin.statusCode, pin.body).toBe(200);
    expect(pin.json()).toMatchObject({ pinned: true, expiresOn: addDays(TODAY, 7) });
    // Pinned comes first.
    expect((await inboxIds(teacher))[0]).toBe(n.id);

    const past = await api('PATCH', `/notices/${n.id}`, office, { expiresOn: addDays(TODAY, -1) });
    expect(past.statusCode).toBe(400);

    expect((await api('DELETE', `/notices/${n.id}`, office)).statusCode).toBe(409);
    const arch = await api('POST', `/notices/${n.id}/archive`, office);
    expect(arch.json().status).toBe('archived');
    expect(await inboxIds(teacher)).not.toContain(n.id);
    expect((await api('GET', `/notices/${n.id}`, teacher)).statusCode).toBe(404);
    expect((await api('PATCH', `/notices/${n.id}`, office, { pinned: false })).statusCode).toBe(
      409,
    );
    // Receipts and the row are kept.
    expect((await api('GET', `/notices/${n.id}`, office)).json().receipts).not.toBeNull();
  });

  it('only drafts can be deleted', async () => {
    const res = await api('POST', '/notices', office, {
      title: 'Scratch',
      body: 'x',
      audience: 'all',
    });
    const id = res.json().id;
    expect((await api('DELETE', `/notices/${id}`, office)).json()).toEqual({ ok: true });
    expect((await api('GET', `/notices/${id}`, office)).statusCode).toBe(404);
  });

  it('expired notices leave "For you" but still open from a link', async () => {
    const n = await publish(office, { expiresOn: TODAY });
    expect(await inboxIds(teacher)).toContain(n.id);
    // Time passes: the last day was yesterday.
    await t.db.notice.update({
      where: { id: n.id },
      data: { expiresOn: new Date(`${addDays(TODAY, -1)}T00:00:00Z`) },
    });
    expect(await inboxIds(teacher)).not.toContain(n.id);
    const open = await api('GET', `/notices/${n.id}`, teacher);
    expect(open.statusCode).toBe(200);
    expect(open.json().expired).toBe(true);
  });

  it('validates audience and last day', async () => {
    const base = { title: 'T', body: 'B', publish: true };
    const noRoles = await api('POST', '/notices', office, { ...base, audience: 'roles' });
    expect(noRoles.statusCode).toBe(400);
    const portal = await api('POST', '/notices', office, {
      ...base,
      audience: 'roles',
      audienceRoles: ['parent'],
    });
    expect(portal.statusCode).toBe(400);
    expect(portal.json().errors[0].path).toBe('audienceRoles');
    const unknown = await api('POST', '/notices', office, {
      ...base,
      audience: 'roles',
      audienceRoles: ['no_such_role'],
    });
    expect(unknown.statusCode).toBe(400);
    const past = await api('POST', '/notices', office, {
      ...base,
      audience: 'all',
      expiresOn: addDays(TODAY, -1),
    });
    expect(past.statusCode).toBe(400);

    const roles = (await api('GET', '/notices/audiences', office))
      .json()
      .roles.map((r: { key: string }) => r.key);
    expect(roles).toEqual(expect.arrayContaining(['teacher', 'accountant', 'principal']));
    expect(roles).not.toContain('parent');
    expect(roles).not.toContain('student');
  });

  it('teachers and accountants read but cannot write', async () => {
    for (const who of [teacher, accountant]) {
      expect((await api('GET', '/notices', who)).statusCode).toBe(200);
      expect((await api('GET', '/notices/manage', who)).statusCode).toBe(403);
      expect(
        (await api('POST', '/notices', who, { title: 'x', body: 'y', audience: 'all' })).statusCode,
      ).toBe(403);
    }
    // Principal manages; Super Admin has everything.
    expect((await api('GET', '/notices/manage', principal)).statusCode).toBe(200);
    expect((await api('GET', '/notices/manage', admin)).statusCode).toBe(200);
  });

  it('manage list filters by status and pages with a cursor', async () => {
    await publish(office);
    await publish(office);
    const drafts = (await api('GET', '/notices/manage?status=draft', office)).json();
    expect(drafts.data.every((n: { status: string }) => n.status === 'draft')).toBe(true);
    const first = (await api('GET', '/notices/manage?limit=1', office)).json();
    expect(first.data).toHaveLength(1);
    expect(first.page.hasMore).toBe(true);
    const next = (
      await api('GET', `/notices/manage?limit=1&cursor=${first.page.nextCursor}`, office)
    ).json();
    expect(next.data[0].id < first.data[0].id).toBe(true);
  });

  it('audits writes without the title or body text', async () => {
    const n = await publish(office, { title: 'Confidential: Ravi Kumar suspension' });
    const entry = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'communication.notice.publish', entityId: n.id },
    });
    expect(entry.after).toMatchObject({ status: 'published', audience: 'roles' });
    expect(JSON.stringify(entry)).not.toContain('Ravi');
    expect(JSON.stringify(entry)).not.toContain('library');
  });

  it('switched off → MODULE_DISABLED; data kept', async () => {
    const n = await publish(office);
    await setModule(t, 'communication', false);
    const off = await api('GET', '/notices', teacher);
    expect(off.statusCode).toBe(403);
    expect(off.json().code).toBe('MODULE_DISABLED');
    await setModule(t, 'communication', true);
    expect(await inboxIds(teacher)).toContain(n.id);
  });

  it("another school sees none of this school's notices", async () => {
    const n = await publish(office, { audience: 'all', audienceRoles: [] });
    const other = await provisionSchool(t.db, t.ctx.registry, { slug: 'com-other', name: 'Other' });
    for (const key of ['students', 'communication']) {
      await t.db.moduleState.update({
        where: { schoolId_key: { schoolId: other, key } },
        data: { enabled: true },
      });
    }
    await t.ctx.registry.reload();
    const otherAdmin = await user('super_admin', other, 'com-other');
    expect(await inboxIds(otherAdmin)).not.toContain(n.id);
    expect((await api('GET', `/notices/${n.id}`, otherAdmin)).statusCode).toBe(404);
    expect((await api('GET', '/notices/manage', otherAdmin)).json().data).toEqual([]);
  });
});
