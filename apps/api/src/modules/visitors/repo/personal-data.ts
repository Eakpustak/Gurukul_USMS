import { todayIst } from '@usms/shared';
import type { PersonalDataSource } from '../../../platform/personal-data.js';

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Who may collect a child and who did. Names and relations only: phone numbers, IDs and photos
 * are the collector's own data, not the child's. Kept when a child's data is erased (privacy.md §13).
 */
export const visitorsPersonalData: PersonalDataSource = {
  moduleKey: 'visitors',
  order: 90,
  async copy(db, studentId) {
    const [people, passes] = await Promise.all([
      db.visitorPickupPerson.findMany({ where: { studentId }, orderBy: { createdAt: 'asc' } }),
      db.visitorGatePass.findMany({
        where: { studentId },
        orderBy: [{ passDate: 'asc' }, { number: 'asc' }],
      }),
    ]);
    return [
      {
        title: 'People allowed to collect the child (besides guardians)',
        columns: ['Name', 'Relation', 'Added', 'Removed'],
        rows: people.map((p) => [
          p.name,
          p.relation,
          todayIst(p.createdAt),
          p.removedAt ? todayIst(p.removedAt) : '',
        ]),
      },
      {
        title: 'Gate passes',
        columns: ['Date', 'Collected by', 'Relation', 'Reason', 'Status'],
        rows: passes.map((p) => [
          day(p.passDate),
          p.collectorName,
          p.collectorRelation,
          p.reason,
          p.status,
        ]),
      },
    ];
  },
};
