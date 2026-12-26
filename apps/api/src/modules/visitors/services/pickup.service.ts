import {
  VISITORS_PERMISSIONS as P,
  type PickupList,
  type PickupPerson,
  type PickupPersonCreateSchema,
  type PickupRemoveSchema,
  type PickupStudent,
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
import { notify, words } from '../../core-notifications/index.js';
import {
  findActiveStudents,
  parentLogins,
  placements,
  studentWithGuardians,
} from '../../students/index.js';
import { pickupRepo } from '../repo/pickup.repo.js';
import { visitorsRepo } from '../repo/visitors.repo.js';

type Row = Awaited<ReturnType<typeof pickupRepo.ofStudent>>[number];

const already = (who: string) =>
  new AppError('CONFLICT', 409, `${who} is already on this child’s list.`, {
    reason: 'already_listed',
    errors: [{ path: 'phone', message: `${who} already has this mobile on the list.` }],
  });

/** Who may collect a child (visitors.md slice 2, §13 (5)). */
export function pickupService(ctx: PlatformContext) {
  const can = (who: Principal, perm: string) => who.permissions.has(perm);
  const activeChild = async (studentId: string) => {
    const s = await studentWithGuardians(ctx.db, studentId);
    if (!s || s.status !== 'active') throw errors.notFound('Student');
    return s;
  };
  const view = (r: Row, names: Map<string, string>): PickupPerson => ({
    id: r.id,
    name: r.name,
    relation: r.relation,
    phone: r.phone,
    idType: r.idType as VisitorIdType | null,
    idLast4: r.idLast4,
    note: r.note,
    photoUrl: r.photoFileId ? ctx.files.link(r.photoFileId) : null,
    addedBy: r.addedBy ? (names.get(r.addedBy) ?? null) : null,
    addedAt: r.createdAt.toISOString(),
    removedAt: r.removedAt?.toISOString() ?? null,
    removedBy: r.removedBy ? (names.get(r.removedBy) ?? null) : null,
    removeReason: r.removeReason,
  });
  /** Tells the child's parents (with the app) about a change to the list. */
  const tellParents = async (
    tx: Tx,
    studentId: string,
    kind: 'added' | 'removed',
    person: { id: string; name: string; relation: string },
  ) => {
    const [child] = await parentLogins(ctx.db, [studentId]);
    if (!child?.userIds.length) return 0;
    return notify(tx, {
      userIds: child.userIds,
      type: `visitors.pickup.${kind}`,
      title:
        kind === 'added'
          ? words('{person} ({relation}) can now collect {name}', {
              person: person.name,
              relation: person.relation,
              name: child.firstName,
            })
          : words('{person} can no longer collect {name}', {
              person: person.name,
              name: child.firstName,
            }),
      body:
        kind === 'added'
          ? words(
              'The school added them to the list of people who may collect your child. Tell the office if this is wrong.',
            )
          : words('The school removed them from the list of people who may collect your child.'),
      link: familyLink(undefined, studentId),
      data: { studentId },
      dedupeKey: `visitors.pickup.${kind}:${person.id}`,
    });
  };

  return {
    async students(q: string): Promise<{ students: PickupStudent[] }> {
      const found = await findActiveStudents(ctx.db, q, 10);
      const photos = await Promise.all(found.map((s) => studentWithGuardians(ctx.db, s.studentId)));
      return {
        students: found.map((s, i) => ({
          id: s.studentId,
          name: s.name,
          admissionNo: photos[i]?.admissionNo ?? '',
          classLabel: s.classLabel ? `${s.classLabel} ${s.sectionName ?? ''}`.trim() : null,
          photoUrl: photos[i]?.photoFileId ? ctx.files.link(photos[i]!.photoFileId!) : null,
        })),
      };
    },

    async list(who: Principal, studentId: string): Promise<PickupList> {
      const s = await activeChild(studentId);
      const place = (await placements(ctx.db, [studentId])).get(studentId);
      const rows = await pickupRepo.ofStudent(ctx.db, studentId);
      const names = await visitorsRepo.names(
        ctx.db,
        rows.flatMap((r) => [r.addedBy, r.removedBy]),
      );
      return {
        student: {
          id: s.studentId,
          name: s.name,
          admissionNo: s.admissionNo,
          classLabel: place?.classLabel
            ? `${place.classLabel} ${place.sectionName ?? ''}`.trim()
            : null,
          photoUrl: s.photoFileId ? ctx.files.link(s.photoFileId) : null,
        },
        guardians: s.guardians.map((g) => ({
          guardianId: g.guardianId,
          name: g.name,
          relation: g.relation,
          phone: g.phone,
          isPrimary: g.isPrimary,
        })),
        people: rows.filter((r) => !r.removedAt).map((r) => view(r, names)),
        removed: rows
          .filter((r) => r.removedAt)
          .sort((a, b) => b.removedAt!.getTime() - a.removedAt!.getTime())
          .map((r) => view(r, names)),
        canManage: can(who, P.pickupManage),
      };
    },

    async add(
      who: Principal,
      body: z.output<typeof PickupPersonCreateSchema>,
      meta: AuditRequestMeta,
    ) {
      const s = await activeChild(body.studentId);
      const guardian = s.guardians.find((g) => g.phone === body.phone);
      if (guardian) throw already(`${guardian.name} (guardian)`);
      const dup = await pickupRepo.liveWithPhone(ctx.db, s.studentId, body.phone);
      if (dup) throw already(dup.name);
      await ctx.db.$transaction(async (tx) => {
        let row = await pickupRepo.create(tx, {
          studentId: s.studentId,
          name: body.name,
          relation: body.relation,
          phone: body.phone,
          idType: body.idType ?? null,
          idLast4: body.idType ? (body.idLast4 ?? null) : null,
          note: body.note ?? null,
          addedBy: meta.actorId,
        });
        if (body.photo) {
          const file = await ctx.files.store(tx, {
            data: Buffer.from(body.photo.file, 'base64'),
            fileName: body.photo.fileName,
            kind: 'image',
            ownerType: 'visitor_pickup',
            ownerId: row.id,
            actorId: meta.actorId,
          });
          row = await pickupRepo.setPhoto(tx, row.id, file.id);
        }
        const told = await tellParents(tx, s.studentId, 'added', row);
        await ctx.audit.record(tx, meta, {
          action: 'visitors.pickup.add',
          entity: 'visitor_pickup',
          entityId: row.id,
          after: {
            studentId: s.studentId,
            relation: row.relation,
            photo: Boolean(row.photoFileId),
            notified: told,
          },
        });
      });
      return this.list(who, s.studentId);
    },

    async remove(
      who: Principal,
      id: string,
      body: z.output<typeof PickupRemoveSchema>,
      meta: AuditRequestMeta,
    ) {
      const row = await pickupRepo.find(ctx.db, id);
      if (!row) throw errors.notFound('Person');
      const gone = () =>
        new AppError('CONFLICT', 409, 'This person was already removed from the list.', {
          reason: 'already_removed',
        });
      if (row.removedAt) throw gone();
      await ctx.db.$transaction(async (tx) => {
        if (!(await pickupRepo.remove(tx, id, meta.actorId, body.reason))) throw gone();
        const told = await tellParents(tx, row.studentId, 'removed', row);
        await ctx.audit.record(tx, meta, {
          action: 'visitors.pickup.remove',
          entity: 'visitor_pickup',
          entityId: id,
          after: { studentId: row.studentId, relation: row.relation, notified: told },
        });
      });
      return this.list(who, row.studentId);
    },
  };
}
