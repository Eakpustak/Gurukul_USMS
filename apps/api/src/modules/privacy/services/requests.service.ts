import {
  PRIVACY_PERMISSIONS as P,
  PRIVACY_REQUEST_KIND_LABEL,
  formatPaise,
  type PersonalDataCopy,
  type PrivacyRequest,
  type PrivacyRequestCreate,
  type PrivacyRequestKind,
  type PrivacyRequestStatus,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { notify } from '../../core-notifications/index.js';
import { usersWithPermission } from '../../core-rbac/index.js';
import { transferDues } from '../../fees/index.js';
import { studentsForPrivacy, type PrivacyStudent } from '../../students/index.js';
import { privacyRepo as repo } from '../repo/privacy.repo.js';

type Row = NonNullable<Awaited<ReturnType<typeof repo.request>>>;

/**
 * Requests for a copy of a child's data, or to erase it (privacy.md §13). The office writes the
 * request down; the principal decides. Erasing happens at approval and can't be undone.
 */
export function requestsService(ctx: PlatformContext) {
  const db = ctx.db;

  const view = async (rows: Row[]): Promise<PrivacyRequest[]> => {
    const [students, names] = await Promise.all([
      studentsForPrivacy(db, [...new Set(rows.map((r) => r.studentId))]),
      repo.names(
        db,
        rows.flatMap((r) => [r.createdBy, r.decidedBy]),
      ),
    ]);
    return rows.map((r) => {
      const s = students.get(r.studentId)!;
      return {
        id: r.id,
        number: r.number,
        studentId: r.studentId,
        studentName: s.name,
        admissionNo: s.admissionNo,
        studentStatus: s.status,
        kind: r.kind as PrivacyRequestKind,
        status: r.status as PrivacyRequestStatus,
        askedBy: r.askedBy,
        identityCheck: r.identityCheck,
        note: r.note,
        createdAt: r.createdAt.toISOString(),
        createdByName: r.createdBy ? (names.get(r.createdBy) ?? null) : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decidedByName: r.decidedBy ? (names.get(r.decidedBy) ?? null) : null,
        decisionNote: r.decisionNote,
        doneAt: r.doneAt?.toISOString() ?? null,
      };
    });
  };
  const one = async (id: string) => (await view([(await repo.request(db, id))!]))[0]!;
  const find = async (id: string) => {
    const r = await repo.request(db, id);
    if (!r) throw errors.notFound('Request');
    return r;
  };
  const studentOf = async (id: string): Promise<PrivacyStudent> => {
    const s = (await studentsForPrivacy(db, [id])).get(id);
    if (!s) throw errors.notFound('Student');
    return s;
  };

  /** Only after leaving, only with nothing owed, only once (§13). */
  async function assertErasable(s: PrivacyStudent) {
    if (s.status === 'active')
      throw errors.conflict(
        `${s.name} is still at the school. Their data can be erased only after they leave.`,
      );
    if (s.erasedAt) throw errors.conflict(`${s.name}’s data has already been erased.`);
    if (ctx.registry.isEnabled('fees') && s.lastYearId && s.leftOn) {
      const dues = await transferDues(ctx, db, s.id, s.lastYearId, s.leftOn);
      if (dues.owedPaise > 0)
        throw errors.conflict(
          `${s.name} still owes ${formatPaise(dues.owedPaise)}. Settle the dues first.`,
        );
    }
  }

  const decided = () => errors.conflict('This request has already been decided.');
  const changed = () => ctx.sse.broadcast('privacy.changed', {});
  const tell = (
    tx: Parameters<typeof notify>[0],
    r: Row,
    who: Principal,
    title: string,
    body?: string,
  ) =>
    r.createdBy && r.createdBy !== who.userId
      ? notify(tx, {
          userIds: [r.createdBy],
          type: 'privacy.request.decided',
          title,
          body: body ?? '',
          link: '/privacy/requests',
          data: { requestId: r.id },
          dedupeKey: `privacy.decided:${r.id}`,
        })
      : undefined;

  return {
    async list(canDecide: boolean) {
      return { data: await view(await repo.requests(db)), canDecide };
    },

    async create(who: Principal, body: PrivacyRequestCreate, meta: AuditRequestMeta) {
      const s = await studentOf(body.studentId);
      if (body.kind === 'erasure') await assertErasable(s);
      const row = await db.$transaction(async (tx) => {
        await repo.lock(tx);
        if (await repo.openRequest(tx, s.id, body.kind))
          throw errors.conflict('There is already an open request like this for the child.');
        const r = await repo.createRequest(tx, {
          number: await repo.nextNumber(tx),
          studentId: s.id,
          kind: body.kind,
          askedBy: body.askedBy,
          identityCheck: body.identityCheck,
          note: body.note || null,
          createdBy: meta.actorId,
        });
        const deciders = (await usersWithPermission(tx, P.decide)).filter((u) => u !== who.userId);
        if (deciders.length)
          await notify(tx, {
            userIds: deciders,
            type: 'privacy.request.pending',
            title: `Privacy request to decide: ${PRIVACY_REQUEST_KIND_LABEL[body.kind]}`,
            body: s.name,
            link: '/privacy/requests',
            data: { requestId: r.id },
            dedupeKey: `privacy.pending:${r.id}`,
          });
        await ctx.audit.record(tx, meta, {
          action: 'privacy.request.create',
          entity: 'prv_request',
          entityId: r.id,
          after: { number: r.number, kind: r.kind, studentId: s.id },
        });
        return r;
      });
      changed();
      return one(row.id);
    },

    async decline(who: Principal, id: string, reason: string, meta: AuditRequestMeta) {
      const r = await find(id);
      await db.$transaction(async (tx) => {
        const moved = await repo.move(tx, id, 'pending', {
          status: 'declined',
          decidedBy: meta.actorId,
          decidedAt: new Date(),
          decisionNote: reason,
        });
        if (!moved) throw decided();
        await tell(tx, r, who, `Privacy request ${r.number} declined`, reason);
        await ctx.audit.record(tx, meta, {
          action: 'privacy.request.decline',
          entity: 'prv_request',
          entityId: id,
          after: { number: r.number, reason },
        });
      });
      changed();
      return one(id);
    },

    /** A copy: opens it for the principal to print. Erasure: erases now. */
    async approve(who: Principal, id: string, confirm: string | undefined, meta: AuditRequestMeta) {
      const r = await find(id);
      if (r.status !== 'pending') throw decided();
      const s = await studentOf(r.studentId);
      const at = new Date();
      const by = { decidedBy: meta.actorId, decidedAt: at };
      if (r.kind === 'access') {
        await db.$transaction(async (tx) => {
          if (!(await repo.move(tx, id, 'pending', { status: 'approved', ...by }))) throw decided();
          await tell(tx, r, who, `Privacy request ${r.number} approved`);
          await ctx.audit.record(tx, meta, {
            action: 'privacy.request.approve',
            entity: 'prv_request',
            entityId: id,
            after: { number: r.number, kind: r.kind },
          });
        });
        changed();
        return one(id);
      }

      if (confirm !== s.admissionNo)
        throw new AppError('VALIDATION_ERROR', 400, 'Type the admission number to confirm.', {
          errors: [{ path: 'confirm', message: 'Not this child’s admission number' }],
        });
      await assertErasable(s);
      const fileIds = await db.$transaction(
        async (tx) => {
          if (!(await repo.move(tx, id, 'pending', { status: 'approved', ...by }))) throw decided();
          const counts: Record<string, number> = {};
          const files: string[] = [];
          for (const source of ctx.personalData.all()) {
            const done = await source.erase?.(tx, s.id, at);
            if (!done) continue;
            Object.assign(counts, done.counts);
            files.push(...(done.fileIds ?? []));
          }
          await repo.move(tx, id, 'approved', { status: 'done', doneAt: at, result: counts });
          await tell(tx, r, who, `Privacy request ${r.number}: the data was erased`);
          await ctx.audit.record(tx, meta, {
            action: 'privacy.request.erase',
            entity: 'prv_request',
            entityId: id,
            after: { number: r.number, studentId: s.id, counts },
          });
          return files;
        },
        { timeout: 30_000 },
      );
      // After the commit nothing points at the files any more, so remove them for good.
      await ctx.files.erase(db, fileIds);
      ctx.sse.broadcast('students.changed', {});
      changed();
      return one(id);
    },

    /** The child's data in plain tables, while an approved request is open. Each view is logged. */
    async copy(id: string, meta: AuditRequestMeta): Promise<PersonalDataCopy> {
      const r = await find(id);
      if (r.kind !== 'access' || r.status !== 'approved')
        throw errors.conflict('The copy can be opened only while its approved request is open.');
      const s = await studentOf(r.studentId);
      const sections = [];
      for (const source of ctx.personalData.all())
        sections.push(...(await source.copy(db, s.id)).filter((x) => x.rows.length));
      await db.$transaction((tx) =>
        ctx.audit.record(tx, meta, {
          action: 'privacy.copy.view',
          entity: 'prv_request',
          entityId: id,
          after: { number: r.number, studentId: s.id },
        }),
      );
      return {
        studentName: s.name,
        admissionNo: s.admissionNo,
        madeAt: new Date().toISOString(),
        sections,
      };
    },

    /** The copy was handed over: it can't be opened again without a new request. */
    async finish(id: string, meta: AuditRequestMeta) {
      const r = await find(id);
      await db.$transaction(async (tx) => {
        if (
          r.kind !== 'access' ||
          !(await repo.move(tx, id, 'approved', { status: 'done', doneAt: new Date() }))
        )
          throw errors.conflict('This request isn’t waiting to be handed over.');
        await ctx.audit.record(tx, meta, {
          action: 'privacy.request.done',
          entity: 'prv_request',
          entityId: id,
          after: { number: r.number },
        });
      });
      changed();
      return one(id);
    },
  };
}
