import {
  VISITORS_PERMISSIONS as P,
  todayIst,
  type CollectorKind,
  type GatePass,
  type GatePassCancelSchema,
  type GatePassCreateSchema,
  type GatePassApproveSchema,
  type GatePassNoteSchema,
  type GatePassStatus,
  type GatePassesList,
  type VisitorIdType,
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
import { parentLogins, placements, studentWithGuardians } from '../../students/index.js';
import { passesRepo } from '../repo/passes.repo.js';
import { pickupRepo } from '../repo/pickup.repo.js';
import { visitorsRepo } from '../repo/visitors.repo.js';

type Row = NonNullable<Awaited<ReturnType<typeof passesRepo.find>>>;

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
const time = (d: Date) =>
  d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });
const RELATION: Record<string, string> = {
  father: 'Father',
  mother: 'Mother',
  guardian: 'Guardian',
  grandparent: 'Grandparent',
  other: 'Family',
};
const ORDER: Record<GatePassStatus, number> = {
  requested: 0,
  approved: 1,
  left: 2,
  refused: 3,
  cancelled: 4,
};
const conflict = (message: string, reason: string) =>
  new AppError('CONFLICT', 409, message, { reason });
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

/** Gate passes for children leaving early (visitors.md slice 3, §13 (6)–(8)). */
export function passesService(ctx: PlatformContext) {
  const can = (who: Principal, perm: string) => who.permissions.has(perm);
  const reviewKey = (id: string) => `visitors.pass.review:${id}`;
  const approvers = (tx: Tx) => usersWithPermission(tx, P.passApprove);

  async function views(rows: Row[]): Promise<GatePass[]> {
    const ids = [...new Set(rows.map((r) => r.studentId))];
    const [names, placed, kids] = await Promise.all([
      visitorsRepo.names(
        ctx.db,
        rows.flatMap((r) => [r.requestedBy, r.decidedBy]),
      ),
      placements(ctx.db, ids),
      Promise.all(ids.map((id) => studentWithGuardians(ctx.db, id))),
    ]);
    const photo = new Map(kids.flatMap((k) => (k ? [[k.studentId, k.photoFileId] as const] : [])));
    return rows.map((r) => {
      const p = placed.get(r.studentId);
      const kidPhoto = photo.get(r.studentId);
      return {
        id: r.id,
        date: ymd(r.passDate),
        number: r.number,
        student: {
          id: r.studentId,
          name: p?.name ?? 'Student',
          classLabel: p?.classLabel ? `${p.classLabel} ${p.sectionName ?? ''}`.trim() : null,
          photoUrl: kidPhoto ? ctx.files.link(kidPhoto) : null,
        },
        collector: {
          kind: r.collectorKind as CollectorKind,
          name: r.collectorName,
          relation: r.collectorRelation,
          phone: r.collectorPhone,
          idType: r.idType as VisitorIdType | null,
          idLast4: r.idLast4,
          photoUrl: r.pickupPerson?.photoFileId ? ctx.files.link(r.pickupPerson.photoFileId) : null,
        },
        reason: r.reason,
        status: r.status as GatePassStatus,
        requestedAt: r.createdAt.toISOString(),
        requestedBy: r.requestedBy ? (names.get(r.requestedBy) ?? null) : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decidedBy: r.decidedBy ? (names.get(r.decidedBy) ?? null) : null,
        decisionNote: r.decisionNote,
        leftAt: r.leftAt?.toISOString() ?? null,
        cancelReason: r.cancelReason,
      };
    });
  }
  const one = async (id: string) => (await views([(await passesRepo.find(ctx.db, id))!]))[0]!;
  const audited = (r: { studentId: string; number: number; collectorKind: string }) => ({
    studentId: r.studentId,
    number: r.number,
    collector: r.collectorKind,
  });

  async function tellParents(tx: Tx, r: Row | Awaited<ReturnType<typeof passesRepo.create>>) {
    const [child] = await parentLogins(ctx.db, [r.studentId]);
    if (!child?.userIds.length) return 0;
    return notify(tx, {
      userIds: child.userIds,
      type: 'visitors.pass.approved',
      title: words('{name} may leave school early with {person} ({relation})', {
        name: child.firstName,
        person: r.collectorName,
        relation: r.collectorRelation,
      }),
      body: words("Reason: {reason}. Tell the school at once if you didn't expect this.", {
        reason: r.reason,
      }),
      link: familyLink(undefined, r.studentId),
      data: { passId: r.id, studentId: r.studentId },
      dedupeKey: `visitors.pass.approved:${r.id}`,
    });
  }

  /** Loads a pass that can still be acted on today. */
  async function current(id: string) {
    const r = await passesRepo.find(ctx.db, id);
    if (!r) throw errors.notFound('Gate pass');
    if (ymd(r.passDate) !== todayIst() && (r.status === 'requested' || r.status === 'approved'))
      throw conflict('This pass was for an earlier day. Ask for a new one.', 'past_day');
    return r;
  }
  const notIn = (r: Row, what: string) =>
    conflict(
      `This pass is ${r.status === 'requested' ? 'still waiting' : r.status} and can't be ${what}.`,
      'wrong_status',
    );

  return {
    async list(who: Principal, date = todayIst()): Promise<GatePassesList> {
      const rows = await passesRepo.onDay(ctx.db, asDate(date));
      rows.sort(
        (a, b) =>
          ORDER[a.status as GatePassStatus] - ORDER[b.status as GatePassStatus] ||
          b.number - a.number,
      );
      return {
        date,
        passes: await views(rows),
        canRequest: can(who, P.passRequest),
        canApprove: can(who, P.passApprove),
      };
    },

    async create(
      who: Principal,
      body: z.output<typeof GatePassCreateSchema>,
      meta: AuditRequestMeta,
    ) {
      const s = await studentWithGuardians(ctx.db, body.studentId);
      if (!s || s.status !== 'active') throw errors.notFound('Student');
      const c = body.collector;
      let collector: {
        guardianId?: string;
        pickupPersonId?: string;
        name: string;
        relation: string;
        phone: string;
        idType: string | null;
        idLast4: string | null;
      };
      if (c.kind === 'guardian') {
        const g = s.guardians.find((x) => x.guardianId === c.guardianId);
        if (!g) throw invalid('collector', 'Choose one of this child’s guardians.');
        collector = {
          guardianId: g.guardianId,
          name: g.name,
          relation: RELATION[g.relation] ?? g.relation,
          phone: g.phone,
          idType: null,
          idLast4: null,
        };
      } else if (c.kind === 'listed') {
        const p = await pickupRepo.find(ctx.db, c.personId);
        if (!p || p.studentId !== s.studentId || p.removedAt)
          throw invalid('collector', 'Choose someone on this child’s pickup list.');
        collector = {
          pickupPersonId: p.id,
          name: p.name,
          relation: p.relation,
          phone: p.phone,
          idType: p.idType,
          idLast4: p.idLast4,
        };
      } else {
        collector = {
          name: c.name,
          relation: c.relation,
          phone: c.phone,
          idType: c.idType,
          idLast4: c.idLast4,
        };
      }
      const day = asDate(todayIst());
      if (await passesRepo.openFor(ctx.db, s.studentId, day))
        throw conflict(`${s.name} already has an open gate pass today.`, 'pass_open');
      const issue = can(who, P.passApprove);
      const row = await ctx.db.$transaction(async (tx) => {
        const number = await passesRepo.nextNumber(tx, day);
        const now = new Date();
        const row = await passesRepo.create(tx, {
          passDate: day,
          number,
          studentId: s.studentId,
          collectorKind: c.kind,
          guardianId: collector.guardianId ?? null,
          pickupPersonId: collector.pickupPersonId ?? null,
          collectorName: collector.name,
          collectorRelation: collector.relation,
          collectorPhone: collector.phone,
          idType: collector.idType,
          idLast4: collector.idLast4,
          reason: body.reason,
          status: issue ? 'approved' : 'requested',
          requestedBy: meta.actorId,
          ...(issue ? { decidedBy: meta.actorId, decidedAt: now } : {}),
        });
        let told = 0;
        if (issue) told = await tellParents(tx, row);
        else
          await notify(tx, {
            userIds: await approvers(tx),
            type: 'visitors.pass.requested',
            title: `Gate pass to approve: ${s.name} with ${collector.name} (${collector.relation})`,
            body: c.kind === 'other' ? 'Not on the pickup list. ' + body.reason : body.reason,
            link: '/visitors/passes',
            data: { passId: row.id },
            dedupeKey: reviewKey(row.id),
          });
        await ctx.audit.record(tx, meta, {
          action: issue ? 'visitors.pass.issue' : 'visitors.pass.request',
          entity: 'visitor_gate_pass',
          entityId: row.id,
          after: { ...audited(row), notified: told },
        });
        return row;
      });
      return one(row.id);
    },

    async approve(
      id: string,
      body: z.output<typeof GatePassApproveSchema>,
      meta: AuditRequestMeta,
    ) {
      const r = await current(id);
      if (r.status !== 'requested') throw notIn(r, 'approved');
      await ctx.db.$transaction(async (tx) => {
        const moved = await passesRepo.move(tx, id, ['requested'], {
          status: 'approved',
          decidedBy: meta.actorId,
          decidedAt: new Date(),
          decisionNote: body.note ?? null,
        });
        if (!moved) throw notIn(r, 'approved');
        for (const u of await approvers(tx)) await markReadByKey(tx, u, reviewKey(id));
        const told = await tellParents(tx, r);
        await ctx.audit.record(tx, meta, {
          action: 'visitors.pass.approve',
          entity: 'visitor_gate_pass',
          entityId: id,
          after: { ...audited(r), notified: told },
        });
      });
      return one(id);
    },

    async refuse(id: string, body: z.output<typeof GatePassNoteSchema>, meta: AuditRequestMeta) {
      const r = await current(id);
      if (r.status !== 'requested') throw notIn(r, 'refused');
      await ctx.db.$transaction(async (tx) => {
        const moved = await passesRepo.move(tx, id, ['requested'], {
          status: 'refused',
          decidedBy: meta.actorId,
          decidedAt: new Date(),
          decisionNote: body.note,
        });
        if (!moved) throw notIn(r, 'refused');
        for (const u of await approvers(tx)) await markReadByKey(tx, u, reviewKey(id));
        if (r.requestedBy && r.requestedBy !== meta.actorId)
          await notify(tx, {
            userIds: [r.requestedBy],
            type: 'visitors.pass.refused',
            title: `Gate pass #${r.number} refused: don’t let the child go`,
            body: body.note,
            link: '/visitors/passes',
            data: { passId: id },
            dedupeKey: `visitors.pass.refused:${id}`,
          });
        await ctx.audit.record(tx, meta, {
          action: 'visitors.pass.refuse',
          entity: 'visitor_gate_pass',
          entityId: id,
          after: audited(r),
        });
      });
      return one(id);
    },

    async handover(id: string, meta: AuditRequestMeta) {
      const r = await current(id);
      if (r.status !== 'approved') throw notIn(r, 'handed over');
      await ctx.db.$transaction(async (tx) => {
        const moved = await passesRepo.move(tx, id, ['approved'], {
          status: 'left',
          leftAt: new Date(),
          handedBy: meta.actorId,
        });
        if (!moved) throw notIn(r, 'handed over');
        await ctx.audit.record(tx, meta, {
          action: 'visitors.pass.handover',
          entity: 'visitor_gate_pass',
          entityId: id,
          after: audited(r),
        });
      });
      return one(id);
    },

    async cancel(id: string, body: z.output<typeof GatePassCancelSchema>, meta: AuditRequestMeta) {
      const r = await passesRepo.find(ctx.db, id);
      if (!r) throw errors.notFound('Gate pass');
      if (r.status !== 'requested' && r.status !== 'approved') throw notIn(r, 'cancelled');
      await ctx.db.$transaction(async (tx) => {
        const moved = await passesRepo.move(tx, id, ['requested', 'approved'], {
          status: 'cancelled',
          cancelledBy: meta.actorId,
          cancelReason: body.reason,
        });
        if (!moved) throw notIn(r, 'cancelled');
        for (const u of await approvers(tx)) await markReadByKey(tx, u, reviewKey(id));
        await ctx.audit.record(tx, meta, {
          action: 'visitors.pass.cancel',
          entity: 'visitor_gate_pass',
          entityId: id,
          after: audited(r),
        });
      });
      return one(id);
    },
  };
}

/** For the attendance register: who left early on a day, with whom and when. */
export async function leftEarly(
  ctx: PlatformContext,
  studentIds: string[],
  date: string,
): Promise<Map<string, { at: string; with: string }>> {
  if (!studentIds.length) return new Map();
  const rows = await passesRepo.leftOn(ctx.db, studentIds, asDate(date));
  const out = new Map<string, { at: string; with: string }>();
  for (const r of rows)
    if (!out.has(r.studentId) && r.leftAt)
      out.set(r.studentId, {
        at: time(r.leftAt),
        with: `${r.collectorName} (${r.collectorRelation})`,
      });
  return out;
}
