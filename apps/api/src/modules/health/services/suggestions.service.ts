import {
  HEALTH_FLAGS,
  HEALTH_PARENT_FIELDS,
  HEALTH_PERMISSIONS as P,
  type HealthChild,
  type HealthDeclineSchema,
  type HealthParentField,
  type HealthSuggestionCreateSchema,
  type HealthSuggestionDetail,
  type HealthSuggestionList,
  type HealthSuggestionRow,
  type HealthSuggestionStatus,
  familyLink,
} from '@usms/shared';
import type { z } from 'zod';
import type {
  AuditRequestMeta,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { markReadByKey, notify, words } from '../../core-notifications/index.js';
import { usersWithPermission } from '../../core-rbac/index.js';
import { isGuardianOf, parentLogins, placements } from '../../students/index.js';
import { healthRepo } from '../repo/health.repo.js';
import { recordsService } from './records.service.js';
import { sealer } from './sealed.js';

type Row = NonNullable<Awaited<ReturnType<typeof healthRepo.suggestion>>>;
const DECIDED_DAYS = 30;
const reviewKey = (id: string) => `health.suggestion.asked:${id}`;
const decided = () =>
  new AppError('CONFLICT', 409, 'This suggestion was already decided.', { reason: 'decided' });

/**
 * Parents' suggested changes to a child's health record (health.md slice 2, §13 (2), (5)–(8)).
 * Only the changed fields are kept (sealed); the nurse accepts or declines each one.
 */
export function suggestionsService(ctx: PlatformContext) {
  const sealed = sealer(ctx);
  const records = recordsService(ctx);
  const fieldsOf = (r: Row) =>
    r.fields.filter((f): f is HealthParentField =>
      (HEALTH_PARENT_FIELDS as readonly string[]).includes(f),
    );

  /** The parent's own child, with parents' view switched on. */
  async function ownChild(who: Principal, studentId: string) {
    if (!ctx.registry.flag(HEALTH_FLAGS.parentView))
      throw new AppError(
        'FORBIDDEN',
        403,
        "The school hasn't shared health records in the app yet.",
      );
    if (!(await isGuardianOf(ctx.db, who.userId, studentId))) throw errors.notFound('Student');
  }

  /** Tells the child's parents (with the app) how the nurse decided. */
  async function tellParents(tx: Tx, r: Row, status: 'accepted' | 'declined', reason?: string) {
    const [child] = await parentLogins(ctx.db, [r.studentId]);
    if (!child?.userIds.length) return 0;
    return notify(tx, {
      userIds: child.userIds,
      type: `health.suggestion.${status}`,
      title:
        status === 'accepted'
          ? words("The school nurse updated {name}'s health record", { name: child.firstName })
          : words("The school nurse didn't change {name}'s health record", {
              name: child.firstName,
            }),
      body:
        status === 'accepted' ? words('Your suggested changes are now on the record.') : reason!,
      link: familyLink('health.child', r.studentId),
      data: { studentId: r.studentId },
      dedupeKey: `health.suggestion.${status}:${r.id}`,
    });
  }

  async function rows(list: Row[]): Promise<HealthSuggestionRow[]> {
    const [places, names] = await Promise.all([
      placements(
        ctx.db,
        list.map((r) => r.studentId),
      ),
      healthRepo.names(
        ctx.db,
        list.flatMap((r) => [r.askedBy, r.decidedBy]),
      ),
    ]);
    return list.map((r) => {
      const p = places.get(r.studentId);
      return {
        id: r.id,
        student: {
          id: r.studentId,
          name: p?.name ?? 'Student',
          classLabel: p?.classLabel ? `${p.classLabel} ${p.sectionName ?? ''}`.trim() : null,
        },
        fields: fieldsOf(r),
        status: r.status as HealthSuggestionStatus,
        askedBy: r.askedBy ? (names.get(r.askedBy) ?? null) : null,
        askedAt: r.createdAt.toISOString(),
        decidedBy: r.decidedBy ? (names.get(r.decidedBy) ?? null) : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        declineReason: r.declineReason,
      };
    });
  }

  return {
    /** A parent's view: the profile without the nurse's notes, and their latest suggestion. */
    async child(who: Principal, studentId: string): Promise<HealthChild> {
      await ownChild(who, studentId);
      const [place, row, latest] = await Promise.all([
        placements(ctx.db, [studentId]).then((m) => m.get(studentId)),
        healthRepo.find(ctx.db, studentId),
        healthRepo.latestOf(ctx.db, studentId),
      ]);
      if (!place) throw errors.notFound('Student');
      const p = sealed.profile(row?.sealed ?? null);
      const rec = await records.of(studentId);
      const strip = <T extends { note: unknown; recordedBy: unknown }>({
        note: _n,
        recordedBy: _r,
        ...rest
      }: T) => rest;
      return {
        vaccinations: rec.vaccinations.map(strip),
        checkup: rec.checkups[0] ? strip(rec.checkups[0]) : null,
        student: { id: studentId, firstName: place.firstName },
        profile: row?.sealed
          ? Object.fromEntries(HEALTH_PARENT_FIELDS.map((k) => [k, p[k]]))
          : null,
        suggestion: latest
          ? {
              id: latest.id,
              status: latest.status as HealthSuggestionStatus,
              fields: fieldsOf(latest),
              askedAt: latest.createdAt.toISOString(),
              decidedAt: latest.decidedAt?.toISOString() ?? null,
              declineReason: latest.declineReason,
              mine: latest.askedBy === who.userId,
            }
          : null,
      } as HealthChild;
    },

    /** The parent sends their version; only the fields that differ are kept. */
    async create(
      who: Principal,
      studentId: string,
      body: z.output<typeof HealthSuggestionCreateSchema>,
      meta: AuditRequestMeta,
    ): Promise<HealthChild> {
      await ownChild(who, studentId);
      sealed.needKey();
      if (await healthRepo.pendingOf(ctx.db, studentId))
        throw new AppError(
          'CONFLICT',
          409,
          'A suggestion for this child is already waiting for the school nurse.',
          { reason: 'pending' },
        );
      const now = sealed.profile((await healthRepo.find(ctx.db, studentId))?.sealed ?? null);
      const changes: Partial<Record<HealthParentField, string | null>> = {};
      for (const k of HEALTH_PARENT_FIELDS) {
        const v = body[k] ?? null;
        if (v !== now[k]) changes[k] = v;
      }
      const fields = Object.keys(changes) as HealthParentField[];
      if (!fields.length)
        throw new AppError('CONFLICT', 409, 'Nothing was changed.', { reason: 'unchanged' });

      await ctx.db.$transaction(async (tx) => {
        let r: Row;
        try {
          r = await healthRepo.createSuggestion(tx, {
            studentId,
            sealed: sealed.seal({ changes, note: body.note ?? null }),
            fields,
            askedBy: meta.actorId,
          });
        } catch (e) {
          if ((e as { code?: string }).code === 'P2002')
            throw new AppError('CONFLICT', 409, 'A suggestion for this child is already waiting.', {
              reason: 'pending',
            });
          throw e;
        }
        const place = (await placements(ctx.db, [studentId])).get(studentId);
        const reviewers = (await usersWithPermission(tx, P.suggestionReview)).filter(
          (u) => u !== who.userId,
        );
        if (reviewers.length)
          await notify(tx, {
            userIds: reviewers,
            type: 'health.suggestion.asked',
            title: `A parent suggested changes to ${place?.name ?? 'a child'}'s health record`,
            body: 'Review them in Health → Parent suggestions.',
            link: `/student-health/suggestions?open=${r.id}`,
            data: { studentId, suggestionId: r.id },
            dedupeKey: reviewKey(r.id),
          });
        await ctx.audit.record(tx, meta, {
          action: 'health.suggestion.create',
          entity: 'health_suggestion',
          entityId: r.id,
          after: { studentId, fields, notified: reviewers.length },
        });
      });
      return this.child(who, studentId);
    },

    /** The parent who sent it takes it back while it waits. */
    async withdraw(who: Principal, studentId: string, id: string, meta: AuditRequestMeta) {
      await ownChild(who, studentId);
      const r = await healthRepo.suggestion(ctx.db, id);
      if (!r || r.studentId !== studentId || r.askedBy !== who.userId)
        throw errors.notFound('Suggestion');
      await ctx.db.$transaction(async (tx) => {
        if (!(await healthRepo.decide(tx, id, { status: 'withdrawn', decidedBy: who.userId })))
          throw decided();
        for (const u of await usersWithPermission(tx, P.suggestionReview))
          await markReadByKey(tx, u, reviewKey(id));
        await ctx.audit.record(tx, meta, {
          action: 'health.suggestion.withdraw',
          entity: 'health_suggestion',
          entityId: id,
          after: { studentId },
        });
      });
      return this.child(who, studentId);
    },

    async list(): Promise<HealthSuggestionList> {
      const since = new Date(Date.now() - DECIDED_DAYS * 86_400_000);
      const { pending, decided: done } = await healthRepo.suggestions(ctx.db, since);
      return { pending: await rows(pending), decided: await rows(done) };
    },

    /** Now / suggested per changed field. Shows the record, so it is logged as a view. */
    async detail(
      who: Principal,
      id: string,
      meta: AuditRequestMeta,
    ): Promise<HealthSuggestionDetail> {
      const r = await healthRepo.suggestion(ctx.db, id);
      if (!r) throw errors.notFound('Suggestion');
      const [row] = await rows([r]);
      if (!r.sealed)
        throw new AppError('CONFLICT', 409, 'This suggestion was erased.', { reason: 'erased' });
      const s = sealed.raw(r.sealed) as { changes?: Record<string, unknown>; note?: unknown };
      const now = sealed.profile((await healthRepo.find(ctx.db, r.studentId))?.sealed ?? null);
      await ctx.db.$transaction((tx) =>
        ctx.audit.record(tx, meta, {
          action: 'health.profile.view',
          entity: 'health_profile',
          entityId: r.studentId,
          after: { studentId: r.studentId, suggestionId: id },
        }),
      );
      return {
        ...row!,
        note: sealed.str(s.note),
        changes: fieldsOf(r).map((field) => ({
          field,
          now: now[field],
          suggested: sealed.str(s.changes?.[field]),
        })),
        canAccept: r.status === 'pending' && who.permissions.has(P.profileManage),
      };
    },

    /** Writes only the changed fields into the profile; parents told. */
    async accept(who: Principal, id: string, meta: AuditRequestMeta) {
      if (!who.permissions.has(P.profileManage)) throw errors.forbidden(P.profileManage);
      const r = await healthRepo.suggestion(ctx.db, id);
      if (!r) throw errors.notFound('Suggestion');
      if (r.status !== 'pending' || !r.sealed) throw decided();
      const s = sealed.raw(r.sealed) as { changes?: Record<string, unknown> };
      const patch = Object.fromEntries(fieldsOf(r).map((k) => [k, sealed.str(s.changes?.[k])]));
      await ctx.db.$transaction(async (tx) => {
        if (!(await healthRepo.decide(tx, id, { status: 'accepted', decidedBy: meta.actorId })))
          throw decided();
        const changed = await sealed.write(tx, r.studentId, patch, meta, { suggestionId: id });
        for (const u of await usersWithPermission(tx, P.suggestionReview))
          await markReadByKey(tx, u, reviewKey(id));
        const told = await tellParents(tx, r, 'accepted');
        await ctx.audit.record(tx, meta, {
          action: 'health.suggestion.accept',
          entity: 'health_suggestion',
          entityId: id,
          after: { studentId: r.studentId, changed, notified: told },
        });
      });
      return this.list();
    },

    async decline(id: string, body: z.output<typeof HealthDeclineSchema>, meta: AuditRequestMeta) {
      const r = await healthRepo.suggestion(ctx.db, id);
      if (!r) throw errors.notFound('Suggestion');
      if (r.status !== 'pending') throw decided();
      await ctx.db.$transaction(async (tx) => {
        const ok = await healthRepo.decide(tx, id, {
          status: 'declined',
          decidedBy: meta.actorId,
          declineReason: body.reason,
        });
        if (!ok) throw decided();
        for (const u of await usersWithPermission(tx, P.suggestionReview))
          await markReadByKey(tx, u, reviewKey(id));
        const told = await tellParents(tx, r, 'declined', body.reason);
        await ctx.audit.record(tx, meta, {
          action: 'health.suggestion.decline',
          entity: 'health_suggestion',
          entityId: id,
          after: { studentId: r.studentId, notified: told },
        });
      });
      return this.list();
    },
  };
}
