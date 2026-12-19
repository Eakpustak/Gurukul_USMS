import type { PersonalDataSource } from '../../../platform/personal-data.js';

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Attendance in a child's data copy. Kept when a child's data is erased (privacy.md §13). */
export const attendancePersonalData: PersonalDataSource = {
  moduleKey: 'attendance',
  order: 20,
  async copy(db, studentId) {
    const [marks, leave] = await Promise.all([
      db.attendanceRecord.findMany({ where: { studentId }, orderBy: { date: 'asc' } }),
      db.leaveRequest.findMany({ where: { studentId }, orderBy: { fromDate: 'asc' } }),
    ]);
    return [
      {
        title: 'Attendance',
        columns: ['Date', 'Marked', 'Note'],
        rows: marks.map((m) => [day(m.date), m.status, m.note ?? '']),
      },
      {
        title: 'Leave requests',
        columns: ['From', 'To', 'Reason', 'Decision'],
        rows: leave.map((l) => [day(l.fromDate), day(l.toDate), l.reason, l.status]),
      },
    ];
  },
};
