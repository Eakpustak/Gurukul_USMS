import {
  INVENTORY_PERMISSIONS as P,
  todayIst,
  type InventoryAsset,
  type InventoryAssetCreateSchema,
  type InventoryAssetStatus,
  type InventoryAssetUpdateSchema,
  type InventoryAssets,
  type InventoryCondition,
  type InventoryCountSchema,
  type InventoryIssueSchema,
  type InventoryItemInputSchema,
  type InventoryItems,
  type InventoryMovement,
  type InventoryStockInSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { Prisma } from '../../../platform/db/index.js';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { markReadByKey, notify } from '../../core-notifications/index.js';
import { usersWithPermission } from '../../core-rbac/index.js';
import { staffCards } from '../../staff/index.js';
import { inventoryRepo as repo } from '../repo/inventory.repo.js';

type MoveRow = NonNullable<Awaited<ReturnType<typeof repo.movement>>>;
type AssetRow = NonNullable<Awaited<ReturnType<typeof repo.asset>>>;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const taken = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';
const PAGE = '/inventory/write-offs';
const reviewKey = (id: string) => `inventory.writeoff:${id}`;

/** The store (slices 1–2) and the asset register (slice 3), inventory.md §13. */
export function inventoryService(ctx: PlatformContext) {
  const db = ctx.db;
  const changed = () => ctx.sse.broadcast('inventory.changed', {});
  const notFuture = (d: string, path: string) => {
    if (d > todayIst()) throw invalid(path, 'Can’t be in the future');
  };

  async function moveViews(rows: MoveRow[]): Promise<InventoryMovement[]> {
    const [names, staff] = await Promise.all([
      repo.userNames(db, [
        ...new Set(rows.flatMap((r) => [r.createdBy, r.decidedBy]).filter((x): x is string => !!x)),
      ]),
      staffCards(db, [...new Set(rows.flatMap((r) => (r.toStaffId ? [r.toStaffId] : [])))]),
    ]);
    return rows.map((r) => ({
      id: r.id,
      item: r.item,
      kind: r.kind as InventoryMovement['kind'],
      qty: r.qty,
      unitPricePaise: r.unitPricePaise,
      supplier: r.supplier,
      billNo: r.billNo,
      onDate: ymd(r.onDate),
      to:
        [r.toStaffId ? (staff.get(r.toStaffId)?.name ?? 'Staff') : null, r.toPlace]
          .filter(Boolean)
          .join(' · ') || null,
      reason: r.reason,
      status: r.status as InventoryMovement['status'],
      by: r.createdBy ? (names.get(r.createdBy) ?? null) : null,
      decidedBy: r.decidedBy ? (names.get(r.decidedBy) ?? null) : null,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt.toISOString(),
    }));
  }
  const oneMove = async (id: string) => (await moveViews([(await repo.movement(db, id))!]))[0]!;

  async function assetViews(rows: AssetRow[]): Promise<InventoryAsset[]> {
    const staff = await staffCards(db, [
      ...new Set(rows.flatMap((r) => (r.custodianStaffId ? [r.custodianStaffId] : []))),
    ]);
    return rows.map((r) => {
      const c = r.custodianStaffId ? staff.get(r.custodianStaffId) : null;
      return {
        id: r.id,
        tag: r.tag,
        name: r.name,
        category: r.category,
        location: r.location,
        custodian: c ? { id: c.id, name: c.name } : null,
        condition: r.condition as InventoryCondition,
        purchasedOn: r.purchasedOn ? ymd(r.purchasedOn) : null,
        pricePaise: r.pricePaise,
        supplier: r.supplier,
        billNo: r.billNo,
        notes: r.notes,
        status: r.status as InventoryAssetStatus,
        disposeReason: r.disposeReason,
        disposedOn: r.disposedOn ? ymd(r.disposedOn) : null,
        decisionNote: r.decisionNote,
      };
    });
  }
  const oneAsset = async (id: string) => {
    const r = await repo.asset(db, id);
    if (!r) throw errors.notFound('Asset');
    return (await assetViews([r]))[0]!;
  };

  /** Tells the principal (write-off approvers) about something to decide. */
  async function askApprovers(
    tx: Prisma.TransactionClient,
    id: string,
    title: string,
    body: string,
    except: string | null,
  ) {
    const users = (await usersWithPermission(tx, P.writeOffApprove)).filter((u) => u !== except);
    if (users.length)
      await notify(tx, {
        userIds: users,
        type: 'inventory.writeoff.pending',
        title,
        body,
        link: PAGE,
        dedupeKey: reviewKey(id),
      });
  }

  async function lowAlert(tx: Prisma.TransactionClient, itemId: string) {
    const it = await repo.item(tx, itemId);
    if (!it || it.reorderLevel === 0 || it.onHand > it.reorderLevel) return;
    const users = await usersWithPermission(tx, P.stockManage);
    if (users.length)
      await notify(tx, {
        userIds: users,
        type: 'inventory.low',
        title: `Low stock: ${it.name} (${it.onHand} ${it.unit} left)`,
        body: `Reorder level ${it.reorderLevel}.`,
        link: '/inventory?low=1',
        dedupeKey: `inventory.low:${itemId}:${todayIst()}`,
      });
  }

  async function staffOk(id: string | null | undefined, path: string) {
    if (!id) return;
    const c = (await staffCards(db, [id])).get(id);
    if (!c || !c.active) throw invalid(path, 'Not one of the school’s current staff');
  }

  return {
    // ---------- items ----------
    async items(who: Principal, q: { q?: string; low?: '1' }): Promise<InventoryItems> {
      const all = await repo.items(db, q.q?.trim() || undefined);
      const isLow = (i: (typeof all)[number]) =>
        i.active && i.reorderLevel > 0 && i.onHand <= i.reorderLevel;
      const rows = q.low ? all.filter(isLow) : all;
      const [prices, pending] = await Promise.all([
        repo.lastPrices(
          db,
          rows.map((r) => r.id),
        ),
        repo.countPending(db),
      ]);
      return {
        data: rows.map((i) => ({
          id: i.id,
          name: i.name,
          unit: i.unit,
          category: i.category,
          reorderLevel: i.reorderLevel,
          onHand: i.onHand,
          low: isLow(i),
          active: i.active,
          lastPricePaise: prices.get(i.id) ?? null,
        })),
        counts: { items: all.length, low: all.filter(isLow).length, pending },
        canManage: who.permissions.has(P.stockManage),
        canApprove: who.permissions.has(P.writeOffApprove),
      };
    },

    async saveItem(
      id: string | null,
      b: z.output<typeof InventoryItemInputSchema>,
      meta: AuditRequestMeta,
    ) {
      const before = id ? await repo.item(db, id) : null;
      if (id && !before) throw errors.notFound('Item');
      await db
        .$transaction(async (tx) => {
          const data = {
            name: b.name,
            unit: b.unit,
            category: b.category ?? null,
            reorderLevel: b.reorderLevel,
            ...(b.active === undefined ? {} : { active: b.active }),
          };
          const row = id
            ? await repo.updateItem(tx, id, data)
            : await repo.createItem(tx, { ...data, createdBy: meta.actorId });
          await ctx.audit.record(tx, meta, {
            action: id ? 'inventory.item.update' : 'inventory.item.create',
            entity: 'inv_item',
            entityId: row.id,
            before: before
              ? {
                  name: before.name,
                  unit: before.unit,
                  reorderLevel: before.reorderLevel,
                  active: before.active,
                }
              : null,
            after: data,
          });
        })
        .catch((e: unknown) => {
          if (taken(e)) throw invalid('name', 'There is already an item with this name.');
          throw e;
        });
      changed();
    },

    async movements(q: { itemId?: string; status?: 'pending' }) {
      return {
        data: await moveViews(
          await repo.movements(db, {
            ...(q.itemId ? { itemId: q.itemId } : {}),
            ...(q.status ? { status: q.status } : {}),
          }),
        ),
      };
    },

    /** A purchase: quantity, price per unit, supplier and bill (§13 (1)). */
    async stockIn(b: z.output<typeof InventoryStockInSchema>, meta: AuditRequestMeta) {
      notFuture(b.onDate, 'onDate');
      const it = await repo.item(db, b.itemId);
      if (!it) throw invalid('itemId', 'Not one of the store’s items');
      const id = await db.$transaction(async (tx) => {
        await repo.lock(tx);
        await repo.moveStock(tx, b.itemId, b.qty);
        const m = await repo.createMovement(tx, {
          itemId: b.itemId,
          kind: 'in',
          qty: b.qty,
          unitPricePaise: b.unitPricePaise,
          supplier: b.supplier ?? null,
          billNo: b.billNo ?? null,
          onDate: day(b.onDate),
          createdBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'inventory.stock.in',
          entity: 'inv_movement',
          entityId: m.id,
          after: {
            itemId: b.itemId,
            qty: b.qty,
            unitPricePaise: b.unitPricePaise,
            billNo: b.billNo ?? null,
          },
        });
        return m.id;
      });
      changed();
      return oneMove(id);
    },

    /** Out of the store to a staff member or a room / department (§13 (2)). */
    async issue(b: z.output<typeof InventoryIssueSchema>, meta: AuditRequestMeta) {
      notFuture(b.onDate, 'onDate');
      const it = await repo.item(db, b.itemId);
      if (!it) throw invalid('itemId', 'Not one of the store’s items');
      await staffOk(b.toStaffId, 'toStaffId');
      const id = await db.$transaction(async (tx) => {
        await repo.lock(tx);
        if (!(await repo.moveStock(tx, b.itemId, -b.qty))) {
          const now = await repo.item(tx, b.itemId);
          throw new AppError('CONFLICT', 409, `Only ${now?.onHand ?? 0} ${it.unit} in the store.`, {
            reason: 'not_enough',
            onHand: now?.onHand ?? 0,
          });
        }
        const m = await repo.createMovement(tx, {
          itemId: b.itemId,
          kind: 'issue',
          qty: -b.qty,
          toStaffId: b.toStaffId ?? null,
          toPlace: b.toPlace ?? null,
          reason: b.reason ?? null,
          onDate: day(b.onDate),
          createdBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'inventory.stock.issue',
          entity: 'inv_movement',
          entityId: m.id,
          after: {
            itemId: b.itemId,
            qty: b.qty,
            toStaffId: b.toStaffId ?? null,
            toPlace: b.toPlace ?? null,
          },
        });
        await lowAlert(tx, b.itemId);
        return m.id;
      });
      changed();
      return oneMove(id);
    },

    /**
     * A stock-take: more on the shelf than the books show goes in at once; less is a write-off
     * the principal approves before the stock changes (§13 (3), (5)).
     */
    async count(b: z.output<typeof InventoryCountSchema>, meta: AuditRequestMeta) {
      const it = await repo.item(db, b.itemId);
      if (!it) throw invalid('itemId', 'Not one of the store’s items');
      const id = await db.$transaction(async (tx) => {
        await repo.lock(tx);
        const now = (await repo.item(tx, b.itemId))!;
        const diff = b.counted - now.onHand;
        if (diff === 0) throw errors.conflict(`The store already shows ${now.onHand} ${now.unit}.`);
        if (diff > 0) await repo.moveStock(tx, b.itemId, diff);
        const m = await repo.createMovement(tx, {
          itemId: b.itemId,
          kind: 'adjust',
          qty: diff,
          reason: b.reason,
          onDate: day(todayIst()),
          status: diff > 0 ? 'done' : 'pending',
          createdBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: diff > 0 ? 'inventory.stock.adjust' : 'inventory.writeoff.request',
          entity: 'inv_movement',
          entityId: m.id,
          after: { itemId: b.itemId, was: now.onHand, counted: b.counted, reason: b.reason },
        });
        if (diff < 0)
          await askApprovers(
            tx,
            m.id,
            `Write-off to approve: ${-diff} ${now.unit} of ${now.name}`,
            b.reason,
            meta.actorId,
          );
        return m.id;
      });
      changed();
      return oneMove(id);
    },

    /** The principal approves (stock goes down) or refuses a write-off. Not their own. */
    async decideWriteOff(
      who: Principal,
      id: string,
      decision: 'approve' | 'reject',
      note: string | null,
      meta: AuditRequestMeta,
    ) {
      const m = await repo.movement(db, id);
      if (!m) throw errors.notFound('Write-off');
      if (m.status !== 'pending') throw errors.conflict('This has already been decided.');
      if (m.createdBy === who.userId)
        throw errors.conflict('Someone else must approve a write-off you asked for.');
      await db.$transaction(async (tx) => {
        await repo.lock(tx);
        if (decision === 'approve' && !(await repo.moveStock(tx, m.itemId, m.qty)))
          throw errors.conflict('The store no longer has that much; refuse this and count again.');
        if (
          !(await repo.decideMovement(tx, id, {
            status: decision === 'approve' ? 'done' : 'rejected',
            decidedBy: meta.actorId,
            decisionNote: note,
          }))
        )
          throw errors.conflict('This has already been decided.');
        await ctx.audit.record(tx, meta, {
          action: `inventory.writeoff.${decision}`,
          entity: 'inv_movement',
          entityId: id,
          after: { itemId: m.itemId, qty: m.qty, note },
        });
        for (const u of await usersWithPermission(tx, P.writeOffApprove))
          await markReadByKey(tx, u, reviewKey(id));
        if (m.createdBy)
          await notify(tx, {
            userIds: [m.createdBy],
            type: `inventory.writeoff.${decision === 'approve' ? 'approved' : 'rejected'}`,
            title: `${decision === 'approve' ? 'Written off' : 'Not written off'}: ${-m.qty} ${m.item.unit} of ${m.item.name}`,
            body: note,
            link: '/inventory',
            dedupeKey: `inventory.writeoff.decided:${id}`,
          });
        if (decision === 'approve') await lowAlert(tx, m.itemId);
      });
      changed();
      return oneMove(id);
    },

    // ---------- assets ----------
    async assets(
      who: Principal,
      q: { q?: string; status?: InventoryAssetStatus },
    ): Promise<InventoryAssets> {
      const text = q.q?.trim();
      const [rows, counts] = await Promise.all([
        repo.assets(db, {
          ...(q.status ? { status: q.status } : {}),
          ...(text
            ? {
                OR: [
                  { tag: { contains: text, mode: 'insensitive' } },
                  { name: { contains: text, mode: 'insensitive' } },
                  { location: { contains: text, mode: 'insensitive' } },
                  { category: { contains: text, mode: 'insensitive' } },
                ],
              }
            : {}),
        }),
        repo.assetCounts(db),
      ]);
      const n = (s: string) => counts.find((c) => c.status === s)?._count._all ?? 0;
      return {
        data: await assetViews(rows),
        counts: { inUse: n('in_use'), pending: n('disposal_pending'), disposed: n('disposed') },
        canManage: who.permissions.has(P.assetManage),
        canApprove: who.permissions.has(P.writeOffApprove),
      };
    },

    /** A new asset with its tag (typed, or the next AST-0001), §13 (4). */
    async createAsset(b: z.output<typeof InventoryAssetCreateSchema>, meta: AuditRequestMeta) {
      await staffOk(b.custodianStaffId, 'custodianStaffId');
      if (b.purchasedOn) notFuture(b.purchasedOn, 'purchasedOn');
      const id = await db
        .$transaction(async (tx) => {
          await repo.lock(tx);
          let tag = b.tag ?? null;
          if (!tag) {
            const used = (await repo.tags(tx))
              .map((t) => /^AST-(\d+)$/.exec(t.tag)?.[1])
              .filter(Boolean)
              .map(Number);
            tag = `AST-${String((used.length ? Math.max(...used) : 0) + 1).padStart(4, '0')}`;
          }
          const a = await repo.createAsset(tx, {
            tag,
            name: b.name,
            category: b.category ?? null,
            location: b.location ?? null,
            custodianStaffId: b.custodianStaffId ?? null,
            condition: b.condition,
            purchasedOn: b.purchasedOn ? day(b.purchasedOn) : null,
            pricePaise: b.pricePaise ?? null,
            supplier: b.supplier ?? null,
            billNo: b.billNo ?? null,
            notes: b.notes ?? null,
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          });
          await ctx.audit.record(tx, meta, {
            action: 'inventory.asset.create',
            entity: 'inv_asset',
            entityId: a.id,
            after: { tag, name: b.name, location: b.location ?? null, condition: b.condition },
          });
          return a.id;
        })
        .catch((e: unknown) => {
          if (taken(e)) throw invalid('tag', 'This tag is already used.');
          throw e;
        });
      changed();
      return oneAsset(id);
    },

    /** Move, change custodian or condition; audited with what changed. */
    async updateAsset(
      id: string,
      b: z.output<typeof InventoryAssetUpdateSchema>,
      meta: AuditRequestMeta,
    ) {
      const a = await repo.asset(db, id);
      if (!a) throw errors.notFound('Asset');
      if (a.status !== 'in_use') throw errors.conflict('This asset is being disposed of.');
      await staffOk(b.custodianStaffId, 'custodianStaffId');
      const data = {
        name: b.name,
        category: b.category ?? null,
        location: b.location ?? null,
        custodianStaffId: b.custodianStaffId ?? null,
        condition: b.condition,
        purchasedOn: b.purchasedOn ? day(b.purchasedOn) : null,
        pricePaise: b.pricePaise ?? null,
        supplier: b.supplier ?? null,
        billNo: b.billNo ?? null,
        notes: b.notes ?? null,
      };
      const was = { ...a, purchasedOn: a.purchasedOn ? ymd(a.purchasedOn) : null } as Record<
        string,
        unknown
      >;
      const now = { ...data, purchasedOn: b.purchasedOn ?? null } as Record<string, unknown>;
      const keys = Object.keys(now).filter((k) => was[k] !== now[k]);
      await db.$transaction(async (tx) => {
        if (!(await repo.updateAsset(tx, id, ['in_use'], { ...data, updatedBy: meta.actorId })))
          throw errors.conflict('This asset just changed; reload.');
        await ctx.audit.record(tx, meta, {
          action: 'inventory.asset.update',
          entity: 'inv_asset',
          entityId: id,
          before: Object.fromEntries(keys.map((k) => [k, was[k]])),
          after: Object.fromEntries(keys.map((k) => [k, now[k]])),
        });
      });
      changed();
      return oneAsset(id);
    },

    /** Ask to dispose of an asset; the principal approves (§13 (5)). */
    async askDispose(id: string, reason: string, meta: AuditRequestMeta) {
      const a = await repo.asset(db, id);
      if (!a) throw errors.notFound('Asset');
      await db.$transaction(async (tx) => {
        if (
          !(await repo.updateAsset(tx, id, ['in_use'], {
            status: 'disposal_pending',
            disposeReason: reason,
            disposeAskedBy: meta.actorId,
            decisionNote: null,
            decidedBy: null,
          }))
        )
          throw errors.conflict('This asset is already being disposed of.');
        await ctx.audit.record(tx, meta, {
          action: 'inventory.asset.dispose_request',
          entity: 'inv_asset',
          entityId: id,
          after: { tag: a.tag, reason },
        });
        await askApprovers(tx, id, `Disposal to approve: ${a.tag} ${a.name}`, reason, meta.actorId);
      });
      changed();
      return oneAsset(id);
    },

    async decideDispose(
      who: Principal,
      id: string,
      decision: 'approve' | 'reject',
      note: string | null,
      meta: AuditRequestMeta,
    ) {
      const a = await repo.asset(db, id);
      if (!a) throw errors.notFound('Asset');
      if (a.status !== 'disposal_pending')
        throw errors.conflict('Nothing to decide for this asset.');
      if (a.disposeAskedBy === who.userId)
        throw errors.conflict('Someone else must approve a disposal you asked for.');
      await db.$transaction(async (tx) => {
        const data: Prisma.InventoryAssetUncheckedUpdateInput =
          decision === 'approve'
            ? {
                status: 'disposed',
                disposedOn: day(todayIst()),
                decidedBy: meta.actorId,
                decisionNote: note,
              }
            : {
                status: 'in_use',
                disposeReason: null,
                decidedBy: meta.actorId,
                decisionNote: note,
              };
        if (!(await repo.updateAsset(tx, id, ['disposal_pending'], data)))
          throw errors.conflict('This has already been decided.');
        await ctx.audit.record(tx, meta, {
          action: `inventory.asset.dispose_${decision}`,
          entity: 'inv_asset',
          entityId: id,
          after: { tag: a.tag, reason: a.disposeReason, note },
        });
        for (const u of await usersWithPermission(tx, P.writeOffApprove))
          await markReadByKey(tx, u, reviewKey(id));
        if (a.disposeAskedBy)
          await notify(tx, {
            userIds: [a.disposeAskedBy],
            type: `inventory.asset.dispose_${decision === 'approve' ? 'approved' : 'rejected'}`,
            title: `${decision === 'approve' ? 'Disposal approved' : 'Disposal refused'}: ${a.tag} ${a.name}`,
            body: note,
            link: '/inventory/assets',
            dedupeKey: `inventory.asset.decided:${id}:${Date.now()}`,
          });
      });
      changed();
      return oneAsset(id);
    },
  };
}
