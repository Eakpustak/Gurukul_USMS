import type { FastifyBaseLogger } from 'fastify';
import { todayIst } from '@usms/shared';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { visitorsRepo } from '../repo/visitors.repo.js';

export const ERASE_JOB = 'visitors.erase';
const SYSTEM: AuditRequestMeta = {
  actorId: null,
  actorRole: 'system',
  ip: null,
  ua: null,
  requestId: null,
};

/** The same day a year earlier (29 Feb → 28 Feb). */
export const yearBefore = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const day = m === 2 && d === 29 ? 28 : d;
  return new Date(Date.UTC(y - 1, m - 1, day));
};

/**
 * Once a day per school (platform scheduler, visitors.md §10): erases visitors' name, mobile,
 * whom they met, note, ID digits and photo once a year has passed since the visit
 * (§13 (4)). Date, number, purpose, people and times stay for counts. Gate passes and pickup
 * lists are the student's record and are not touched.
 */
export function erasureService(ctx: PlatformContext) {
  return {
    async daily(log?: FastifyBaseLogger, today = todayIst()) {
      const upTo = yearBefore(today);
      const { count, photoIds } = await ctx.db.$transaction(async (tx) => {
        const r = await visitorsRepo.eraseUpTo(tx, upTo, new Date());
        if (r.count)
          await ctx.audit.record(tx, SYSTEM, {
            action: 'visitors.visit.erase',
            entity: 'visitor_visit',
            entityId: null,
            after: {
              count: r.count,
              upTo: upTo.toISOString().slice(0, 10),
              photos: r.photoIds.length,
            },
          });
        return r;
      });
      // After the commit: the rows no longer point at the photos, so remove them for good.
      const photos = await ctx.files.erase(ctx.db, photoIds);
      log?.info({ job: ERASE_JOB, erased: count, photos }, 'visitors erasure');
      return { erased: count, photos };
    },
  };
}
