import type { FastifyBaseLogger } from 'fastify';
import { todayIst } from '@usms/shared';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { admissionsRepo } from '../repo/admissions.repo.js';
import { formRepo } from '../repo/form.repo.js';

export const ERASE_JOB = 'admissions.erase';
const SYSTEM: AuditRequestMeta = {
  actorId: null,
  actorRole: 'system',
  ip: null,
  ua: null,
  requestId: null,
};
const CODE_DAYS = 30;

/** The same day a year earlier (29 Feb → 28 Feb). */
export const yearBefore = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const day = m === 2 && d === 29 ? 28 : d;
  return new Date(Date.UTC(y - 1, m - 1, day));
};

/**
 * Admissions housekeeping, once a day per school (platform scheduler, admissions.md §10):
 * erases child and parent details of applications that never became students once a year has
 * passed since their admission year ended (§13 (19), (24)–(27)), and deletes public form codes
 * older than 30 days and online forms whose form fee was never paid (slice 7).
 */
export function erasureService(ctx: PlatformContext) {
  return {
    async daily(log?: FastifyBaseLogger, today = todayIst()) {
      // Ended before this date = its end date plus a year is already past.
      const endedBefore = yearBefore(today);
      const now = new Date();
      const erased = await ctx.db.$transaction(async (tx) => {
        const perYear = await admissionsRepo.eraseEnded(tx, endedBefore, now);
        if (perYear.length)
          await ctx.audit.record(tx, SYSTEM, {
            action: 'admissions.application.erase',
            entity: 'admission_application',
            entityId: null,
            after: { years: perYear },
          });
        return perYear.reduce((n, y) => n + y.count, 0);
      });
      const codes = await admissionsRepo.deleteCodesBefore(
        ctx.db,
        new Date(now.getTime() - CODE_DAYS * 86_400_000),
      );
      // Online forms never paid for (slice 7) go after 30 days too.
      const unpaid = await formRepo.purgeSubmissions(
        ctx.db,
        new Date(now.getTime() - CODE_DAYS * 86_400_000),
      );
      log?.info(
        { job: ERASE_JOB, erased, codes: codes.count, unpaid: unpaid.count },
        'admissions housekeeping',
      );
      return { erased, codes: codes.count, unpaid: unpaid.count };
    },
  };
}
