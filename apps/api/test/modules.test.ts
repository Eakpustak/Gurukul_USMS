import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { defineModule } from '@usms/module-kit';
import { manifests } from '../src/modules/_registry.gen.js';
import type { Manifest } from '../src/platform/context.js';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  setModule,
  TEST_SCHOOL,
  type TestApp,
} from './helpers.js';
import { tenant } from '../src/platform/tenant.js';

const probe =
  (key: string): Manifest['routes'] =>
  async (app, ctx) => {
    app.get('/ping', { onRequest: [ctx.guards.authenticate] }, async () => ({ key }));
  };
const fakeA = defineModule({
  key: 'test-a',
  name: 'Test A',
  description: '',
  version: '0.1.0',
  group: 'tools',
  icon: 'box',
  contract: { probe: { method: 'GET', url: '/api/v1/test-a/ping' } },
  routes: probe('test-a'),
}) as Manifest;
const fakeB = defineModule({
  key: 'test-b',
  name: 'Test B',
  description: '',
  version: '0.1.0',
  group: 'tools',
  icon: 'box',
  dependsOn: ['test-a'],
  contract: { probe: { method: 'GET', url: '/api/v1/test-b/ping' } },
  routes: probe('test-b'),
}) as Manifest;

let t: TestApp;
let admin: string;
let principal: string;

beforeAll(async () => {
  t = await createTestApp([...manifests, fakeA, fakeB]);
  admin = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
  principal = (await login(t.app, (await createUser(t.db, 'principal')).email)).token;
});
afterAll(() => t.close());
beforeEach(async () => {
  await setModule(t, 'test-b', false);
  await setModule(t, 'test-a', false);
  await setModule(t, 'demo', false);
});

const toggle = (key: string, enabled: boolean, token = admin) =>
  t.app.inject({
    method: 'PATCH',
    url: `/api/v1/system/modules/${key}`,
    headers: bearer(token),
    payload: { enabled },
  });

describe('core.modules', () => {
  it('bootstrap reflects a toggle immediately (nav + permissions + flags)', async () => {
    const before = (
      await t.app.inject({ method: 'GET', url: '/api/v1/system/bootstrap', headers: bearer(admin) })
    ).json();
    // What people type or scan in the phone app.
    expect(before.settings.school.code).toBe(TEST_SCHOOL);
    expect(before.modules.find((m: { key: string }) => m.key === 'demo').enabled).toBe(false);
    expect(before.permissions).not.toContain('demo:thought:read');
    expect(before.flags['demo.show_translation']).toBe(false);

    expect((await toggle('demo', true)).statusCode).toBe(200);

    const after = (
      await t.app.inject({ method: 'GET', url: '/api/v1/system/bootstrap', headers: bearer(admin) })
    ).json();
    expect(after.modules.find((m: { key: string }) => m.key === 'demo').enabled).toBe(true);
    expect(after.permissions).toContain('demo:thought:read');
  });

  it('audits every toggle with before/after and the actor', async () => {
    const res = await toggle('demo', true);
    const entry = await t.db.auditLog.findFirst({
      where: {
        entity: 'module',
        entityId: 'demo',
        requestId: res.headers['x-request-id'] as string,
      },
    });
    expect(entry).toMatchObject({
      action: 'module.enable',
      before: { enabled: false },
      after: { enabled: true },
    });
    expect(entry!.actorId).not.toBeNull();
    const outbox = await t.db.eventOutbox.findFirst({
      where: { type: 'system.module.toggled' },
      orderBy: { createdAt: 'desc' },
    });
    expect(outbox?.payload).toMatchObject({ key: 'demo', enabled: true });
  });

  it('enabling a module auto-enables its dependencies', async () => {
    const res = await toggle('test-b', true);
    expect(res.statusCode).toBe(200);
    expect(res.json().enabledDependencies).toEqual(['test-a']);
    // Module state is per school: read it as the test school (ADR-020).
    expect(await tenant.run(t.schoolId, () => t.ctx.registry.isEnabled('test-a'))).toBe(true);
  });

  it('refuses to disable a module others depend on (409 DEPENDENCY_ACTIVE)', async () => {
    await toggle('test-b', true);
    const res = await toggle('test-a', false);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'DEPENDENCY_ACTIVE', blockedBy: ['test-b'] });
  });

  it('core modules are locked', async () => {
    const res = await toggle('core.audit', false);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('MODULE_LOCKED');
  });

  it('principal can read modules but not toggle them', async () => {
    expect(
      (
        await t.app.inject({
          method: 'GET',
          url: '/api/v1/system/modules',
          headers: bearer(principal),
        })
      ).statusCode,
    ).toBe(200);
    const res = await toggle('demo', true, principal);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'FORBIDDEN', required: 'system:module:manage' });
  });

  it('flags toggle only while their module is on', async () => {
    const flag = () =>
      t.app.inject({
        method: 'PATCH',
        url: '/api/v1/system/flags/demo.show_translation',
        headers: bearer(admin),
        payload: { enabled: true },
      });
    expect((await flag()).json().code).toBe('MODULE_DISABLED');
    await toggle('demo', true);
    const res = await flag();
    expect(res.statusCode).toBe(200);
    const thought = await t.app.inject({
      method: 'GET',
      url: '/api/v1/demo/thought',
      headers: bearer(admin),
    });
    expect(thought.json().meaning).toEqual(expect.any(String));
  });

  it('lists modules with dependency + impact info', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/v1/system/modules',
      headers: bearer(admin),
    });
    const b = res.json().data.find((m: { key: string }) => m.key === 'test-b');
    expect(b).toMatchObject({ dependsOn: ['test-a'], locked: false, impact: { permissions: 0 } });
  });
});
