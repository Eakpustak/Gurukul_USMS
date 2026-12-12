import type { Tx } from '../../../platform/context.js';
import { DbNull, type Db, type Prisma } from '../../../platform/db/index.js';
import { tenant } from '../../../platform/tenant.js';

type Q = Db | Tx;

/** adm_settings and adm_form_codes (admissions.md §5). */
export const formRepo = {
  settings(db: Q) {
    return db.admissionSettings.findFirst();
  },

  saveSettings(
    tx: Tx,
    data: Omit<Prisma.AdmissionSettingsUncheckedCreateInput, 'id' | 'schoolId'>,
  ) {
    return tx.admissionSettings.upsert({
      where: { schoolId: tenant.requireSchoolId() },
      create: data,
      update: data,
    });
  },

  codesSince(db: Q, by: { phone: string } | { ip: string }, since: Date) {
    return db.admissionFormCode.count({ where: { ...by, createdAt: { gte: since } } });
  },

  openCode(
    db: Q,
    data: { id: string; phone: string; codeHash: string; expiresAt: Date; ip: string | null },
  ) {
    return db.admissionFormCode.create({ data });
  },

  /** The newest unused, unexpired code for the mobile. */
  liveCode(db: Q, phone: string) {
    return db.admissionFormCode.findFirst({
      where: { phone, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
  },

  /** A wrong try; the last allowed try burns the code. */
  failCode(db: Q, id: string, burn: boolean) {
    return db.admissionFormCode.update({
      where: { id },
      data: { attempts: { increment: 1 }, ...(burn ? { usedAt: new Date() } : {}) },
    });
  },

  /** Uses the code once; false if it was used meanwhile. */
  async useCode(tx: Tx, id: string) {
    const r = await tx.admissionFormCode.updateMany({
      where: { id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return r.count === 1;
  },

  /** One online application at a time per mobile and year (the limits are counted after). */
  async lockPhone(tx: Tx, yearId: string, phone: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`adm_phone:${yearId}:${phone}`}))`;
  },

  onlineByPhone(tx: Tx, yearId: string, phone: string) {
    return tx.admissionApplication.findMany({
      where: { yearId, guardianPhone: phone, source: 'online' },
      select: { classId: true, firstName: true, lastName: true },
    });
  },

  /** A form waiting for its online form fee (slice 7). */
  createSubmission(
    tx: Tx,
    data: {
      id: string;
      yearId: string;
      classId: string;
      phone: string;
      details: object;
      consentText: string;
      consentedAt: Date;
    },
  ) {
    return tx.admissionOnlineSubmission.create({ data });
  },

  submission(db: Q, id: string) {
    return db.admissionOnlineSubmission.findUnique({
      where: { id },
      include: { schoolClass: { select: { name: true, stream: true } } },
    });
  },

  /** Locks a submission while it becomes the application (once). */
  async lockSubmission(tx: Tx, id: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM adm_online_submissions WHERE id = ${id}::uuid FOR UPDATE`;
    if (!rows.length) return null;
    return tx.admissionOnlineSubmission.findUnique({ where: { id } });
  },

  markSent(tx: Tx, id: string) {
    return tx.admissionOnlineSubmission.update({
      where: { id },
      data: { status: 'sent', sentAt: new Date(), details: DbNull, phone: null },
    });
  },

  /** Forms never paid for are deleted after 30 days (daily housekeeping). */
  purgeSubmissions(db: Q, before: Date) {
    return db.admissionOnlineSubmission.deleteMany({
      where: { status: 'pending', createdAt: { lt: before } },
    });
  },

  /** Codes are only needed for the limits: older than 30 days are deleted. */
  purgeCodes(db: Q, before: Date) {
    return db.admissionFormCode.deleteMany({ where: { createdAt: { lt: before } } });
  },
};
