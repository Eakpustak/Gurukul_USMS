import { ADMISSION_STAGE_LABEL } from '@usms/shared';
import type { PersonalDataSource } from '../../../platform/personal-data.js';

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');

/**
 * The admission application a child was admitted from. Kept when a child's data is erased: whether
 * it goes too is open for the lawyer (privacy.md §13).
 */
export const admissionsPersonalData: PersonalDataSource = {
  moduleKey: 'admissions',
  order: 15,
  async copy(db, studentId) {
    const r = await db.admissionApplication.findUnique({
      where: { studentId },
      include: { schoolClass: { select: { name: true } } },
    });
    return [
      {
        title: 'Admission application',
        columns: ['What', 'Answer'],
        rows: r
          ? [
              ['Number', `A-${String(r.seq).padStart(4, '0')}`],
              ['Received', day(r.createdAt)],
              ['Class', r.schoolClass.name],
              ['Stage', ADMISSION_STAGE_LABEL[r.stage as keyof typeof ADMISSION_STAGE_LABEL]],
              ['Child', [r.firstName, r.lastName].filter(Boolean).join(' ')],
              ['Date of birth', day(r.dob)],
              ['Previous school', r.previousSchool ?? ''],
              [
                'Parent',
                [r.guardianName, r.guardianRelation, r.guardianPhone, r.guardianEmail]
                  .filter(Boolean)
                  .join(', '),
              ],
              ['Office note', r.note ?? ''],
              ['Agreed to', r.consentText ? `${r.consentText} (${day(r.consentedAt)})` : ''],
            ].filter(([, v]) => v)
          : [],
      },
    ];
  },
};
