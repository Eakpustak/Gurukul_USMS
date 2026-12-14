import type { FastifyBaseLogger } from 'fastify';
import { todayIst } from '@usms/shared';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { studentsLeftOnOrBefore } from '../../students/index.js';
import { healthRepo } from '../repo/health.repo.js';

export const ERASE_JOB = 'health.erase';
/** Years a child's health record is kept after they leave (health.md §13 (4)). */
export const KEEP_YEARS = 3;
const SYSTEM: AuditRequestMeta = {
  actorId: null,
  actorRole: 'system',
  ip: null,
  ua: null,
  requestId: null,
};

/** The same day `n` years earlier (29 Feb → 28 Feb), as YYYY-MM-DD. */
export const yearsBefore = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const day = m === 2 && d === 29 ? 28 : d;
  return new Date(Date.UTC(y - n, m - 1, day)).toISOString().slice(0, 10);
};

/**
 * Once a day per school (platform scheduler, health.md §10): erases the health content of
 * children who left or graduated 3 or more years ago (§13 (4)): profile, parents' suggestions,
 * sick-room visits, vaccinations and check-ups. Dates, outcomes and counts stay. One audit entry
 * per run, with the counts only.
 */
export function erasureService(ctx: PlatformContext) {
  return {
    async daily(log?: FastifyBaseLogger, today = todayIst()) {
      const upTo = yearsBefore(today, KEEP_YEARS);
      const ids = await studentsLeftOnOrBefore(ctx.db, upTo);
      const counts = await ctx.db.$transaction(async (tx) => {
        const c = await healthRepo.eraseStudents(tx, ids, new Date());
        const total = c.profiles + c.suggestions + c.visits + c.records;
        if (total)
          await ctx.audit.record(tx, SYSTEM, {
            action: 'health.erase',
            entity: 'health_profile',
            entityId: null,
            after: { leftOnOrBefore: upTo, ...c },
          });
        return c;
      });
      log?.info({ job: ERASE_JOB, ...counts }, 'health erasure');
      return counts;
    },
  };
}
