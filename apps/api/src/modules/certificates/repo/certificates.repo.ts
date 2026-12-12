import type { CertificateStatus, CertificateType } from '@usms/shared';
import type { Tx } from '../../../platform/context.js';
import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Tx;

const withYear = {
  academicYear: { select: { id: true, label: true } },
  copies: { orderBy: { copyNo: 'asc' } },
} as const;
export type CertificateRow = Prisma.CertificateGetPayload<{ include: typeof withYear }>;

/** Prisma queries for `cer_certificates` (certificates.md §5). */
export const certificatesRepo = {
  list(db: Q, f: { status?: CertificateStatus; type?: CertificateType; number?: string }) {
    return db.certificate.findMany({
      where: {
        status: f.status,
        type: f.type,
        number: f.number ? { contains: f.number, mode: 'insensitive' } : undefined,
      },
      include: withYear,
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
      take: 500,
    });
  },

  async counts(db: Q) {
    const rows = await db.certificate.groupBy({ by: ['status'], _count: { _all: true } });
    const of = (s: string) => rows.find((r) => r.status === s)?._count._all ?? 0;
    return {
      requested: of('requested'),
      issued: of('issued'),
      all: rows.reduce((n, r) => n + r._count._all, 0),
    };
  },

  find(db: Q, id: string) {
    return db.certificate.findUnique({ where: { id }, include: withYear });
  },

  /** The row, locked for a decision. */
  async lock(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM cer_certificates WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.certificate.findUnique({ where: { id }, include: withYear });
  },

  byCode(db: Q, verifyCode: string) {
    return db.certificate.findUnique({ where: { verifyCode }, include: withYear });
  },

  create(tx: Tx, data: Prisma.CertificateUncheckedCreateInput) {
    return tx.certificate.create({ data, include: withYear });
  },

  update(tx: Tx, id: string, data: Prisma.CertificateUncheckedUpdateInput) {
    return tx.certificate.update({ where: { id }, data, include: withYear });
  },

  /** Next number for a type in a year, one at a time per school (§13 (5)). */
  async nextSeq(tx: Tx, type: string, yearId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cer_seq:${type}:${yearId}`}))`;
    const r = await tx.certificate.aggregate({
      where: { type, academicYearId: yearId, seq: { not: null } },
      _max: { seq: true },
    });
    return (r._max.seq ?? 0) + 1;
  },

  /** The student's TC waiting or issued (one at a time, §13 (12)). */
  liveTc(db: Q, studentId: string) {
    return db.certificate.findFirst({
      where: { studentId, type: 'tc', status: { in: ['requested', 'issued'] } },
      select: { id: true, status: true },
    });
  },

  /** A duplicate copy, numbered after the last one (the certificate is locked). */
  async addCopy(tx: Tx, certificateId: string, reason: string, by: string) {
    const r = await tx.certificateCopy.aggregate({
      where: { certificateId },
      _max: { copyNo: true },
    });
    return tx.certificateCopy.create({
      data: { certificateId, copyNo: (r._max.copyNo ?? 0) + 1, reason, issuedBy: by },
    });
  },

  /** Display names of the people who requested / decided. */
  async names(db: Q, userIds: Array<string | null>) {
    const ids = [...new Set(userIds.filter((x): x is string => Boolean(x)))];
    if (!ids.length) return new Map<string, string>();
    const rows = await db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  },
};
