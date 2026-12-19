import type { PersonalDataSource } from '../../../platform/personal-data.js';

const day = (d: Date) => d.toISOString().slice(0, 10);
const when = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** Stays, night roll-calls and outings. Kept when a child's data is erased (privacy.md §13). */
export const hostelPersonalData: PersonalDataSource = {
  moduleKey: 'hostel',
  order: 85,
  async copy(db, studentId) {
    const [stays, marks, outings] = await Promise.all([
      db.hostelStay.findMany({
        where: { studentId },
        include: { bed: { include: { room: { include: { block: true } } } } },
        orderBy: { startsOn: 'asc' },
      }),
      db.hostelRollCallMark.findMany({
        where: { studentId },
        include: { rollCall: { select: { onDate: true } } },
        orderBy: { rollCall: { onDate: 'asc' } },
      }),
      db.hostelOuting.findMany({ where: { studentId }, orderBy: { leavesAt: 'asc' } }),
    ]);
    return [
      {
        title: 'Hostel stays',
        columns: ['Bed', 'From', 'To', 'Why it ended'],
        rows: stays.map((s) => [
          `${s.bed.room.block.name}, room ${s.bed.room.name}, bed ${s.bed.label}`,
          day(s.startsOn),
          s.endsOn ? day(s.endsOn) : 'Still staying',
          s.endReason ?? '',
        ]),
      },
      {
        title: 'Hostel night roll-call',
        columns: ['Night', 'Marked', 'Note'],
        rows: marks.map((m) => [day(m.rollCall.onDate), m.status, m.note ?? '']),
      },
      {
        title: 'Hostel outings',
        columns: ['Kind', 'Leaving', 'Back by', 'Reason', 'Status', 'Handed to'],
        rows: outings.map((o) => [
          o.kind === 'home' ? 'Home visit' : 'Outing',
          when.format(o.leavesAt),
          when.format(o.returnsBy),
          o.reason,
          o.status,
          o.handedTo ?? '',
        ]),
      },
    ];
  },
};
