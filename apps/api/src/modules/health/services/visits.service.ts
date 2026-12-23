import {
  HEALTH_VISIT_ALWAYS_TELL,
  todayIst,
  type HealthVisit,
  type HealthVisitCreateSchema,
  type HealthVisitOutcome,
  type HealthVisitsList,
  familyLink,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { notify, words } from '../../core-notifications/index.js';
import { parentLogins, placements, studentWithGuardians } from '../../students/index.js';
import { healthRepo } from '../repo/health.repo.js';
import { sealer } from './sealed.js';

type Row = Awaited<ReturnType<typeof healthRepo.visitsOf>>[number];
const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** HH:MM today in IST as an instant. */
const istToday = (time: string, day = todayIst()) => new Date(`${day}T${time}:00+05:30`);

const OUTCOME_TEXT: Record<HealthVisitOutcome, string> = {
  class: 'went back to class',
  rested: 'rested in the sick room, then went back to class',
  home: 'is being sent home. Please collect them or tell the office who will',
  hospital: 'has been taken to hospital. The school will call you',
};

/** The sick-room register (health.md slice 3, §13 (3)). Complaint and treatment are sealed. */
export function visitsService(ctx: PlatformContext) {
  const sealed = sealer(ctx);

  async function views(rows: Row[]): Promise<HealthVisit[]> {
    const [places, names] = await Promise.all([
      placements(
        ctx.db,
        rows.map((r) => r.studentId),
      ),
      healthRepo.names(
        ctx.db,
        rows.map((r) => r.recordedBy),
      ),
    ]);
    return rows.map((r) => {
      const p = places.get(r.studentId);
      const x = r.sealed ? sealed.raw(r.sealed) : {};
      return {
        id: r.id,
        student: {
          id: r.studentId,
          name: p?.name ?? 'Student',
          classLabel: p?.classLabel ? `${p.classLabel} ${p.sectionName ?? ''}`.trim() : null,
        },
        date: ymd(r.visitDate),
        seenAt: r.seenAt.toISOString(),
        complaint: sealed.str(x.complaint),
        treatment: sealed.str(x.treatment),
        outcome: r.outcome as HealthVisitOutcome,
        parentsTold: r.parentsTold,
        recordedBy: r.recordedBy ? (names.get(r.recordedBy) ?? null) : null,
        erased: r.erasedAt !== null,
      };
    });
  }

  return {
    /** A child's latest visits (for the Health panel). */
    async of(studentId: string, take = 10) {
      return views(await healthRepo.visitsOf(ctx.db, studentId, take));
    },

    /** A day's register, newest first. It shows health details, so each view is logged. */
    async day(date: string | undefined, meta: AuditRequestMeta): Promise<HealthVisitsList> {
      const day = date ?? todayIst();
      const visits = await views(await healthRepo.visitsOn(ctx.db, new Date(`${day}T00:00:00Z`)));
      await ctx.db.$transaction((tx) =>
        ctx.audit.record(tx, meta, {
          action: 'health.visits.view',
          entity: 'health_visit',
          entityId: null,
          after: { date: day, count: visits.length },
        }),
      );
      return { date: day, visits };
    },

    /** Records a visit (today); tells parents when ticked, and always for sent home / hospital. */
    async record(body: z.output<typeof HealthVisitCreateSchema>, meta: AuditRequestMeta) {
      sealed.needKey();
      const child = await studentWithGuardians(ctx.db, body.studentId);
      if (!child || child.status !== 'active') throw errors.notFound('Student');
      const day = todayIst();
      const now = new Date();
      const seenAt = body.time ? istToday(body.time, day) : now;
      if (seenAt.getTime() > now.getTime() + 60_000)
        throw new AppError('VALIDATION_ERROR', 400, 'The time can’t be later than now.', {
          errors: [{ path: 'time', message: 'Can’t be later than now' }],
        });
      const tell = body.tellParents || HEALTH_VISIT_ALWAYS_TELL.includes(body.outcome);

      const id = await ctx.db.$transaction(async (tx) => {
        const r = await healthRepo.createVisit(tx, {
          studentId: child.studentId,
          visitDate: new Date(`${day}T00:00:00Z`),
          seenAt,
          sealed: sealed.seal({ complaint: body.complaint, treatment: body.treatment ?? null }),
          outcome: body.outcome,
          recordedBy: meta.actorId,
        });
        let told = 0;
        if (tell) {
          const [p] = await parentLogins(ctx.db, [child.studentId]);
          if (p?.userIds.length) {
            // The notice carries the complaint and what was done (health.md §13 (3)).
            told = await notify(tx, {
              userIds: p.userIds,
              type: 'health.visit',
              title: words('{name} came to the sick room', { name: p.firstName }),
              body: [
                `Complaint: ${body.complaint}.`,
                body.treatment ? `What was done: ${body.treatment}` : null,
                `${p.firstName} ${OUTCOME_TEXT[body.outcome]}.`,
              ]
                .filter(Boolean)
                .join(' '),
              link: familyLink('health.child', child.studentId),
              data: { studentId: child.studentId, visitId: r.id },
              dedupeKey: `health.visit:${r.id}`,
            });
            if (told) await healthRepo.setVisitTold(tx, r.id, told);
          }
        }
        await ctx.audit.record(tx, meta, {
          action: 'health.visit.record',
          entity: 'health_visit',
          entityId: r.id,
          // Never the complaint or treatment.
          after: { studentId: child.studentId, outcome: body.outcome, notified: told },
        });
        return r.id;
      });
      const [visit] = await views(
        (await healthRepo.visitsOf(ctx.db, child.studentId, 5)).filter((v) => v.id === id),
      );
      return visit!;
    },
  };
}
