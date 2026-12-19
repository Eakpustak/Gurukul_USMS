import { CERTIFICATE_STATUS_LABEL, CERTIFICATE_TYPE_LABEL } from '@usms/shared';
import type { PersonalDataSource } from '../../../platform/personal-data.js';

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');

/** Certificates asked for and issued. Kept when a child's data is erased (privacy.md §13 (2)). */
export const certificatesPersonalData: PersonalDataSource = {
  moduleKey: 'certificates',
  order: 42,
  async copy(db, studentId) {
    const rows = await db.certificate.findMany({
      where: { studentId },
      orderBy: { requestedAt: 'asc' },
    });
    return [
      {
        title: 'Certificates',
        columns: ['Certificate', 'Number', 'Asked for', 'Decided', 'Status', 'Purpose', 'Remark'],
        rows: rows.map((r) => [
          CERTIFICATE_TYPE_LABEL[r.type as keyof typeof CERTIFICATE_TYPE_LABEL] ?? r.type,
          r.number ?? '',
          day(r.requestedAt),
          day(r.decidedAt),
          CERTIFICATE_STATUS_LABEL[r.status as keyof typeof CERTIFICATE_STATUS_LABEL] ?? r.status,
          r.purpose ?? '',
          r.remark ?? '',
        ]),
      },
    ];
  },
};
