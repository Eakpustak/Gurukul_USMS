import type { Db } from '../../../platform/db/index.js';

/** Counts for the "Fees today" tile (slice 12). */
export const dashboardRepo = {
  chequesPending: (db: Db) => db.feePayment.count({ where: { status: 'pending' } }),
  concessionsPending: (db: Db, yearId: string) =>
    db.feeConcession.count({ where: { status: 'pending', academicYearId: yearId } }),
  cashDaysAwaiting: (db: Db) => db.feeCashClose.count({ where: { status: 'awaiting_approval' } }),
  adjustmentsPending: (db: Db) => db.feeAdjustment.count({ where: { status: 'pending' } }),
  creditRefunds: (db: Db, status: string) => db.feeCreditRefund.count({ where: { status } }),
  refundsFailed: (db: Db) => db.feeRefund.count({ where: { status: 'failed' } }),
  onlineToCheck: (db: Db) => db.feeOnlineOrder.count({ where: { status: 'mismatch' } }),
};
