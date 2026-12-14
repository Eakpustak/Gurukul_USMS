import {
  FEE_HEADS_MAX,
  FEES_PERMISSIONS,
  yearlyPaise,
  type FeeClass,
  type FeeClassPutSchema,
  type FeeFrequency,
  type FeeHead,
  type FeeHeadSource,
  type FeeHeadInputSchema,
  type FeeHeadPatchSchema,
  type FeeStructure,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { getClass, listYearClasses } from '../../academics/index.js';
import { listAcademicYears } from '../../core-settings/index.js';
import { concessionRepo } from '../repo/concession.repo.js';
import { duesRepo } from '../repo/dues.repo.js';
import { feesRepo, type HeadRow } from '../repo/fees.repo.js';

type HeadBody = z.output<typeof FeeHeadInputSchema>;
type HeadPatch = z.output<typeof FeeHeadPatchSchema>;
type ClassBody = z.output<typeof FeeClassPutSchema>;

const P = FEES_PERMISSIONS;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

const headAudit = (h: HeadRow) => ({
  name: h.name,
  frequency: h.frequency,
  refundable: h.refundable,
  source: h.source,
  active: h.active,
});

export const toHead = (h: HeadRow, classCount: number): FeeHead => ({
  id: h.id,
  name: h.name,
  frequency: h.frequency as FeeFrequency,
  refundable: h.refundable,
  source: h.source as FeeHeadSource,
  active: h.active,
  classCount,
  updatedAt: h.updatedAt.toISOString(),
});

type Items = Array<{ headId: string; amountPaise: number }>;
/** Stable order for responses and audit: by head id. */
const sorted = (items: Items) =>
  [...items]
    .map((i) => ({ headId: i.headId, amountPaise: i.amountPaise }))
    .sort((a, b) => a.headId.localeCompare(b.headId));

/**
 * Fee heads and class fee structures (slice 1). A structure is one class's amount per charge
 * for each head it charges; the class carries the academic year. Amounts are integer paise.
 * Dues, installments and due dates come later and will read these.
 */
export function feesService(ctx: PlatformContext) {
  const changed = () => ctx.sse.broadcast('fees.changed', {});

  async function headOrFail(id: string) {
    const h = await feesRepo.findHead(ctx.db, id);
    if (!h) throw errors.notFound('Fee head');
    return h;
  }

  async function nameFree(name: string, exceptId?: string) {
    if (await feesRepo.findHeadByName(ctx.db, name, exceptId))
      throw invalid('name', 'There is already a fee head with this name.');
  }

  const duplicateName = (e: unknown) => {
    if (isUniqueViolation(e)) throw invalid('name', 'There is already a fee head with this name.');
    throw e;
  };

  /** One transport head and one hostel head per school (transport.md §13 (10), hostel.md §13 (2)). */
  async function sourceHeadFree(source: string, exceptId?: string) {
    if (source === 'structure') return;
    const other = (await feesRepo.listHeads(ctx.db)).find(
      (h) => h.source === source && h.id !== exceptId,
    );
    if (other)
      throw invalid(
        'source',
        `${other.name} is already the head ${source === 'hostel' ? 'Hostel' : 'Transport'} charges.`,
      );
  }

  async function heads(): Promise<FeeHead[]> {
    return (await feesRepo.listHeads(ctx.db)).map((h) => toHead(h, h._count.items));
  }

  return {
    listHeads: async () => ({ data: await heads() }),

    async createHead(body: HeadBody, meta: AuditRequestMeta): Promise<FeeHead> {
      await nameFree(body.name);
      await sourceHeadFree(body.source);
      if ((await feesRepo.countHeads(ctx.db)) >= FEE_HEADS_MAX)
        throw errors.conflict(`A school can have up to ${FEE_HEADS_MAX} fee heads.`);
      const h = await ctx.db
        .$transaction(async (tx) => {
          const created = await feesRepo.createHead(tx, { ...body, createdBy: meta.actorId });
          await ctx.audit.record(tx, meta, {
            action: 'fees.head.create',
            entity: 'fee_head',
            entityId: created.id,
            after: headAudit(created),
          });
          return created;
        })
        .catch(duplicateName);
      changed();
      return toHead(h, 0);
    },

    async updateHead(id: string, patch: HeadPatch, meta: AuditRequestMeta): Promise<FeeHead> {
      const before = await headOrFail(id);
      if (patch.name !== undefined) await nameFree(patch.name, id);
      const source = patch.source ?? before.source;
      const frequency = patch.frequency ?? before.frequency;
      if (source !== 'structure' && frequency !== 'monthly')
        throw invalid('frequency', 'A transport or hostel head is charged monthly');
      if (patch.source !== undefined && patch.source !== before.source) {
        if (await duesRepo.countLinesForHead(ctx.db, id))
          throw errors.conflict(`${before.name} is on raised dues; add a new head instead.`);
        if (patch.source !== 'structure') {
          await sourceHeadFree(patch.source, id);
          const inUse = (await heads()).find((x) => x.id === id)?.classCount ?? 0;
          if (inUse)
            throw errors.conflict(
              `${before.name} is in ${inUse} class structure${inUse === 1 ? '' : 's'}; take it out first.`,
            );
        }
      }
      const h = await ctx.db
        .$transaction(async (tx) => {
          const after = await feesRepo.updateHead(tx, id, { ...patch, updatedBy: meta.actorId });
          await ctx.audit.record(tx, meta, {
            action: 'fees.head.update',
            entity: 'fee_head',
            entityId: id,
            before: headAudit(before),
            after: headAudit(after),
          });
          return after;
        })
        .catch(duplicateName);
      changed();
      const count = (await heads()).find((x) => x.id === id)?.classCount ?? 0;
      return toHead(h, count);
    },

    /** Only a head no structure charges; otherwise archive it. */
    async removeHead(id: string, meta: AuditRequestMeta) {
      const before = await headOrFail(id);
      const inUse = (await heads()).find((x) => x.id === id)?.classCount ?? 0;
      if (await duesRepo.countLinesForHead(ctx.db, id))
        throw errors.conflict(`${before.name} is on raised dues. Archive it instead.`);
      const withConcessions = await concessionRepo.countForHead(ctx.db, id);
      if (withConcessions)
        throw errors.conflict(
          `${before.name} is named in ${withConcessions} concession${withConcessions === 1 ? '' : 's'}. Archive it instead.`,
        );
      if (inUse)
        throw errors.conflict(
          `${before.name} is charged by ${inUse} class${inUse === 1 ? '' : 'es'}. Archive it instead, or take it off those classes first.`,
        );
      await ctx.db.$transaction(async (tx) => {
        await feesRepo.removeHead(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'fees.head.delete',
          entity: 'fee_head',
          entityId: id,
          before: headAudit(before),
        });
      });
      changed();
      return { ok: true as const };
    },

    async structure(who: Principal, yearId?: string): Promise<FeeStructure> {
      const years = await listAcademicYears(ctx.db);
      const year = yearId ? years.find((y) => y.id === yearId) : years.find((y) => y.isCurrent);
      if (yearId && !year) throw errors.notFound('Academic year');
      const canManage = scopeFor(who, P.structureWrite) !== null;
      // The transport head is charged per rider, never in a class structure.
      const all = (await heads()).filter((h) => h.source === 'structure');
      if (!year)
        return { year: null, years, heads: all.filter((h) => h.active), classes: [], canManage };

      const classes = await listYearClasses(ctx.db, year.id);
      const structures = await feesRepo.structuresOf(
        ctx.db,
        classes.map((c) => c.id),
      );
      const byClass = new Map(structures.map((s) => [s.classId, s]));
      const used = new Set(structures.flatMap((s) => s.items.map((i) => i.headId)));
      const shown = all.filter((h) => h.active || used.has(h.id));
      return {
        year: { id: year.id, label: year.label },
        years,
        heads: shown,
        classes: classes.map((c): FeeClass => {
          const s = byClass.get(c.id);
          const items = sorted(s?.items ?? []);
          return {
            classId: c.id,
            label: c.label,
            items,
            yearlyPaise: yearlyPaise(items, all),
            updatedAt: s?.updatedAt.toISOString() ?? null,
          };
        }),
        canManage,
      };
    },

    /**
     * Replace one class's structure. Every head must exist; a head not on the class yet must be
     * active. No items = no structure for the class.
     */
    async putClass(classId: string, body: ClassBody, meta: AuditRequestMeta): Promise<FeeClass> {
      const cls = await getClass(ctx.db, classId);
      if (!cls) throw errors.notFound('Class');
      const [existing] = await feesRepo.structuresOf(ctx.db, [classId]);
      const before = sorted(existing?.items ?? []);
      const onClass = new Set(before.map((i) => i.headId));

      const found = new Map(
        (
          await feesRepo.headsByIds(
            ctx.db,
            body.items.map((i) => i.headId),
          )
        ).map((h) => [h.id, h]),
      );
      body.items.forEach((i, n) => {
        const h = found.get(i.headId);
        if (!h) throw invalid(`items.${n}.headId`, 'This fee head no longer exists.');
        if (h.source !== 'structure')
          throw invalid(
            `items.${n}.headId`,
            h.source === 'hostel'
              ? `${h.name} is charged by Hostel, from each boarder's room type.`
              : `${h.name} is charged by Transport, from each rider's fare.`,
          );
        if (!h.active && !onClass.has(h.id))
          throw invalid(
            `items.${n}.headId`,
            `${h.name} is archived; it can't be added to a class.`,
          );
      });

      const after = sorted(body.items);
      const same = JSON.stringify(before) === JSON.stringify(after);
      // Saving what is already there changes nothing and leaves no audit entry.
      const updatedAt = same
        ? (existing?.updatedAt ?? null)
        : await ctx.db.$transaction(async (tx) => {
            let at: Date | null = null;
            if (after.length)
              at = (await feesRepo.putStructure(tx, classId, after, meta.actorId)).updatedAt;
            else if (existing) await feesRepo.removeStructure(tx, existing.id);
            await ctx.audit.record(tx, meta, {
              action: 'fees.structure.update',
              entity: 'fee_structure',
              entityId: classId,
              before: { class: cls.label, yearId: cls.yearId, items: before },
              after: { class: cls.label, yearId: cls.yearId, items: after },
            });
            return at;
          });
      if (!same) changed();
      const all = await feesRepo.listHeads(ctx.db);
      return {
        classId,
        label: cls.label,
        items: after,
        yearlyPaise: yearlyPaise(
          after,
          all.map((h) => ({ id: h.id, frequency: h.frequency as FeeFrequency })),
        ),
        updatedAt: updatedAt?.toISOString() ?? null,
      };
    },
  };
}
