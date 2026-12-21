import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { COMMUNICATION_FLAGS, todayIst } from '@usms/shared';
import { emailOutbox } from '../src/modules/core-auth/index.js';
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
 * communication slice 3: SMS (DLT templates) and email messages to parents on the school's own
 * accounts, with a delivery log (docs/modules/communication.md §13 (12)–(18)).
 */
let t: TestApp;
let office: string;
let teacher: string;
let sec5A: string;
let sec5B: string;

/** A stand-in SMS gateway: records what it gets; numbers in `refuse` get a 500. */
let gateway: Server;
let gatewayUrl: string;
const received: Array<{
  to: string;
  text: string;
  templateId?: string;
  senderId?: string;
  ref?: string;
  callbackUrl?: string;
}> = [];
const refuse = new Set<string>();

const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  token?: string,
  payload?: object,
) =>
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

const setFlag = async (enabled: boolean) => {
  await t.db.featureFlag.update({
    where: { schoolId_key: { schoolId: t.schoolId, key: COMMUNICATION_FLAGS.messages } },
    data: { enabled },
  });
  await t.ctx.registry.reload();
};

/** The school's own SMS account (as the platform console saves it). */
async function schoolSms() {
  await t.db.platformService.deleteMany({ where: { kind: 'sms' } });
  await t.db.platformService.create({
    data: { schoolId: t.schoolId, kind: 'sms', settings: { url: gatewayUrl } },
  });
  await t.ctx.services.reload();
}

async function noServices() {
  await t.db.platformService.deleteMany({ where: { kind: { in: ['sms', 'email'] } } });
  await t.ctx.services.reload();
}

