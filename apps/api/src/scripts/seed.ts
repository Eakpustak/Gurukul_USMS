import { loadConfig } from '../platform/config/index.js';
import { createPrisma } from '../platform/db/index.js';
import { ModuleRegistry } from '../platform/registry/registry.js';
import { tenant } from '../platform/tenant.js';
import { manifests } from '../modules/_registry.gen.js';
import { hashPassword } from '../modules/core-auth/index.js';
import { provisionSchools } from '../provision.js';

/**
 * Idempotent dev/first-run seed: schools (DEFAULT_SCHOOL), modules, permissions, system roles,
 * and the first Super Admin of the default school.
 */
export async function seed(env: NodeJS.ProcessEnv = process.env) {
  const config = loadConfig(env);
  const db = createPrisma(config.DATABASE_URL);
  try {
    await provisionSchools(db, new ModuleRegistry(manifests, db), {
      defaultSchool: config.DEFAULT_SCHOOL,
      schoolName: config.SCHOOL_NAME,
    });

    const email = env.SEED_ADMIN_EMAIL?.toLowerCase();
    const password = env.SEED_ADMIN_PASSWORD;
    if (!email || !password) {
      console.warn('SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set — skipping Super Admin user.');
      return;
    }
    if (!config.DEFAULT_SCHOOL) {
      console.warn('DEFAULT_SCHOOL is empty — skipping Super Admin user.');
      return;
    }
    const school = await db.school.findUniqueOrThrow({ where: { slug: config.DEFAULT_SCHOOL } });
    await tenant.run(school.id, async () => {
      const existing = await db.user.findFirst({ where: { email } });
      if (existing) {
        console.warn(`Super Admin ${email} already exists — leaving it unchanged.`);
        return;
      }
      const role = await db.role.findFirstOrThrow({ where: { key: 'super_admin' } });
      await db.user.create({
        data: {
          email,
          name: 'Super Admin',
          passwordHash: await hashPassword(password),
          roles: { create: { roleId: role.id } },
        },
      });
      console.warn(
        `Created Super Admin ${email} in school "${school.slug}". Change the password after first sign-in.`,
      );
    });
  } finally {
    await db.$disconnect();
  }
}
