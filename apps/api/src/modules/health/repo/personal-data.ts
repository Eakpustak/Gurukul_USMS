import type { PlatformContext } from '../../../platform/context.js';
import type { PersonalDataSource } from '../../../platform/personal-data.js';
import { sealer } from '../services/sealed.js';
import { healthRepo } from './health.repo.js';

const day = (d: Date) => d.toISOString().slice(0, 10);
/** "doctorPhone" → "Doctor phone" */
const words = (k: string) =>
  k.charAt(0).toUpperCase() + k.slice(1).replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
const told = (o: Record<string, unknown>) =>
  Object.entries(o)
    .filter(([, v]) => v !== null && v !== '' && typeof v !== 'object')
    .map(([k, v]) => `${words(k)}: ${String(v)}`)
    .join('; ');

/** The health record's part of a child's data (privacy.md §13). */
export const healthPersonalData = (ctx: PlatformContext): PersonalDataSource => {
  const { raw } = sealer(ctx);
  return {
    moduleKey: 'health',
    order: 60,
    async copy(db, studentId) {
      const [profile, records, visits] = await Promise.all([
        healthRepo.find(db, studentId),
        healthRepo.liveRecords(db, studentId),
        healthRepo.allVisitsOf(db, studentId),
      ]);
      return [
        {
          title: 'Health record',
          columns: ['Detail', 'What we hold'],
          rows: profile?.sealed
            ? Object.entries(raw(profile.sealed))
                .filter(([, v]) => v !== null && v !== '')
                .map(([k, v]) => [words(k), String(v)])
            : [],
        },
        {
          title: 'Vaccinations and check-ups',
          columns: ['Date', 'Kind', 'Details'],
          rows: records.map((r) => [day(r.onDate), r.kind, r.sealed ? told(raw(r.sealed)) : '']),
        },
        {
          title: 'Sick-room visits',
          columns: ['Date', 'Details', 'Then'],
          rows: visits.map((v) => [
            day(v.visitDate),
            v.sealed ? told(raw(v.sealed)) : '',
            v.outcome,
          ]),
        },
      ];
    },
    async erase(tx, studentId, at) {
      const c = await healthRepo.eraseStudents(tx, [studentId], at);
      return {
        counts: {
          healthProfiles: c.profiles,
          healthSuggestions: c.suggestions,
          sickRoomVisits: c.visits,
          healthRecords: c.records,
        },
      };
    },
  };
};
