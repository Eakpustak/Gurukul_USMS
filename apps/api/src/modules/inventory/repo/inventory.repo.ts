import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;

/** Prisma queries for the store and asset register (`inv_*`). */
export const inventoryRepo = {
  async userNames(db: Q, ids: string[]) {
    const rows = ids.length
      ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : [];
    return new Map(rows.map((u) => [u.id, u.name]));
  },
  /** Serialises stock and tag changes per school. */
  async lock(tx: Q) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('inv:' || app_school_id()::text))`;
  },

  // ---------- items ----------
  items(db: Q, q?: string) {
    return db.inventoryItem.findMany({
      where: q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { category: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {},
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    });
  },
  item(db: Q, id: string) {
    return db.inventoryItem.findUnique({ where: { id } });
  },
  createItem(tx: Q, data: Prisma.InventoryItemUncheckedCreateInput) {
    return tx.inventoryItem.create({ data });
  },
  updateItem(tx: Q, id: string, data: Prisma.InventoryItemUncheckedUpdateInput) {
    return tx.inventoryItem.update({ where: { id }, data });
  },
  /** Moves stock by `delta`; false when that would go below 0. */
  async moveStock(tx: Q, id: string, delta: number) {
    const n = await tx.$executeRaw`
      UPDATE inv_items SET on_hand = on_hand + ${delta}, updated_at = now()
      WHERE id = ${id}::uuid AND on_hand + ${delta} >= 0`;
    return n === 1;
  },
  /** Last stock-in price per item. */
  async lastPrices(db: Q, itemIds: string[]) {
    const rows = itemIds.length
      ? await db.inventoryMovement.findMany({
          where: { itemId: { in: itemIds }, kind: 'in' },
          orderBy: [{ onDate: 'desc' }, { createdAt: 'desc' }],
          distinct: ['itemId'],
          select: { itemId: true, unitPricePaise: true },
        })
      : [];
    return new Map(rows.map((r) => [r.itemId, r.unitPricePaise]));
  },

  // ---------- movements ----------
  movements(db: Q, where: Prisma.InventoryMovementWhereInput, take = 200) {
    return db.inventoryMovement.findMany({
      where,
      include: { item: { select: { id: true, name: true, unit: true } } },
      orderBy: [{ createdAt: 'desc' }],
      take,
    });
  },
  movement(db: Q, id: string) {
    return db.inventoryMovement.findUnique({
      where: { id },
      include: { item: { select: { id: true, name: true, unit: true } } },
    });
  },
  countPending(db: Q) {
    return db.inventoryMovement.count({ where: { status: 'pending' } });
  },
  createMovement(tx: Q, data: Prisma.InventoryMovementUncheckedCreateInput) {
    return tx.inventoryMovement.create({ data });
  },
  async decideMovement(
    tx: Q,
    id: string,
    data: { status: string; decidedBy: string | null; decisionNote: string | null },
  ) {
    const n = await tx.inventoryMovement.updateMany({
      where: { id, status: 'pending' },
      data: { ...data, decidedAt: new Date() },
    });
    return n.count === 1;
  },

  // ---------- assets ----------
  assets(db: Q, where: Prisma.InventoryAssetWhereInput) {
    return db.inventoryAsset.findMany({ where, orderBy: [{ tag: 'asc' }], take: 500 });
  },
  asset(db: Q, id: string) {
    return db.inventoryAsset.findUnique({ where: { id } });
  },
  assetCounts(db: Q) {
    return db.inventoryAsset.groupBy({ by: ['status'], _count: { _all: true } });
  },
  tags(db: Q) {
    return db.inventoryAsset.findMany({ select: { tag: true } });
  },
  createAsset(tx: Q, data: Prisma.InventoryAssetUncheckedCreateInput) {
    return tx.inventoryAsset.create({ data });
  },
  async updateAsset(
    tx: Q,
    id: string,
    fromStatus: string[],
    data: Prisma.InventoryAssetUncheckedUpdateInput,
  ) {
    const n = await tx.inventoryAsset.updateMany({
      where: { id, status: { in: fromStatus } },
      data,
    });
    return n.count === 1;
  },
};