/** Waits for the delivery loop to finish a message. */
async function settled(id: string) {
  for (let i = 0; i < 100; i++) {
    const res = await api('GET', `/notices/messages/${id}`, office);
    expect(res.statusCode, res.body).toBe(200);
    if (res.json().status === 'done') return res.json();
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('message never finished');
}

let template: { id: string };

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
      res.statusCode = 200;
      res.end('{}');
    });
  });
  await new Promise<void>((r) => gateway.listen(0, '127.0.0.1', r));
  gatewayUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}/send`;

  t = await createTestApp();
  for (const m of ['academics', 'students', 'communication']) await setModule(t, m, true);
  await resetSchoolData(t.db);
  office = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  teacher = (await login(t.app, (await createUser(t.db, 'teacher')).email)).token;

  const TODAY = todayIst();
  const start = addDays(TODAY, -100);
  const y = Number(start.slice(0, 4));
  expect(
    (
      await api('POST', '/academic-years', office, {
        label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
        startDate: start,
        endDate: addDays(TODAY, 200),
        makeCurrent: true,
      })
    ).statusCode,
  ).toBe(201);
  await api('POST', '/academics/classes/quick-setup', office, {
    classes: [{ name: '5', sections: ['A', 'B'] }],
  });
  const c5 = (await api('GET', '/academics/classes', office)).json().data[0];
  sec5A = c5.sections[0].id;
  sec5B = c5.sections[1].id;

  const admit = async (firstName: string, sectionId: string, guardians: object[]) => {
    const res = await api('POST', '/students', office, {
      student: { firstName, gender: 'female', dob: '2016-01-01' },
      guardians,
      enrollment: { sectionId, rollNo: null },
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json() as { guardians: Array<{ id: string }> };
  };
  // Asha (5-A): mother is primary, father too. Bilal (5-B): father, no email.
  // Chirag (5-B) is Asha's brother: same mother.
  const asha = await admit('Asha', sec5A, [
    {
      name: 'Meena Rao',
      phone: '9876500411',
      email: 'meena@example.in',
      relation: 'mother',
      isPrimary: true,
    },
    { name: 'Suresh Rao', phone: '9876500412', relation: 'father' },
  ]);
  await admit('Bilal', sec5B, [{ name: 'Ravi Khan', phone: '9876500422', relation: 'father' }]);
  await admit('Chirag', sec5B, [
    { guardianId: asha.guardians[0]!.id, relation: 'mother', isPrimary: true },
  ]);
});
afterAll(async () => {
  await noServices();
  await t.close();
  await new Promise((r) => gateway.close(r));
});
beforeEach(() => {
  received.length = 0;
  refuse.clear();
});

describe('messages: switched off, permissions', () => {
  it('the flag is off by default: no templates or sending, channels say so', async () => {
    await setFlag(false);
    const res = await api('GET', '/notices/messages/templates', office);
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('FLAG_DISABLED');
    expect((await api('GET', '/notices/messages/channels', office)).json().enabled).toBe(false);
    await setFlag(true);
  });

  it('teachers can’t send or see the log', async () => {
    expect((await api('GET', '/notices/messages', teacher)).statusCode).toBe(403);
    expect((await api('GET', '/notices/messages/channels', teacher)).statusCode).toBe(403);
  });
});

describe('SMS templates (DLT)', () => {
  it('the office enters an approved template; bad ids and duplicates are refused', async () => {
    const bad = await api('POST', '/notices/messages/templates', office, {
      name: 'Bad',
      dltTemplateId: '12AB',
      senderId: 'EKPSTK',
      body: 'Hello',
    });
    expect(bad.statusCode).toBe(400);

    const res = await api('POST', '/notices/messages/templates', office, {
      name: 'Holiday notice',
      dltTemplateId: '1107161234567890123',
      senderId: 'ekpstk',
      body: 'Dear parent, school is closed on {#var#} for {#var#}. - {#var#}',
    });
    expect(res.statusCode, res.body).toBe(201);
    template = res.json();
    expect(res.json()).toMatchObject({ senderId: 'EKPSTK', slots: 3, active: true, used: false });

    const dup = await api('POST', '/notices/messages/templates', office, {
      name: 'Copy',
      dltTemplateId: '1107161234567890123',
      senderId: 'EKPSTK',
      body: 'Other',
    });
    expect(dup.statusCode).toBe(400);
    expect((await api('GET', '/notices/messages/templates', office)).json().data).toHaveLength(1);
  });
});

describe('whose account sends', () => {
  it('EakPustak’s (platform default) account is not used without a messaging plan', async () => {
    await noServices();
    await t.db.platformService.create({
      data: { schoolId: null, kind: 'sms', settings: { url: gatewayUrl } },
    });
    await t.ctx.services.reload();
    const ch = (await api('GET', '/notices/messages/channels', office)).json();
    expect(ch.sms).toMatchObject({ available: false, account: null });
    expect(ch.sms.reason).toMatch(/own/);

    const res = await api('POST', '/notices/messages', office, {
      channel: 'sms',
      audience: 'parents',
      templateId: template.id,
      slots: [
        { kind: 'text', value: 'Monday' },
        { kind: 'text', value: 'Holi' },
        { kind: 'school_name' },
      ],
    });
    expect(res.statusCode).toBe(409);
    expect(received).toHaveLength(0);
  });

  it('the school’s own account is used', async () => {
    await schoolSms();
    const ch = (await api('GET', '/notices/messages/channels', office)).json();
    expect(ch.sms).toMatchObject({ available: true, account: 'school' });
  });
});

describe('sending an SMS', () => {
  it('preview counts and shows a sample, and sends nothing', async () => {
    await schoolSms();
    const res = await api('POST', '/notices/messages', office, {
      channel: 'sms',
      audience: 'parents',
      templateId: template.id,
      slots: [
        { kind: 'text', value: 'Monday' },
        { kind: 'text', value: 'Holi' },
        { kind: 'text', value: 'Test School' },
      ],
      preview: true,
    });
    expect(res.statusCode, res.body).toBe(200);
    // Same text for everyone: Meena (Asha + Chirag) once, Ravi once.
    expect(res.json().preview).toMatchObject({
      messages: 2,
      children: 3,
      noContact: 0,
      smsParts: 1,
    });
    expect(res.json().preview.sample).toBe(
      'Dear parent, school is closed on Monday for Holi. - Test School',
    );
    expect(res.json().message).toBeNull();
    expect(await t.db.message.count()).toBe(0);
  });

  it('slots must match the template', async () => {
    const res = await api('POST', '/notices/messages', office, {
      channel: 'sms',
      audience: 'parents',
      templateId: template.id,
      slots: [{ kind: 'text', value: 'Monday' }],
    });
    expect(res.statusCode).toBe(400);
  });

  it('per-child slots: one SMS per child to the primary guardian, with the DLT ids', async () => {
    await schoolSms();
    const res = await api('POST', '/notices/messages', office, {
      channel: 'sms',
      audience: 'parents',
      templateId: template.id,
      slots: [{ kind: 'text', value: 'Monday' }, { kind: 'child_name' }, { kind: 'class_section' }],
    });
    expect(res.statusCode, res.body).toBe(200);
    const m = await settled(res.json().message.id);
    expect(m.counts).toEqual({
      total: 3,
      queued: 0,
      sent: 3,
      failed: 0,
      delivered: 0,
      undelivered: 0,
    });
    expect(m.account).toBe('school');
    // The log shows the text with its slots in words, never DLT's {#var#} (UX-024).
    expect(m.body).toBe(
      "Dear parent, school is closed on Monday for [Child's first name]. - [Class and section]",
    );
    expect(received.map((r) => r.to).sort()).toEqual(['9876500411', '9876500411', '9876500422']);
    expect(
      received.every((r) => r.templateId === '1107161234567890123' && r.senderId === 'EKPSTK'),
    ).toBe(true);
    expect(received.map((r) => r.text)).toContain(
      'Dear parent, school is closed on Monday for Chirag. - Class 5 B',
    );
    // Suresh (not primary) got nothing.
    expect(received.some((r) => r.to === '9876500412')).toBe(false);
    expect(m.deliveries.map((d: { about: string }) => d.about)).toContain('Asha (Class 5 A)');
  });

  it('all guardians of chosen sections; one failure is logged and can be sent again', async () => {
    await schoolSms();
    refuse.add('9876500412');
    const res = await api('POST', '/notices/messages', office, {
      channel: 'sms',
      audience: 'sections',
      audienceSections: [sec5A],
      recipients: 'all',
      templateId: template.id,
      slots: [
        { kind: 'text', value: 'Friday' },
        { kind: 'text', value: 'Sports day' },
        { kind: 'school_name' },
      ],
    });
    expect(res.statusCode, res.body).toBe(200);
    const m = await settled(res.json().message.id);
    expect(m.counts).toEqual({
      total: 2,
      queued: 0,
      sent: 1,
      failed: 1,
      delivered: 0,
      undelivered: 0,
    });
    const failed = m.deliveries.find((d: { status: string }) => d.status === 'failed');
    expect(failed).toMatchObject({ to: '9876500412', name: 'Suresh Rao' });
    expect(failed.error).toMatch(/500/);

    refuse.clear();
    const again = await api('POST', `/notices/messages/${m.id}/retry`, office);
    expect(again.statusCode, again.body).toBe(200);
    const done = await settled(m.id);
    expect(done.counts).toEqual({
      total: 2,
      queued: 0,
      sent: 2,
      failed: 0,
      delivered: 0,
      undelivered: 0,
    });
    expect((await api('POST', `/notices/messages/${m.id}/retry`, office)).statusCode).toBe(409);
  });

  it('a used template keeps its text and ids; it can be renamed or switched off', async () => {
    const change = await api('PATCH', `/notices/messages/templates/${template.id}`, office, {
      body: 'Something else {#var#}',
    });
    expect(change.statusCode).toBe(409);
    expect(
      (await api('DELETE', `/notices/messages/templates/${template.id}`, office)).statusCode,
    ).toBe(409);
    const off = await api('PATCH', `/notices/messages/templates/${template.id}`, office, {
      name: 'Holiday (old)',
      active: false,
    });
    expect(off.statusCode, off.body).toBe(200);
    expect(off.json()).toMatchObject({ used: true, active: false, name: 'Holiday (old)' });
    const send = await api('POST', '/notices/messages', office, {
      channel: 'sms',
      audience: 'parents',
      templateId: template.id,
      slots: [
        { kind: 'text', value: 'a' },
        { kind: 'text', value: 'b' },
        { kind: 'text', value: 'c' },
      ],
    });
    expect(send.statusCode).toBe(400);
  });

  it('the send is audited without the text or numbers', async () => {
    const rows = await t.db.auditLog.findMany({ where: { action: 'communication.message.send' } });
    expect(rows.length).toBeGreaterThan(0);
    const blob = JSON.stringify(rows.map((r) => r.after));
    expect(blob).not.toMatch(/98765|Monday|Asha/);
  });
});

describe('sending an email', () => {
  it('goes to guardians with an email (development account); the rest are counted', async () => {
    await noServices();
    emailOutbox.length = 0;
    const n = await api('POST', '/notices', office, {
      title: 'PTM on Saturday',
      body: 'Please come at 10.',
      audience: 'parents',
      publish: true,
    });
    const res = await api('POST', '/notices/messages', office, {
      channel: 'email',
      audience: 'parents',
      subject: 'PTM on Saturday',
      body: 'Please come at 10.',
      noticeId: n.json().id,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().preview).toMatchObject({ messages: 1, children: 3, noContact: 1 });
    const m = await settled(res.json().message.id);
    expect(m).toMatchObject({ account: 'env', noticeTitle: 'PTM on Saturday' });
    expect(emailOutbox).toHaveLength(1);
    expect(emailOutbox[0]).toMatchObject({
      to: 'meena@example.in',
      opts: { subject: 'PTM on Saturday' },
    });

    const list = await api('GET', `/notices/messages?noticeId=${n.json().id}`, office);
    expect(list.json().data.map((x: { id: string }) => x.id)).toEqual([m.id]);
  });
});

describe('SMS delivery reports (slice 6)', () => {
  beforeAll(async () => {
    const on = await api('PATCH', `/notices/messages/templates/${template.id}`, office, {
      active: true,
    });
    expect(on.statusCode, on.body).toBe(200);
  });

  it('each SMS carries a signed callback; the gateway reports delivered / undelivered', async () => {
    await schoolSms();
    const config = t.ctx.config as { PUBLIC_API_URL?: string };
    config.PUBLIC_API_URL = 'https://api.test';
    try {
      const res = await api('POST', '/notices/messages', office, {
        channel: 'sms',
        audience: 'sections',
        audienceSections: [sec5A],
        recipients: 'all',
        templateId: template.id,
        slots: [
          { kind: 'text', value: 'Friday' },
          { kind: 'text', value: 'Sports day' },
          { kind: 'school_name' },
        ],
      });
      expect(res.statusCode, res.body).toBe(200);
      const m = await settled(res.json().message.id);
      expect(received).toHaveLength(2);
      const byTo = new Map(received.map((r) => [r.to, r]));
      for (const r of received) {
        expect(r.ref).toBeDefined();
        expect(r.callbackUrl).toMatch(
          new RegExp(`^https://api\\.test/api/v1/notices/messages/reports/[a-z0-9-]+/${r.ref}/`),
        );
      }
      const path = (to: string) => new URL(byTo.get(to)!.callbackUrl!).pathname;
      const report = (url: string, payload: object) =>
        t.app.inject({ method: 'POST', url, payload });

      // No session needed, but the link must be the signed one for that delivery.
      const meena = path('9876500411');
      const suresh = path('9876500412');
      expect(
        (await report(meena.replace(/[^/]+$/, 'forged'), { status: 'delivered' })).statusCode,
      ).toBe(404);
      const other = suresh.split('/');
      const swapped = meena.split('/');
      swapped[swapped.length - 2] = other[other.length - 2]!; // Suresh's delivery, Meena's signature
      expect((await report(swapped.join('/'), { status: 'delivered' })).statusCode).toBe(404);
      expect((await report(meena, { status: 'read' })).statusCode).toBe(400);

      expect((await report(meena, { status: 'delivered' })).statusCode).toBe(200);
      const r2 = await report(suresh, { status: 'undelivered', error: 'Handset switched off' });
      expect(r2.statusCode, r2.body).toBe(200);
      let v = (await api('GET', `/notices/messages/${m.id}`, office)).json();
      expect(v.counts).toMatchObject({ sent: 2, delivered: 1, undelivered: 1 });
      expect(v.deliveries.find((d: { to: string }) => d.to === '9876500412')).toMatchObject({
        status: 'sent',
        report: 'undelivered',
        error: 'Handset switched off',
      });

      // Undelivered can become delivered (the provider retried); delivered is final.
      await report(suresh, { status: 'delivered' });
      await report(meena, { status: 'undelivered' });
      v = (await api('GET', `/notices/messages/${m.id}`, office)).json();
      expect(v.counts).toMatchObject({ sent: 2, delivered: 2, undelivered: 0 });
      expect(v.deliveries.every((d: { error: string | null }) => d.error === null)).toBe(true);
      expect(v.deliveries[0].reportedAt).toEqual(expect.any(String));

      // A report never resends anything or changes what was sent.
      expect((await api('POST', `/notices/messages/${m.id}/retry`, office)).statusCode).toBe(409);
    } finally {
      delete config.PUBLIC_API_URL;
    }
  });

  it('without PUBLIC_API_URL no callback is asked for', async () => {
    await schoolSms();
    const res = await api('POST', '/notices/messages', office, {
      channel: 'sms',
      audience: 'sections',
      audienceSections: [sec5A],
      templateId: template.id,
      slots: [
        { kind: 'text', value: 'Friday' },
        { kind: 'text', value: 'PTM' },
        { kind: 'school_name' },
      ],
    });
    expect(res.statusCode, res.body).toBe(200);
    await settled(res.json().message.id);
    expect(received.length).toBeGreaterThan(0);
    expect(received.every((r) => r.ref === undefined && r.callbackUrl === undefined)).toBe(true);
  });
});
