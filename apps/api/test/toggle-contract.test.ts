import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { manifests } from '../src/modules/_registry.gen.js';
import { bearer, createTestApp, createUser, login, setModule, type TestApp } from './helpers.js';

/**
 * Toggle contract (MODULES.md §10) — generated for EVERY non-locked module in the registry.
 * Enabled → probe is 2xx. Disabled → 403 MODULE_DISABLED. Re-enabled → 2xx again, data intact.
 */
let t: TestApp;
let token: string;
beforeAll(async () => {
  t = await createTestApp();
  token = (await login(t.app, (await createUser(t.db, 'super_admin')).email)).token;
});
afterAll(() => t.close());

const toggleable = manifests.filter((m) => !m.locked);

describe.each(toggleable.map((m) => [m.key, m] as const))('toggle contract: %s', (key, m) => {
  const call = () =>
    t.app.inject({
      method: m.contract!.probe.method,
      url: m.contract!.probe.url,
      headers: bearer(token),
      payload: m.contract!.probe.body as never,
    });

  const enableWithDeps = async () => {
    for (const d of m.dependsOn ?? []) await setModule(t, d, true);
    await setModule(t, key, true);
  };

  it('answers 2xx when enabled', async () => {
    await enableWithDeps();
    const res = await call();
    expect(res.statusCode, res.body).toBeGreaterThanOrEqual(200);
    expect(res.statusCode).toBeLessThan(300);
  });

  it('answers 403 MODULE_DISABLED when disabled', async () => {
    await setModule(t, key, false);
    const res = await call();
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'MODULE_DISABLED', module: key });
  });

  it('works again after re-enabling', async () => {
    await enableWithDeps();
    expect((await call()).statusCode).toBeLessThan(300);
  });
});
