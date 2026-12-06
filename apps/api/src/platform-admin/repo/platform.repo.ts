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

  schools(db: Db) {
    return db.school.findMany({ orderBy: { createdAt: 'asc' } });
  },

  school(db: Db, id: string) {
    return db.school.findUnique({ where: { id } });
  },

  schoolBySlug(db: Db, slug: string) {
    return db.school.findUnique({ where: { slug } });
  },

  updateSchool(db: Db, id: string, data: { name?: string; status?: 'active' | 'suspended' }) {
    return db.school.update({ where: { id }, data });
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
