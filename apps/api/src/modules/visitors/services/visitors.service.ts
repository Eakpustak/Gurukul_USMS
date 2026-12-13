import {
  todayIst,
  type Visit,
  type VisitCreateSchema,
  type VisitPatchSchema,
  type VisitPurpose,
  type VisitorIdType,
  type VisitsList,
  type VisitsQuerySchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { visitorsRepo } from '../repo/visitors.repo.js';

type Row = NonNullable<Awaited<ReturnType<typeof visitorsRepo.find>>>;

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
const erasedVisit = () =>
  new AppError('CONFLICT', 409, 'This visit is over a year old; its details were erased.', {
    reason: 'erased',
  });
const alreadyOut = () =>
  new AppError('CONFLICT', 409, 'This visitor has already left.', { reason: 'checked_out' });

/** The gate register (visitors.md slice 1, §13 (1)–(2)). */
export function visitorsService(ctx: PlatformContext) {
  const view = (r: Row, names: Map<string, string>): Visit => ({
    id: r.id,
    date: ymd(r.visitDate),
    number: r.number,
    name: r.name,
    phone: r.phone,
    purpose: r.purpose as VisitPurpose,
    purposeNote: r.purposeNote,
    toMeet: r.toMeet,
    people: r.people,
    idType: r.idType as VisitorIdType | null,
    idLast4: r.idLast4,
    photoUrl: r.photoFileId ? ctx.files.link(r.photoFileId) : null,
    inAt: r.inAt.toISOString(),
    outAt: r.outAt?.toISOString() ?? null,
    recordedBy: r.createdBy ? (names.get(r.createdBy) ?? null) : null,
    erased: r.erasedAt !== null,
  });
  const one = async (r: Row) => view(r, await visitorsRepo.names(ctx.db, [r.createdBy]));
  /** Only the visit number and purpose go to the audit log, never name, phone or ID. */
  const audited = (r: Row) => ({ number: r.number, date: ymd(r.visitDate), purpose: r.purpose });

  return {
    async list(query: z.output<typeof VisitsQuerySchema>): Promise<VisitsList> {
      const date = query.date ?? todayIst();
      const rows = await visitorsRepo.onDay(ctx.db, asDate(date), query.q || undefined);
      const names = await visitorsRepo.names(
        ctx.db,
        rows.map((r) => r.createdBy),
      );
      // Inside first (newest first), then those who left (latest out first).
      const inside = rows.filter((r) => !r.outAt);
      const left = rows
        .filter((r) => r.outAt)
        .sort((a, b) => b.outAt!.getTime() - a.outAt!.getTime());
      const people = (xs: Row[]) => xs.reduce((n, r) => n + r.people, 0);
      return {
        date,
        inside: people(inside),
        left: people(left),
        visits: [...inside, ...left].map((r) => view(r, names)),
      };
    },

    async checkIn(body: z.output<typeof VisitCreateSchema>, meta: AuditRequestMeta) {
      const day = asDate(todayIst());
      const row = await ctx.db.$transaction(async (tx) => {
        const number = await visitorsRepo.nextNumber(tx, day);
        let row = await visitorsRepo.create(tx, {
          visitDate: day,
          number,
          name: body.name,
          phone: body.phone,
          purpose: body.purpose,
          purposeNote: body.purposeNote ?? null,
          toMeet: body.toMeet,
          people: body.people,
          idType: body.idType ?? null,
          idLast4: body.idType ? (body.idLast4 ?? null) : null,
          createdBy: meta.actorId,
        });
        if (body.photo) {
          const file = await ctx.files.store(tx, {
            data: Buffer.from(body.photo.file, 'base64'),
            fileName: body.photo.fileName,
            kind: 'image',
            ownerType: 'visitor_visit',
            ownerId: row.id,
            actorId: meta.actorId,
          });
          row = await visitorsRepo.update(tx, row.id, { photoFileId: file.id });
        }
        await ctx.audit.record(tx, meta, {
          action: 'visitors.visit.in',
          entity: 'visitor_visit',
          entityId: row.id,
          after: { ...audited(row), people: row.people, photo: Boolean(row.photoFileId) },
        });
        return row;
      });
      return one(row);
    },

    async update(id: string, body: z.output<typeof VisitPatchSchema>, meta: AuditRequestMeta) {
      const before = await visitorsRepo.find(ctx.db, id);
      if (!before) throw errors.notFound('Visit');
      if (before.erasedAt) throw erasedVisit();
      if (before.outAt) throw alreadyOut();
      const idType = body.idType === undefined ? before.idType : body.idType;
      const idLast4 = body.idLast4 === undefined ? before.idLast4 : body.idLast4;
      if (Boolean(idType) !== Boolean(idLast4)) {
        const path = idType ? 'idLast4' : 'idType';
        const message = idType ? 'Enter the last 4 of the ID' : 'Choose the ID shown';
        throw new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
      }
      const changed = Object.keys(body).filter(
        (k) => (body as Record<string, unknown>)[k] !== undefined,
      );
      const row = await ctx.db.$transaction(async (tx) => {
        const row = await visitorsRepo.update(tx, id, {
          name: body.name,
          phone: body.phone,
          purpose: body.purpose,
          purposeNote: body.purposeNote,
          toMeet: body.toMeet,
          people: body.people,
          idType,
          idLast4,
        });
        await ctx.audit.record(tx, meta, {
          action: 'visitors.visit.update',
          entity: 'visitor_visit',
          entityId: id,
          after: { ...audited(row), changed },
        });
        return row;
      });
      return one(row);
    },

    async checkOut(id: string, meta: AuditRequestMeta) {
      const before = await visitorsRepo.find(ctx.db, id);
      if (!before) throw errors.notFound('Visit');
      if (before.erasedAt) throw erasedVisit();
      if (before.outAt) throw alreadyOut();
      await ctx.db.$transaction(async (tx) => {
        if (!(await visitorsRepo.checkOut(tx, id, meta.actorId))) throw alreadyOut();
        await ctx.audit.record(tx, meta, {
          action: 'visitors.visit.out',
          entity: 'visitor_visit',
          entityId: id,
          after: audited(before),
        });
      });
      return one((await visitorsRepo.find(ctx.db, id))!);
    },
  };
}
