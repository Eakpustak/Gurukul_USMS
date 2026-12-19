import type { PersonalDataSource } from '../../../platform/personal-data.js';

const day = (d: Date) => d.toISOString().slice(0, 10);

/** When and where a child rode the school bus. Kept when a child's data is erased (privacy.md §13). */
export const transportPersonalData: PersonalDataSource = {
  moduleKey: 'transport',
  order: 80,
  async copy(db, studentId) {
    const rows = await db.transportRider.findMany({
      where: { studentId },
      include: { route: { select: { name: true } }, stop: { select: { name: true } } },
      orderBy: { startsOn: 'asc' },
    });
    return [
      {
        title: 'School bus',
        columns: ['Route', 'Stop', 'From', 'To', 'Why it ended'],
        rows: rows.map((r) => [
          r.route.name,
          r.stop.name,
          day(r.startsOn),
          r.endsOn ? day(r.endsOn) : 'Still riding',
          r.endReason ?? '',
        ]),
      },
    ];
  },
};
