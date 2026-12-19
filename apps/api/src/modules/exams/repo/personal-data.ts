import type { PersonalDataSource } from '../../../platform/personal-data.js';

/** Marks in a child's data copy. Kept when a child's data is erased (privacy.md §13). */
export const examsPersonalData: PersonalDataSource = {
  moduleKey: 'exams',
  order: 40,
  async copy(db, studentId) {
    const rows = await db.examMark.findMany({
      where: { studentId },
      include: { paper: { include: { exam: true, subject: true } } },
      orderBy: { paper: { date: 'asc' } },
    });
    return [
      {
        title: 'Exam marks',
        columns: ['Exam', 'Subject', 'Marks', 'Out of'],
        rows: rows.map((m) => [
          m.paper.exam.name,
          m.paper.subject.name,
          m.code ?? m.marks?.toString() ?? '',
          String(m.paper.maxMarks),
        ]),
      },
    ];
  },
};
