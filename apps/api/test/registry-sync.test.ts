import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { manifests } from '../src/modules/_registry.gen.js';
import type { Db } from '../src/platform/db/index.js';
import { ModuleRegistry } from '../src/platform/registry/registry.js';
import { createTestApp, type TestApp } from './helpers.js';

/**
 * Boot sync (registry.sync) runs in one transaction. It used to send one upsert per
 * permission and per school × module × flag, which outran Prisma's 5 s interactive
 * transaction limit on a loaded production host (deploy of b642a60, 2026-11-30).
 * It must cost a fixed number of queries, whatever the number of schools, and allow
 * a slow host more than the default 5 s.
 */
let t: TestApp;
const extra: string[] = [];

/** `db` whose interactive transactions count model calls and keep their options. */
function counting(db: Db) {
  const seen = { queries: 0, timeout: undefined as number | undefined };
  const wrapTx = (tx: object) =>
    new Proxy(tx, {
      get(target, prop) {
        const v = Reflect.get(target, prop);
        if (typeof prop !== 'string' || prop.startsWith('$') || !v || typeof v !== 'object')
          return v;
        return new Proxy(v, {
          get(model, op) {
            const fn = Reflect.get(model, op);
            if (typeof fn !== 'function') return fn;
            return (...args: unknown[]) => {
              seen.queries++;
              return fn.apply(model, args);
            };
          },
        });
      },
    });
  const proxied = new Proxy(db, {
    get(target, prop) {
      if (prop !== '$transaction') return Reflect.get(target, prop);
      return (fn: unknown, opts?: { timeout?: number }) => {
        if (typeof fn !== 'function') return target.$transaction(fn as never, opts as never);
        seen.timeout = opts?.timeout;
        return target.$transaction((tx) => fn(wrapTx(tx)), opts);
      };
    },
  }) as Db;
  return { db: proxied, seen };
}

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.db.featureFlag.deleteMany({ where: { schoolId: { in: extra } } });
  await t.db.moduleState.deleteMany({ where: { schoolId: { in: extra } } });
  await t.db.school.deleteMany({ where: { id: { in: extra } } });
  await t.close();
});

describe('registry boot sync', () => {
  it('costs the same few queries for 1 or many schools, and allows a slow host', async () => {
    const a = counting(t.db);
    await new ModuleRegistry(manifests, a.db).sync();
    const before = a.seen.queries;

    for (let i = 0; i < 4; i++) {
      const s = await t.db.school.create({
        data: { slug: `sync-${Date.now()}-${i}`, name: `Sync test ${i}` },
      });
      extra.push(s.id);
    }
    const b = counting(t.db);
    await new ModuleRegistry(manifests, b.db).sync();

    // New schools need their rows inserted (bulk), not one query per row.
    expect(b.seen.queries).toBeLessThanOrEqual(before + 3);
    expect(b.seen.queries).toBeLessThan(15);
    expect(b.seen.timeout ?? 5_000).toBeGreaterThanOrEqual(30_000);

    // …and every new school got every module.
    const rows = await t.db.moduleState.count({ where: { schoolId: { in: extra } } });
    expect(rows).toBe(extra.length * manifests.length);
  });

  it('a re-sync changes nothing and only reads', async () => {
    const c = counting(t.db);
    await new ModuleRegistry(manifests, c.db).sync();
    expect(c.seen.queries).toBeLessThanOrEqual(4);
  });
});
