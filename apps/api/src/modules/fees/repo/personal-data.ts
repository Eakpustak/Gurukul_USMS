import { formatPaise } from '@usms/shared';
import type { PersonalDataSource } from '../../../platform/personal-data.js';

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Fees in a child's data copy. Kept when a child's data is erased (privacy.md §13). */
export const feesPersonalData: PersonalDataSource = {
  moduleKey: 'fees',
  order: 30,
  async copy(db, studentId) {
    const [dues, paid] = await Promise.all([
      db.feeDue.findMany({ where: { studentId }, orderBy: { dueOn: 'asc' } }),
      db.feePayment.findMany({ where: { studentId }, orderBy: { receivedOn: 'asc' } }),
    ]);
    return [
      {
        title: 'Fees charged',
        columns: ['For', 'Due on', 'Amount'],
        rows: dues.map((d) => [d.name, day(d.dueOn), formatPaise(d.totalPaise - d.reducedPaise)]),
      },
      {
        title: 'Fee payments',
        columns: ['Receipt', 'Date', 'How', 'Amount', 'Status'],
        rows: paid.map((p) => [
          p.receiptNo ?? '',
          day(p.receivedOn),
          p.mode.replaceAll('_', ' '),
          formatPaise(p.amountPaise),
          p.status,
        ]),
      },
    ];
  },
};
