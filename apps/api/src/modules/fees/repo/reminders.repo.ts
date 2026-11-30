import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

/** Fee reminders sent to parents (`fees_reminders`). */
export const remindersRepo = {
  /** Last reminder per student (any kind). */
  async lastSent(db: Q, studentIds: string[]) {
    if (!studentIds.length) return new Map<string, Date>();
    const rows = await db.feeReminder.groupBy({
      by: ['studentId'],
      where: { studentId: { in: studentIds } },
      _max: { sentAt: true },
    });
    return new Map(rows.map((r) => [r.studentId, r._max.sentAt!]));
  },

  add(
    tx: Tx,
    data: {
      studentId: string;
      kind: string;
      amountPaise: number;
      text: string;
      recipients: number;
      sentBy: string | null;
    },
  ) {
    return tx.feeReminder.create({ data });
  },

  /** Serialises reminders for one student (the 7-day limit). */
  async lockStudent(tx: Tx, studentId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`remind:${studentId}`}))`;
  },
};
