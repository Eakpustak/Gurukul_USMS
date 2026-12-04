import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

/** Report card settings (on `exam_settings`) and class teacher remarks (slice 7). */
export const reportCardsRepo = {
  settings(db: Q) {
    return db.examSettings.findFirst();
  },

  /** The school's settings row (created with defaults if missing). */
  ensureSettings(tx: Tx, schoolId: string) {
    return tx.examSettings.upsert({ where: { schoolId }, create: {}, update: {} });
  },

  saveSettings(
    tx: Tx,
    schoolId: string,
    row: {
      cardAttendance: boolean;
      cardRemarks: boolean;
      cardRank: boolean;
      cardSignature: string;
      updatedBy: string | null;
    },
  ) {
    return tx.examSettings.upsert({ where: { schoolId }, create: row, update: row });
  },

  saveTicketInstructions(tx: Tx, schoolId: string, instructions: string | null, by: string | null) {
    const data = { ticketInstructions: instructions, updatedBy: by };
    return tx.examSettings.upsert({ where: { schoolId }, create: data, update: data });
  },

  setImage(
    tx: Tx,
    schoolId: string,
    image: 'logo' | 'signature',
    fileId: string | null,
    updatedBy: string | null,
  ) {
    const data =
      image === 'logo' ? { logoFileId: fileId, updatedBy } : { signatureFileId: fileId, updatedBy };
    return tx.examSettings.upsert({ where: { schoolId }, create: data, update: data });
  },

  remarks(db: Q, resultId: string, studentIds: string[]) {
    if (!studentIds.length) return Promise.resolve([]);
    return db.examResultRemark.findMany({
      where: { resultId, studentId: { in: studentIds } },
      select: { studentId: true, remark: true },
    });
  },

  saveRemark(tx: Tx, resultId: string, studentId: string, remark: string, by: string | null) {
    return tx.examResultRemark.upsert({
      where: { resultId_studentId: { resultId, studentId } },
      create: { resultId, studentId, remark, writtenBy: by },
      update: { remark, writtenBy: by },
    });
  },

  async clearRemark(tx: Tx, resultId: string, studentId: string) {
    const r = await tx.examResultRemark.deleteMany({ where: { resultId, studentId } });
    return r.count > 0;
  },
};
