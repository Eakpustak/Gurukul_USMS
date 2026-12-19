import type { PersonalDataSource } from '../../../platform/personal-data.js';
import { privacyRepo } from './privacy.repo.js';

/** Consents in a child's data copy. Kept as evidence when a child's data is erased (§13). */
export const privacyPersonalData: PersonalDataSource = {
  moduleKey: 'privacy',
  order: 70,
  async copy(db, studentId) {
    const rows = await privacyRepo.consents(db, [studentId]);
    return [
      {
        title: 'Consents',
        columns: ['Date', 'For', 'Answer', 'By', 'How', 'Notice version'],
        rows: rows.map((r) => [
          (r.signedOn ?? r.at).toISOString().slice(0, 10),
          r.purposeTitle,
          r.given ? 'Yes' : 'No',
          `${r.guardianName} (${r.relation})`,
          r.channel === 'paper' ? 'Signed form' : 'Parent app',
          String(r.notice.version),
        ]),
      },
    ];
  },
};
