import { SYSTEM_ROLES } from '@usms/shared';
import { appendFileSync } from 'node:fs';
import { config as loadEnv } from 'dotenv';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config/index.js';
import { createPrisma, type Db } from '../src/platform/db/index.js';
import type { Manifest, PlatformContext } from '../src/platform/context.js';
import { seedSystemRoles } from '../src/modules/core-rbac/index.js';
import { hashPassword } from '../src/modules/core-auth/index.js';

loadEnv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });

export const ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'correct-horse-battery';

export interface TestApp {
  app: FastifyInstance;
  ctx: PlatformContext;
  db: Db;
  close: () => Promise<void>;
}

export async function createTestApp(manifests?: Manifest[]): Promise<TestApp> {
  const config = loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    CORS_ORIGINS: ORIGIN,
    AUTH_RATE_LIMIT_PER_MIN: '10000',
    // Uploads go to a throwaway folder per test run.
    FILES_DIR: join(tmpdir(), `usms-test-files-${process.pid}`),
  });
  const db = createPrisma(config.DATABASE_URL);
  const { app, ctx } = await buildApp({ config, db, manifests });
  await ctx.registry.sync();
  await seedSystemRoles(db);
  await resetSystemRoleGrants(db);
  if (process.env.AUDIT_COVERAGE) {
    // Exit check: note every successful write and whether it left an audit entry.
    app.addHook('onResponse', async (req, reply) => {
      if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) || reply.statusCode >= 300)
        return;
      const audited = await db.auditLog.count({ where: { requestId: req.id } });
      appendFileSync(
        process.env.AUDIT_COVERAGE!,
        `${audited ? 'yes' : 'NO '} ${req.method} ${req.routeOptions.url ?? req.url}\n`,
      );
    });
  }
  await app.ready();
  return {
    app,
    ctx,
    db,
    close: async () => {
      await app.close();
      await db.$disconnect();
    },
  };
}

let n = 0;
/** Creates a user with the given system role. Unique email per call so test files don't collide. */
export async function createUser(db: Db, roleKey: string) {
  const email = `${roleKey}.${Date.now()}.${++n}@test.local`;
  const role = await db.role.findUniqueOrThrow({ where: { key: roleKey } });
  const user = await db.user.create({
    data: {
      email,
      name: `Test ${roleKey}`,
      passwordHash: await hashPassword(PASSWORD),
      roles: { create: { roleId: role.id } },
    },
  });
  return { ...user, email };
}

export async function login(app: FastifyInstance, email: string, password = PASSWORD) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password },
  });
  if (res.statusCode !== 200) throw new Error(`login failed ${res.statusCode}: ${res.body}`);
  const cookie = res.cookies.find((c) => c.name === 'usms_rt');
  return {
    token: res.json().accessToken as string,
    refresh: cookie?.value ?? '',
    body: res.json(),
  };
}

export async function setModule(t: TestApp, key: string, enabled: boolean) {
  await t.db.moduleState.update({ where: { key }, data: { enabled } });
  await t.ctx.registry.reload();
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/** Clears school data in FK-safe order (students → classes → years). Per-run schema only. */
export async function resetSchoolData(db: Db) {
  await db.staffAssignment.deleteMany();
  await db.enrollment.deleteMany();
  await db.studentGuardian.deleteMany();
  await db.student.deleteMany();
  await db.guardian.deleteMany();
  await db.schoolClass.deleteMany();
  await db.subject.deleteMany();
  await db.academicYear.deleteMany();
  await db.dataJob.deleteMany();
  await db.numberCounter.deleteMany();
  await db.numberSeries.deleteMany();
}

/**
 * Each test file starts with the system roles' default grants. The test database is shared
 * across files, and some suites edit roles (e.g. empty the Teacher role); without this, the
 * order files run in would decide what later files see.
 */
export async function resetSystemRoleGrants(db: Db) {
  const known = new Set(
    (await db.permission.findMany({ select: { key: true } })).map((p) => p.key),
  );
  for (const seed of SYSTEM_ROLES) {
    if (seed.grants === '*') continue;
    const role = await db.role.findUnique({ where: { key: seed.key } });
    if (!role) continue;
    await db.$transaction([
      db.rolePermission.deleteMany({ where: { roleId: role.id } }),
      db.rolePermission.createMany({
        data: seed.grants
          .filter((g) => known.has(g.permission))
          .map((g) => ({ roleId: role.id, permissionKey: g.permission, scope: g.scope })),
      }),
    ]);
  }
}
