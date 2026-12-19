import { describe, expect, it } from 'vitest';
import { emptyCounts, type AttendanceDay, type AttendanceDaySection } from '@usms/shared';
import { todayTile } from './today';

const sec = (
  n: number,
  students: number,
  counts?: Partial<ReturnType<typeof emptyCounts>>,
): AttendanceDaySection => ({
  sectionId: `00000000-0000-7000-8000-00000000000${n}`,
  classLabel: `Class ${n}`,
  sectionName: 'A',
  sortOrder: n,
  students,
  canMark: true,
  marked: counts
    ? { submittedAt: '2026-11-29T03:00:00Z', counts: { ...emptyCounts(), ...counts } }
    : null,
});

const day = (sections: AttendanceDaySection[]): AttendanceDay => ({
  date: '2026-11-29',
  today: '2026-11-29',
  open: true,
  closed: null,
  sections,
});

describe('todayTile', () => {
  it('counts marked sections and sums their statuses', () => {
    const t = todayTile(
      day([
        sec(1, 30, { present: 28, absent: 2 }),
        sec(2, 25, { present: 24, leave: 1 }),
        sec(3, 20),
      ]),
    );
    expect(t.total).toBe(3);
    expect(t.marked).toBe(2);
    expect(t.counts).toEqual({ present: 52, absent: 2, late: 0, half_day: 0, leave: 1 });
    expect(t.markedStudents).toBe(55);
    expect(t.pending).toEqual([
      { sectionId: sec(3, 20).sectionId, label: 'Class 3 · A', students: 20, canMark: true },
    ]);
  });

  it('ignores sections without students', () => {
    const t = todayTile(day([sec(1, 0), sec(2, 10)]));
    expect(t.total).toBe(1);
    expect(t.pending).toHaveLength(1);
  });

  it('handles a teacher with no sections', () => {
    const t = todayTile(day([]));
    expect(t).toMatchObject({ total: 0, marked: 0, pending: [], markedStudents: 0 });
  });
});
