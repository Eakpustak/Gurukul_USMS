import {
  CORRECTION_FIELD_LABEL,
  correctionValueProblem,
  GuardianPatchSchema,
  RELATION_LABEL,
  StudentPatchSchema,
  STUDENTS_PERMISSIONS,
  type Correction,
  type CorrectionCreateSchema,
  type CorrectionDecisionSchema,
  type CorrectionListQuerySchema,
  type CorrectionStatus,
  type Relation,
} from '@usms/shared';
import { classLabel } from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import type { Prisma } from '../../../platform/db/index.js';
import { correctionsRepo, type CorrectionRow } from '../repo/corrections.repo.js';
import type { studentsService } from './students.service.js';
import { notify } from '../../core-notifications/index.js';
import { usersWithPermission } from '../../core-rbac/index.js';

type Subject = NonNullable<Awaited<ReturnType<typeof correctionsRepo.subject>>>;
type StoredChange = {
  target: 'student' | 'guardian';
  guardianId: string | null;
  field: string;
  from: string | null;
  to: string | null;
};

const P = STUDENTS_PERMISSIONS;
const label = (f: string) => CORRECTION_FIELD_LABEL[f as keyof typeof CORRECTION_FIELD_LABEL] ?? f;
const fullName = (s: { firstName: string; middleName: string | null; lastName: string | null }) =>
  [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');

/** The value as stored now, as text (dates as YYYY-MM-DD). `undefined` = guardian no longer linked. */
function currentValue(s: Subject, c: { target: string; guardianId: string | null; field: string }) {
  const read = (v: unknown) =>
    v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? null : String(v);
  if (c.target === 'student') return read((s as unknown as Record<string, unknown>)[c.field]);
  const link = s.guardians.find((g) => g.guardianId === c.guardianId);
  return link ? read((link.guardian as unknown as Record<string, unknown>)[c.field]) : undefined;
}

const bad = (detail: string) => new AppError('VALIDATION_ERROR', 400, detail);

export function correctionsService(
  ctx: PlatformContext,
  students: ReturnType<typeof studentsService>,
) {
  const changed = () => ctx.sse.broadcast('students.changed', {});
  const canReview = (who: Principal) => who.permissions.has(P.correctionReview);

  const studentName = async (studentId: string) => {
    const s = await correctionsRepo.subject(ctx.db, studentId);
    return s ? fullName(s) : 'a student';
  };

  /** Tell the requester what happened to their request (not when they did it themselves). */
  const tellRequester = async (
    r: { id: string; studentId: string; requestedBy: string | null },
    outcome: 'approved' | 'rejected' | 'withdrawn',
    actorId: string | null,
    note?: string | null,
  ) => {
    if (!r.requestedBy || r.requestedBy === actorId) return;
    await notify(ctx.db, {
      userIds: [r.requestedBy],
      type: `students.correction.${outcome}`,
      title: `Correction ${outcome}: ${await studentName(r.studentId)}`,
      body: note || null,
      link: `/students/${r.studentId}`,
      data: { correctionId: r.id, studentId: r.studentId },
      dedupeKey: `correction:${r.id}:decided`,
    });
  };

  const subjectOrFail = async (studentId: string) => {
    const s = await correctionsRepo.subject(ctx.db, studentId);
    if (!s) throw errors.notFound('Student');
    return s;
  };

  const toDto = async (rows: CorrectionRow[], who: Principal): Promise<Correction[]> => {
    const names = await correctionsRepo.userNames(ctx.db, [
      ...new Set(rows.flatMap((r) => [r.requestedBy, r.decidedBy]).filter((x): x is string => !!x)),
    ]);
    const subjects = new Map<string, Subject | null>();
    for (const id of new Set(rows.map((r) => r.studentId))) {
      subjects.set(id, await correctionsRepo.subject(ctx.db, id));
    }
    const reviewer = canReview(who);
    const seesDocs = reviewer || who.permissions.has(P.studentManage);
    return rows.map((r) => {
      const s = subjects.get(r.studentId) ?? null;
      const e = r.student.enrollments[0];
      const changes = (r.changes as StoredChange[]).map((c) => {
        const link = s?.guardians.find((g) => g.guardianId === c.guardianId);
        const current = s ? currentValue(s, c) : undefined;
        return {
          target: c.target,
          guardianId: c.guardianId,
          whose:
            c.target === 'student'
              ? 'Student'
              : link
                ? `${link.guardian.name} (${RELATION_LABEL[link.relation as Relation] ?? link.relation})`
                : 'Guardian (no longer linked)',
          field: c.field,
          label: label(c.field),
          from: c.from,
          to: c.to,
          current: current ?? null,
        };
      });
      const pending = r.status === 'pending';
      const guardianLink = s?.guardians.find((g) => g.guardianId === r.requestedByGuardianId);
      return {
        id: r.id,
        status: r.status as CorrectionStatus,
        student: {
          id: r.student.id,
          name: fullName(r.student),
          admissionNo: r.student.admissionNo,
          placement: e
            ? `${classLabel(e.section.schoolClass.name, e.section.schoolClass.stream)}-${e.section.name}`
            : null,
        },
        changes,
        reason: r.reason,
        requestedBy: r.requestedBy
          ? { id: r.requestedBy, name: names.get(r.requestedBy) ?? 'Former user' }
          : null,
        onBehalfOf: r.guardian
          ? {
              id: r.guardian.id,
              name: r.guardian.name,
              relation: guardianLink
                ? (RELATION_LABEL[guardianLink.relation as Relation] ?? guardianLink.relation)
                : 'Guardian',
            }
          : null,
        evidence:
          r.evidence && seesDocs
            ? {
                id: r.evidence.id,
                title: r.evidence.title ?? r.evidence.type.replace(/_/g, ' '),
                url: ctx.files.link(r.evidence.fileId),
              }
            : null,
        decidedBy: r.decidedBy
          ? { id: r.decidedBy, name: names.get(r.decidedBy) ?? 'Former user' }
          : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decisionNote: r.decisionNote,
        createdAt: r.createdAt.toISOString(),
        canWithdraw: pending && (r.requestedBy === who.userId || reviewer),
        canDecide: pending && reviewer,
      };
    });
  };

  const one = async (id: string, who: Principal) => {
    const r = await correctionsRepo.find(ctx.db, id);
    if (!r) throw errors.notFound('Correction request');
    return (await toDto([r], who))[0]!;
  };

  return {
    async create(
      studentId: string,
      body: z.output<typeof CorrectionCreateSchema>,
      who: Principal,
      meta: AuditRequestMeta,
    ) {
      await students.get(studentId, who); // own-class teachers: 404 outside their sections
      const s = await subjectOrFail(studentId);
      const linked = (gid: string) => s.guardians.some((g) => g.guardianId === gid);

      const seen = new Set<string>();
      const stored: StoredChange[] = [];
      for (const c of body.changes) {
        const gid = c.target === 'guardian' ? c.guardianId : null;
        if (gid && !linked(gid)) throw errors.notFound('Guardian');
        const key = `${c.target}:${gid ?? ''}:${c.field}`;
        if (seen.has(key)) throw bad(`${label(c.field)} is in the request twice.`);
        seen.add(key);
        const problem = correctionValueProblem(c);
        if (problem) throw bad(`${label(c.field)}: ${problem}`);
        // Store the value the way a direct edit would save it (e.g. mobile as 10 digits).
        const schema = c.target === 'student' ? StudentPatchSchema : GuardianPatchSchema;
        const parsed = (schema.parse({ [c.field]: c.to ?? '' }) as Record<string, unknown>)[
          c.field
        ];
        const to = parsed == null ? null : String(parsed);
        const from = currentValue(s, { target: c.target, guardianId: gid, field: c.field }) ?? null;
        if (from === to) throw bad(`${label(c.field)} is already that.`);
        stored.push({ target: c.target, guardianId: gid, field: c.field, from, to });
      }
      if (body.requestedByGuardianId && !linked(body.requestedByGuardianId)) {
        throw errors.notFound('Guardian');
      }
      if (
        body.evidenceDocumentId &&
        !s.documents.some((d) => d.id === body.evidenceDocumentId && !d.file.deletedAt)
      ) {
        throw errors.notFound('Document');
      }
      // One open request per field, so two reviewers never approve conflicting values.
      const open = await correctionsRepo.list(ctx.db, { studentId, status: 'pending' });
      for (const o of open) {
        for (const c of o.changes as StoredChange[]) {
          if (seen.has(`${c.target}:${c.guardianId ?? ''}:${c.field}`)) {
            throw errors.conflict(
              `A request to change ${label(c.field)} is already waiting for review.`,
            );
          }
        }
      }

      const row = await ctx.db.$transaction(async (tx) => {
        const r = await correctionsRepo.create(tx, {
          studentId,
          changes: stored as unknown as Prisma.InputJsonValue,
          reason: body.reason,
          requestedBy: meta.actorId,
          requestedByGuardianId: body.requestedByGuardianId,
          evidenceDocumentId: body.evidenceDocumentId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'students.correction.create',
          entity: 'student_correction',
          entityId: r.id,
          // Field names only — never the values (SECURITY.md).
          after: {
            studentId,
            fields: stored.map((c) => (c.target === 'student' ? c.field : `guardian.${c.field}`)),
            fromGuardian: Boolean(body.requestedByGuardianId),
            evidence: Boolean(body.evidenceDocumentId),
          },
        });
        // Everyone who can review corrections, except the person asking. Field names only.
        const reviewers = (await usersWithPermission(tx, P.correctionReview)).filter(
          (id) => id !== meta.actorId,
        );
        await notify(tx, {
          userIds: reviewers,
          type: 'students.correction.requested',
          title: `Correction requested: ${fullName(s)}`,
          body: `${who.name} asked to change ${stored.map((c) => label(c.field).toLowerCase()).join(', ')}.`,
          link: '/students/corrections',
          data: { correctionId: r.id, studentId },
          dedupeKey: `correction:${r.id}:requested`,
        });
        return r;
      });
      changed();
      return (await toDto([row], who))[0]!;
    },

    async list(q: z.output<typeof CorrectionListQuerySchema>, who: Principal) {
      const mine: Prisma.StudentCorrectionWhereInput = canReview(who)
        ? {}
        : { requestedBy: who.userId };
      const where: Prisma.StudentCorrectionWhereInput = {
        ...mine,
        ...(q.studentId ? { studentId: q.studentId } : {}),
        ...(q.status !== 'all' ? { status: q.status } : {}),
      };
      const [rows, pendingCount] = await Promise.all([
        correctionsRepo.list(ctx.db, where),
        correctionsRepo.count(ctx.db, { ...mine, status: 'pending' }),
      ]);
      return { data: await toDto(rows, who), pendingCount };
    },

    /** A student's requests (any requester), for whoever can see the student. */
    async forStudent(studentId: string, who: Principal) {
      await students.get(studentId, who);
      const rows = await correctionsRepo.list(ctx.db, { studentId });
      return {
        data: await toDto(rows, who),
        pendingCount: rows.filter((r) => r.status === 'pending').length,
      };
    },

    async decide(
      id: string,
      body: z.output<typeof CorrectionDecisionSchema>,
      who: Principal,
      meta: AuditRequestMeta,
    ) {
      const r = await correctionsRepo.find(ctx.db, id);
      if (!r) throw errors.notFound('Correction request');
      if (r.status !== 'pending') throw errors.conflict(`This request was already ${r.status}.`);
      const changes = r.changes as StoredChange[];

      if (body.decision === 'reject') {
        const ok = await correctionsRepo.decide(ctx.db, id, {
          status: 'rejected',
          decidedBy: meta.actorId,
          decisionNote: body.note,
        });
        if (!ok) throw errors.conflict('Someone else decided this request just now.');
        await ctx.audit.record(ctx.db, meta, {
          action: 'students.correction.reject',
          entity: 'student_correction',
          entityId: id,
          after: { studentId: r.studentId, fields: changes.map((c) => c.field) },
        });
        await tellRequester(r, 'rejected', meta.actorId, body.note);
        changed();
        return one(id, who);
      }

      // Approve: the record must still look the way it did when the request was made.
      const s = await subjectOrFail(r.studentId);
      for (const c of changes) {
        const now = currentValue(s, c);
        if (now === undefined) {
          throw errors.conflict(
            'That guardian is no longer linked to the student. Reject this request.',
          );
        }
        if (now !== c.from) {
          throw errors.conflict(
            `${label(c.field)} was changed after this request was made. Reject it, and raise a new one if it's still needed.`,
          );
        }
      }
      const ok = await correctionsRepo.decide(ctx.db, id, {
        status: 'approved',
        decidedBy: meta.actorId,
        decisionNote: body.note || null,
      });
      if (!ok) throw errors.conflict('Someone else decided this request just now.');
      try {
        // Same path, rules and audit as a direct edit.
        const studentPatch = Object.fromEntries(
          changes.filter((c) => c.target === 'student').map((c) => [c.field, c.to ?? '']),
        );
        if (Object.keys(studentPatch).length) {
          await students.update(r.studentId, StudentPatchSchema.parse(studentPatch), meta);
        }
        const byGuardian = new Map<string, Record<string, string>>();
        for (const c of changes.filter((x) => x.target === 'guardian')) {
          byGuardian.set(c.guardianId!, {
            ...byGuardian.get(c.guardianId!),
            [c.field]: c.to ?? '',
          });
        }
        for (const [gid, patch] of byGuardian) {
          await students.updateGuardian(r.studentId, gid, GuardianPatchSchema.parse(patch), meta);
        }
      } catch (e) {
        await correctionsRepo.reopen(ctx.db, id);
        throw e;
      }
      await ctx.audit.record(ctx.db, meta, {
        action: 'students.correction.approve',
        entity: 'student_correction',
        entityId: id,
        after: { studentId: r.studentId, fields: changes.map((c) => c.field) },
      });
      await tellRequester(r, 'approved', meta.actorId, body.note);
      changed();
      return one(id, who);
    },

    async withdraw(id: string, who: Principal, meta: AuditRequestMeta) {
      const r = await correctionsRepo.find(ctx.db, id);
      if (!r) throw errors.notFound('Correction request');
      if (r.requestedBy !== who.userId && !canReview(who))
        throw errors.forbidden(P.correctionReview);
      if (r.status !== 'pending') throw errors.conflict(`This request was already ${r.status}.`);
      const ok = await correctionsRepo.decide(ctx.db, id, {
        status: 'withdrawn',
        decidedBy: meta.actorId,
        decisionNote: null,
      });
      if (!ok) throw errors.conflict('Someone else decided this request just now.');
      await ctx.audit.record(ctx.db, meta, {
        action: 'students.correction.withdraw',
        entity: 'student_correction',
        entityId: id,
        after: { studentId: r.studentId },
      });
      await tellRequester(r, 'withdrawn', meta.actorId);
      changed();
      return one(id, who);
    },
  };
}
