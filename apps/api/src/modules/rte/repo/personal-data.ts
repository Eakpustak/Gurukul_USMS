import { formatPaise, SCHOLARSHIP_STATUS_LABEL } from '@usms/shared';
import type { PersonalDataSource } from '../../../platform/personal-data.js';

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
const money = (paise: number | null) => (paise === null ? '' : formatPaise(paise));

/** RTE seat and scholarships. Kept when a child's data is erased (privacy.md §13). */
export const rtePersonalData: PersonalDataSource = {
  moduleKey: 'rte',
  order: 35,
  async copy(db, studentId) {
    const [seats, scholarships] = await Promise.all([
      db.rteStudent.findMany({ where: { studentId }, orderBy: { allottedOn: 'asc' } }),
      db.rteScholarship.findMany({
        where: { studentId },
        include: { scheme: { select: { name: true } } },
        orderBy: { appliedOn: 'asc' },
      }),
    ]);
    return [
      {
        title: 'RTE seat',
        columns: ['Allotted', 'Reference', 'Ended', 'Why it ended', 'Note'],
        rows: seats.map((r) => [
          day(r.allottedOn),
          r.allotmentRef ?? '',
          day(r.endedOn),
          r.endReason ?? '',
          r.note ?? '',
        ]),
      },
      {
        title: 'Scholarships',
        columns: [
          'Scheme',
          'Application no.',
          'Applied',
          'Status',
          'Sanctioned',
          'Received',
          'Note',
        ],
        rows: scholarships.map((r) => [
          r.scheme.name,
          r.applicationNo ?? '',
          day(r.appliedOn),
          SCHOLARSHIP_STATUS_LABEL[r.status as keyof typeof SCHOLARSHIP_STATUS_LABEL] ?? r.status,
          money(r.sanctionedPaise),
          [money(r.receivedPaise), day(r.receivedOn)].filter(Boolean).join(' on '),
          [r.reason, r.note].filter(Boolean).join(' · '),
        ]),
      },
    ];
  },
};
