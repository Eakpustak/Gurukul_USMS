import { loadConfig } from '../platform/config/index.js';
import { createPrisma } from '../platform/db/index.js';
import { ModuleRegistry } from '../platform/registry/registry.js';
import { manifests } from '../modules/_registry.gen.js';
import { seedSystemRoles } from '../modules/core-rbac/index.js';
import { ensureSchoolProfile } from '../modules/core-settings/index.js';
import { hashPassword } from '../modules/core-auth/index.js';

/** Idempotent dev/first-run seed: modules, permissions, system roles, first Super Admin. */
export async function seed(env: NodeJS.ProcessEnv = process.env) {
  const config = loadConfig(env);
  const db = createPrisma(config.DATABASE_URL);
  try {
    await new ModuleRegistry(manifests, db).sync();
    await seedSystemRoles(db);
    await ensureSchoolProfile(db, config.SCHOOL_NAME);

    const email = env.SEED_ADMIN_EMAIL?.toLowerCase();
    const password = env.SEED_ADMIN_PASSWORD;
    if (!email || !password) {
      console.warn('SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set — skipping Super Admin user.');
      return;
    }
    const existing = await db.user.findUnique({ where: { email } });
    if (existing) {
      console.warn(`Super Admin ${email} already exists — leaving it unchanged.`);
      return;
    }
    const role = await db.role.findUniqueOrThrow({ where: { key: 'super_admin' } });
    await db.user.create({
      data: {
        email,
        name: 'Super Admin',
        passwordHash: await hashPassword(password),
        roles: { create: { roleId: role.id } },
      },
    });
    console.warn(`Created Super Admin ${email}. Change the password after first sign-in.`);
  } finally {
    await db.$disconnect();
  }
}
