import type { Db, Prisma } from '../../platform/db/index.js';

/**
 * Platform tables (ADR-025) and cross-school counts. Every call runs outside any school
 * (`tenant.platform`), as the connection's own role; usms_app can't reach these tables.
 * The counts read only `school_id` groups: no names, marks or money leave a school.
 */
export const platformRepo = {
  operatorByEmail(db: Db, email: string) {
    return db.platformOperator.findUnique({ where: { email } });
  },

  operator(db: Db, id: string) {
    return db.platformOperator.findUnique({ where: { id } });
  },

  createOperator(db: Db, data: Prisma.PlatformOperatorCreateInput) {
    return db.platformOperator.create({ data });
  },

  updateOperator(db: Db, id: string, data: Prisma.PlatformOperatorUpdateInput) {
    return db.platformOperator.update({ where: { id }, data });
  },

  createSession(db: Db, operatorId: string, expiresAt: Date, ip: string | null) {
    return db.platformSession.create({ data: { operatorId, expiresAt, ip } });
  },

  session(db: Db, id: string) {
    return db.platformSession.findUnique({ where: { id } });
  },

  revokeSession(db: Db, id: string) {
    return db.platformSession.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },

  revokeOperatorSessions(db: Db, operatorId: string, exceptId?: string) {
    return db.platformSession.updateMany({
      where: { operatorId, revokedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) },
      data: { revokedAt: new Date() },
    });
  },

  appVersion(db: Db, platform: string) {
    return db.platformAppVersion.findUnique({ where: { platform } });
  },
  saveAppVersion(
    db: Db,
    platform: string,
    data: { latest: string; minimum: string; storeUrl: string; updatedBy: string },
  ) {
    return db.platformAppVersion.upsert({
      where: { platform },
      create: { platform, ...data },
      update: data,
    });
  },

  audit(
    db: Db,
    e: {
      operatorId: string | null;
      action: string;
      schoolId?: string | null;
      detail?: Prisma.InputJsonValue;
      ip: string | null;
    },
  ) {
    return db.platformAuditLog.create({
      data: {
        operatorId: e.operatorId,
        action: e.action,
        schoolId: e.schoolId ?? null,
        detail: e.detail,
        ip: e.ip,
      },
    });
  },

  recentAudit(db: Db, limit: number) {
    return db.platformAuditLog.findMany({ orderBy: { at: 'desc' }, take: limit });
  },

  operatorNames(db: Db, ids: string[]) {
    return db.platformOperator.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
  },

  services(db: Db, schoolId: string | null) {
    return db.platformService.findMany({ where: { schoolId } });
  },

  async saveService(
    db: Db,
    schoolId: string | null,
    kind: string,
    data: { settings: Prisma.InputJsonValue; secret?: string | null; updatedBy: string },
  ) {
    const found = await db.platformService.findFirst({ where: { schoolId, kind } });
    return found
      ? db.platformService.update({ where: { id: found.id }, data })
      : db.platformService.create({ data: { schoolId, kind, ...data } });
  },

  removeService(db: Db, schoolId: string | null, kind: string) {
    return db.platformService.deleteMany({ where: { schoolId, kind } });
  },

  schools(db: Db) {
    return db.school.findMany({ orderBy: { createdAt: 'asc' } });
  },

  school(db: Db, id: string) {
    return db.school.findUnique({ where: { id } });
  },

  schoolBySlug(db: Db, slug: string) {
    return db.school.findUnique({ where: { slug } });
  },

  updateSchool(
    db: Db,
    id: string,
    data: {
      name?: string;
      status?: 'active' | 'suspended';
      parentLanguages?: string[];
      colours?: string[];
      lightShade?: string;
    },
  ) {
    return db.school.update({ where: { id }, data });
  },

  markForDelete(db: Db, id: string, deleteAfter: Date, by: string) {
    return db.school.update({
      where: { id },
      data: { status: 'suspended', deleteAfter, deleteRequestedBy: by },
    });
  },

  restore(db: Db, id: string) {
    return db.school.update({
      where: { id },
      data: { status: 'active', deleteAfter: null, deleteRequestedBy: null },
    });
  },

  dueForPurge(db: Db, now: Date) {
    return db.school.findMany({
      where: { deleteAfter: { lte: now } },
      select: { id: true, slug: true, name: true },
    });
  },

  /**
   * Erases one school for good: every row of every table with a `school_id`, then the school.
   * Tables are tried in passes (a savepoint each) until foreign keys let each one go, so new
   * tables need no change here. Returns the stored file keys for the caller to erase after commit.
   * Runs as the connection's own role (no RLS), only from the purge.
   */
  async purgeSchool(db: Db, schoolId: string): Promise<string[]> {
    return db.$transaction(
      async (tx) => {
        // Locks the row: two instances never purge the same school twice.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM schools WHERE id = ${schoolId}::uuid AND delete_after <= now()
          FOR UPDATE SKIP LOCKED`;
        if (!locked.length) return [];
        // Lets this transaction erase the school's own audit rows (see migration school_delete).
        await tx.$executeRaw`SELECT set_config('app.purge_school', ${schoolId}, true)`;
        const keys = (
          await tx.$queryRaw<
            Array<{ key: string }>
          >`SELECT key FROM files WHERE school_id = ${schoolId}::uuid`
        ).map((r) => r.key);
        let left = (
          await tx.$queryRaw<Array<{ t: string }>>`
            SELECT c.table_name AS t FROM information_schema.columns c
            JOIN information_schema.tables x ON x.table_name = c.table_name AND x.table_schema = c.table_schema
            WHERE c.table_schema = current_schema() AND c.column_name = 'school_id'
              AND x.table_type = 'BASE TABLE' AND c.table_name NOT LIKE 'platform\_%'`
        ).map((r) => r.t);
        while (left.length) {
          const blocked: string[] = [];
          for (const t of left) {
            await tx.$executeRawUnsafe('SAVEPOINT purge_t');
            try {
              await tx.$executeRawUnsafe(
                `DELETE FROM "${t.replace(/"/g, '')}" WHERE school_id = $1::uuid`,
                schoolId,
              );
              await tx.$executeRawUnsafe('RELEASE SAVEPOINT purge_t');
            } catch {
              await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT purge_t');
              blocked.push(t);
            }
          }
          if (blocked.length === left.length)
            throw new Error(`purge stuck on: ${blocked.join(', ')}`);
          left = blocked;
        }
        await tx.$executeRaw`DELETE FROM schools WHERE id = ${schoolId}::uuid`;
        return keys;
      },
      { timeout: 10 * 60_000, maxWait: 30_000 },
    );
  },

  /** Per-school counts for the list: current students, current staff, active logins, modules on. */
  async counts(db: Db) {
    const rows = await db.$queryRaw<
      Array<{
        school_id: string;
        students: bigint;
        staff: bigint;
        logins: bigint;
        modules: bigint;
        last_login: Date | null;
      }>
    >`
      SELECT s.id AS school_id,
             (SELECT count(*) FROM students x WHERE x.school_id = s.id AND x.status = 'active') AS students,
             (SELECT count(*) FROM staff x WHERE x.school_id = s.id AND x.status = 'active') AS staff,
             (SELECT count(*) FROM users x WHERE x.school_id = s.id AND x.status = 'active') AS logins,
             (SELECT count(*) FROM module_state x WHERE x.school_id = s.id AND x.enabled) AS modules,
             (SELECT max(x.last_login_at) FROM users x WHERE x.school_id = s.id) AS last_login
      FROM schools s`;
    return new Map(
      rows.map((r) => [
        r.school_id,
        {
          students: Number(r.students),
          staff: Number(r.staff),
          logins: Number(r.logins),
          modulesOn: Number(r.modules),
          lastSignInAt: r.last_login,
        },
      ]),
    );
  },
};
