import { todayIst } from '@usms/shared';
import type { PersonalDataSource } from '../../../platform/personal-data.js';

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Homework a child handed in. Kept when a child's data is erased (privacy.md §13). */
export const homeworkPersonalData: PersonalDataSource = {
  moduleKey: 'homework',
  order: 45,
  async copy(db, studentId) {
    const rows = await db.homeworkHandIn.findMany({
      where: { studentId },
      include: {
        homework: { select: { title: true, dueOn: true, subject: { select: { name: true } } } },
        files: { select: { fileName: true }, orderBy: { createdAt: 'asc' } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return [
      {
        title: 'Homework handed in',
        columns: ['Homework', 'Due', 'Handed in', 'Answer', 'Files', 'Teacher’s review'],
        rows: rows.map((r) => [
          `${r.homework.subject.name}: ${r.homework.title}`,
          day(r.homework.dueOn),
          r.handedInAt ? `${todayIst(r.handedInAt)}${r.late ? ' (late)' : ''}` : 'Not yet',
          r.text ?? '',
          r.files.map((f) => f.fileName).join(', '),
          [r.reviewMark?.replaceAll('_', ' '), r.reviewRemark, r.returnNote]
            .filter(Boolean)
            .join('; '),
        ]),
      },
    ];
  },
};
