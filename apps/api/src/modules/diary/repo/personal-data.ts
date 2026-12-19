import type { PersonalDataSource } from '../../../platform/personal-data.js';

/**
 * Diary pages are written for a whole section and name no child; what belongs to one child are
 * the notes about them and their parents' "Seen" (privacy.md §13).
 */
export const diaryPersonalData: PersonalDataSource = {
  moduleKey: 'diary',
  order: 50,
  async copy(db, studentId) {
    const rows = await db.diaryAck.findMany({
      where: { studentId },
      select: { seenAt: true, page: { select: { date: true } } },
      orderBy: { seenAt: 'asc' },
    });
    const notes = await db.diaryNote.findMany({
      where: { studentId, removedAt: null },
      select: { date: true, text: true, subject: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return [
      {
        title: 'Diary notes',
        columns: ['Date', 'Subject', 'Note'],
        rows: notes.map((n) => [n.date.toISOString().slice(0, 10), n.subject?.name ?? '', n.text]),
      },
      {
        title: 'Class diary seen by a parent',
        columns: ['Diary of', 'Seen on'],
        rows: rows.map((r) => [
          r.page.date.toISOString().slice(0, 10),
          r.seenAt.toISOString().slice(0, 10),
        ]),
      },
    ];
  },
  async erase(tx, studentId) {
    const r = await tx.diaryAck.deleteMany({ where: { studentId } });
    const n = await tx.diaryNote.deleteMany({ where: { studentId } });
    return { counts: { diarySeen: r.count, diaryNotes: n.count } };
  },
};
