import { formatPaise } from '@usms/shared';
import type { PersonalDataSource } from '../../../platform/personal-data.js';

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Books a child borrowed. Kept when a child's data is erased (privacy.md §13). */
export const libraryBooksPersonalData: PersonalDataSource = {
  moduleKey: 'library-books',
  order: 70,
  async copy(db, studentId) {
    const rows = await db.libraryLoan.findMany({
      where: { studentId },
      include: { copy: { select: { accessionNo: true, title: { select: { title: true } } } } },
      orderBy: [{ issuedOn: 'asc' }, { createdAt: 'asc' }],
    });
    const money = (paise: number, waived: string | null) =>
      paise ? `${formatPaise(paise)}${waived ? ` (waived: ${waived})` : ''}` : '';
    return [
      {
        title: 'Library books borrowed',
        columns: ['Book', 'Issued', 'Due', 'Returned', 'Late fine', 'Lost or damaged charge'],
        rows: rows.map((r) => [
          `${r.copy.title.title} (no. ${r.copy.accessionNo})`,
          day(r.issuedOn),
          day(r.dueOn),
          r.returnedOn ? `${day(r.returnedOn)} (${r.outcome ?? 'returned'})` : 'Not yet',
          money(r.finePaise, r.fineWaivedReason),
          money(r.chargePaise, r.chargeWaivedReason),
        ]),
      },
    ];
  },
};
