import type { Db, Prisma } from '../../../platform/db/index.js';
import { tenant } from '../../../platform/tenant.js';

type Q = Db | Prisma.TransactionClient;

/** Prisma queries for health profiles (`hlt_profiles`). */
export const healthRepo = {
  find(db: Q, studentId: string) {
    return db.healthProfile.findUnique({
      where: { schoolId_studentId: { schoolId: tenant.requireSchoolId(), studentId } },
    });
  },
  ofStudents(db: Q, studentIds: string[]) {
    return db.healthProfile.findMany({ where: { studentId: { in: studentIds }, hasAlert: true } });
  },
  upsert(tx: Q, studentId: string, sealed: string | null, hasAlert: boolean, by: string | null) {
    return tx.healthProfile.upsert({
      where: { schoolId_studentId: { schoolId: tenant.requireSchoolId(), studentId } },
      create: { studentId, sealed, hasAlert, updatedBy: by },
      update: { sealed, hasAlert, updatedBy: by },
    });
  },
  async userName(db: Q, userId: string | null) {
    if (!userId) return null;
    const u = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
    return u?.name ?? null;
  },
};
