import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMUNICATION_FLAGS, todayIst } from '@usms/shared';
import { upsertOperator } from '../src/platform-admin/service.js';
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
 * communication slice 4: messages on EakPustak's account on a per-school messaging plan,
 * billed per use or on prepaid credit packs (docs/modules/communication.md §13 (19)–(25)).
 */
let t: TestApp;
let office: string;
let session: string;
let template: { id: string };

let gateway: Server;
let gatewayUrl: string;
const received: Array<{ to: string; text: string }> = [];
const refuse = new Set<string>();

const api = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: bearer(office), payload });
const H = { 'x-usms-platform': '1' };
const console_ = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
  t.app.inject({
    method,
    url: `/api/v1/platform${url}`,
    headers: H,
    cookies: { usms_platform: session },
    payload,
  });
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test responses are read loosely
type Loose = any;
const ok = async (p: ReturnType<typeof api> | ReturnType<typeof console_>): Promise<Loose> => {
  const res = await p;
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Per-child text: Meena gets one SMS for Asha and one for Chirag, Ravi one for Bilal. */
const perChild = (extra: object = {}) =>
  api('POST', '/notices/messages', {
    channel: 'sms',
    audience: 'parents',
    templateId: template.id,
    slots: [{ kind: 'text', value: 'Monday' }, { kind: 'child_name' }, { kind: 'school_name' }],
    ...extra,
  });

async function settled(id: string) {
  for (let i = 0; i < 100; i++) {
    const m = await ok(api('GET', `/notices/messages/${id}`));
    if (m.status === 'done') return m;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('message never finished');
}

const view = () => ok(console_('GET', `/schools/${t.schoolId}/messaging`));

beforeAll(async () => {
  gateway = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw);
      if (refuse.has(body.to)) {
        res.statusCode = 500;
        res.end();
        return;
      }
      received.push(body);
      res.end('{}');
    });
  });
  await new Promise<void>((r) => gateway.listen(0, '127.0.0.1', r));
  gatewayUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}/send`;

  t = await createTestApp();
  for (const m of ['academics', 'students', 'communication']) await setModule(t, m, true);
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key: COMMUNICATION_FLAGS.messages } },
    data: { enabled: true },
  });
  await t.ctx.registry.reload();
  await resetSchoolData(t.db);
  office = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;

  // EakPustak's account: the platform default SMS gateway (no school setup of its own).
  await t.db.platformService.deleteMany({ where: { kind: { in: ['sms', 'email'] } } });
  await t.db.platformService.create({
    data: { schoolId: null, kind: 'sms', settings: { url: gatewayUrl } },
  });
  await t.ctx.services.reload();

  const tag = Date.now().toString(36);
  const email = `op.msg.${tag}@eakpustak.test`;
  const made = await upsertOperator(t.db, email, 'Messaging Operator');
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/v1/platform/login',
    headers: H,
    payload: { email, password: made.temporaryPassword },
  });
  session = res.cookies.find((c) => c.name === 'usms_platform')!.value;
  await ok(
    console_('POST', '/me/password', {
      current: made.temporaryPassword,
      next: 'messaging-pass-26',
    }),
  );

  const TODAY = todayIst();
  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  await api('POST', '/academic-years', {
    label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
    startDate: start,
    endDate: addDays(TODAY, 200),
    makeCurrent: true,
  });
  await api('POST', '/academics/classes/quick-setup', {
    classes: [{ name: '5', sections: ['A', 'B'] }],
  });
  const c5 = (await api('GET', '/academics/classes')).json().data[0];
  const admit = async (firstName: string, sectionId: string, guardians: object[]) => {
    const r = await api('POST', '/students', {
      student: { firstName, gender: 'female', dob: '2016-01-01' },
      guardians,
      enrollment: { sectionId, rollNo: null },
    });
    expect(r.statusCode, r.body).toBe(201);
    return r.json() as { guardians: Array<{ id: string }> };
  };
  const asha = await admit('Asha', c5.sections[0].id, [
    { name: 'Meena Rao', phone: '9876500511', relation: 'mother', isPrimary: true },
  ]);
  await admit('Bilal', c5.sections[1].id, [
    { name: 'Ravi Khan', phone: '9876500522', relation: 'father' },
  ]);
  await admit('Chirag', c5.sections[1].id, [
    { guardianId: asha.guardians[0]!.id, relation: 'mother', isPrimary: true },
  ]);
  template = (
    await api('POST', '/notices/messages/templates', {
      name: 'Closed',
      dltTemplateId: '1107169999000011111',
      senderId: 'EKPSTK',
      body: 'School closed on {#var#}. Dear {#var#}, see you after. - {#var#}',
    })
  ).json();
});
afterAll(async () => {
  await t.db.platformService.deleteMany({ where: { kind: { in: ['sms', 'email'] } } });
  await t.db.messagingPlan.deleteMany({ where: { schoolId: t.schoolId } });
  await t.close();
  await new Promise((r) => gateway.close(r));
});
beforeEach(() => {
  received.length = 0;
  refuse.clear();
});

describe('no messaging plan', () => {
  it('EakPustak’s account is refused and the console shows no plan', async () => {
    const ch = await ok(api('GET', '/notices/messages/channels'));
    expect(ch.sms.available).toBe(false);
    expect(ch.plan).toBeNull();
    expect(await view()).toMatchObject({ plan: null, creditsLeft: 0, credits: [] });
  });
});

describe('credit packs', () => {
  it('the operator puts the school on credits; the office sees credits left', async () => {
    await ok(
      console_('PUT', `/schools/${t.schoolId}/messaging`, { mode: 'credits', emailCredits: 1 }),
    );
    const ch = await ok(api('GET', '/notices/messages/channels'));
    expect(ch.sms).toMatchObject({ available: true, account: 'eakpustak' });
    expect(ch.plan).toMatchObject({ mode: 'credits', creditsLeft: 0 });
  });

  it('without enough credits the preview says so and nothing is sent', async () => {
    const pre = await ok(perChild({ preview: true }));
    expect(pre.preview.cost).toEqual({ units: 3, amountPaise: null, credits: 3, creditsLeft: 0 });
    const res = await perChild();
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toMatch(/needs 3 credits/);
    expect(await t.db.message.count()).toBe(0);
    expect(received).toHaveLength(0);
  });

  it('packs and corrections are recorded; corrections need a note and can’t go below zero', async () => {
    const bad = await console_('POST', `/schools/${t.schoolId}/messaging/credits`, {
      kind: 'adjust',
      credits: -5,
    });
    expect(bad.statusCode).toBe(400);
    const below = await console_('POST', `/schools/${t.schoolId}/messaging/credits`, {
      kind: 'adjust',
      credits: -5,
      note: 'Typo',
    });
    expect(below.statusCode).toBe(409);
    const v = await ok(
      console_('POST', `/schools/${t.schoolId}/messaging/credits`, {
        kind: 'pack',
        credits: 10,
        pricePaise: 2000,
        reference: 'UTR123',
      }),
    );
    expect(v.creditsLeft).toBe(10);
    expect(v.credits[0]).toMatchObject({ kind: 'pack', credits: 10, pricePaise: 2000 });
  });

  it('a send holds credits and settles to what was sent; failed ones come back', async () => {
    refuse.add('9876500522');
    const res = await ok(perChild());
    expect(res.message.account).toBe('eakpustak');
    const m = await settled(res.message.id);
    expect(m.counts).toMatchObject({ sent: 2, failed: 1 });
    expect((await view()).creditsLeft).toBe(8);

    refuse.clear();
    await ok(api('POST', `/notices/messages/${m.id}/retry`));
    await settled(m.id);
    const v = await view();
    expect(v.creditsLeft).toBe(7);
    expect(v.month.sms).toEqual({ units: 3, amountPaise: 0, credits: 3 });
    const usage = await t.db.messagingUsage.findUnique({ where: { messageId: m.id } });
    expect(usage).toMatchObject({ mode: 'credits', units: 3, credits: 3 });
  });

  it('the credit ledger is append-only', async () => {
    const row = await t.db.messagingCredit.findFirstOrThrow({ where: { schoolId: t.schoolId } });
    await expect(
      t.db.messagingCredit.update({ where: { id: row.id }, data: { credits: 999 } }),
    ).rejects.toThrow();
  });
});

describe('billed per use', () => {
  it('the preview shows the amount; usage is recorded for the monthly invoice', async () => {
    await ok(
      console_('PUT', `/schools/${t.schoolId}/messaging`, {
        mode: 'billed',
        smsPartPaise: 25,
        emailPaise: 10,
      }),
    );
    const pre = await ok(perChild({ preview: true }));
    expect(pre.preview.cost).toEqual({
      units: 3,
      amountPaise: 75,
      credits: null,
      creditsLeft: null,
    });
    const res = await ok(perChild());
    const m = await settled(res.message.id);
    expect(m.counts.sent).toBe(3);
    const usage = await t.db.messagingUsage.findUnique({ where: { messageId: m.id } });
    expect(usage).toMatchObject({
      mode: 'billed',
      units: 3,
      unitPrice: 25,
      amountPaise: 75,
      credits: 0,
    });
    const v = await view();
    expect(v.creditsLeft).toBe(7); // credits untouched
    expect(v.month.sms).toEqual({ units: 6, amountPaise: 75, credits: 3 });
    const ch = await ok(api('GET', '/notices/messages/channels'));
    expect(ch.plan).toMatchObject({ mode: 'billed', smsPartPaise: 25, creditsLeft: null });
  });

  it('stops while a usage invoice is overdue; credits already bought still send', async () => {
    const stopped = vi.spyOn(t.ctx.billing, 'billedMessagesStopped').mockReturnValue(true);
    try {
      const ch = await ok(api('GET', '/notices/messages/channels'));
      expect(ch.sms.available).toBe(false);
      expect(ch.sms.reason).toMatch(/paused/);
      expect((await perChild()).statusCode).toBe(409);
      const plan = (body: object) => console_('PUT', `/schools/${t.schoolId}/messaging`, body);
      await ok(plan({ mode: 'credits', emailCredits: 1 }));
      expect((await ok(api('GET', '/notices/messages/channels'))).sms.available).toBe(true);
      await ok(plan({ mode: 'billed', smsPartPaise: 25, emailPaise: 10 }));
    } finally {
      stopped.mockRestore();
    }
    expect((await ok(api('GET', '/notices/messages/channels'))).sms.available).toBe(true);
  });

  it('taking the plan away stops EakPustak’s account; credits stay; every change is audited', async () => {
    const v = await ok(console_('DELETE', `/schools/${t.schoolId}/messaging`));
    expect(v).toMatchObject({ plan: null, creditsLeft: 7 });
    expect((await ok(api('GET', '/notices/messages/channels'))).sms.available).toBe(false);
    const actions = (
      await t.db.platformAuditLog.findMany({
        where: { schoolId: t.schoolId, action: { startsWith: 'messaging.' } },
      })
    ).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'messaging.plan.save',
        'messaging.credits.pack',
        'messaging.plan.remove',
      ]),
    );
  });
});
