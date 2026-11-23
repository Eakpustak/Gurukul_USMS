import type { AuditWriter } from './platform/context.js';
import type { Db } from './platform/db/index.js';
import type { ModuleRegistry } from './platform/registry/registry.js';
import { allSchools, ensureSchool } from './platform/schools.js';
import { tenant } from './platform/tenant.js';
import { seedSystemRoles } from './modules/core-rbac/index.js';
import { ensureSchoolProfile } from './modules/core-settings/index.js';

/**
 * Boot (ARCHITECTURE §5.3) for every school on the deployment (ADR-020): makes sure the
 * DEFAULT_SCHOOL exists, syncs module/flag rows and the permission catalogue, then gives each
 * school its system roles and profile. Idempotent.
 */
export async function provisionSchools(
  db: Db,
  registry: ModuleRegistry,
  opts: { defaultSchool?: string; schoolName: string; audit?: AuditWriter },
): Promise<void> {
  if (opts.defaultSchool) await ensureSchool(db, opts.defaultSchool, opts.schoolName);
  await registry.sync();
  for (const school of await allSchools(db)) {
    await tenant.run(school.id, async () => {
      await seedSystemRoles(db, opts.audit);
      await ensureSchoolProfile(db, school.name);
    });
  }
}

/** Adds one school and gives it modules, roles and a profile. Returns its id. */
export async function provisionSchool(
  db: Db,
  registry: ModuleRegistry,
  school: { slug: string; name: string },
  audit?: AuditWriter,
): Promise<string> {
  const id = await ensureSchool(db, school.slug, school.name);
  await registry.sync(id);
  await tenant.run(id, async () => {
    await seedSystemRoles(db, audit);
    await ensureSchoolProfile(db, school.name);
  });
  return id;
}
