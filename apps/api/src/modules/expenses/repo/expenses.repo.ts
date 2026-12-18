import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;

const withCategory = { category: { select: { id: true, name: true } } } as const;

/** Expenses tables (exp_*); the only place this module talks to Prisma. */
export const expensesRepo = {
  /** Voucher numbers and the approval limit change one at a time per school. */
  async lock(tx: Q) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('exp:' || app_school_id()::text))`;
  },
  async userNames(db: Q, ids: string[]) {
    const rows = ids.length
      ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : [];
    return new Map(rows.map((u) => [u.id, u.name]));
  },

  settings(db: Q) {
    return db.expenseSettings.findFirst();
  },
  async saveSettings(tx: Q, data: { approvalLimitPaise: number; updatedBy: string | null }) {
    const row = await tx.expenseSettings.findFirst({ select: { id: true } });
    return row
      ? tx.expenseSettings.update({ where: { id: row.id }, data })
      : tx.expenseSettings.create({ data });
  },

  categories(db: Q) {
    return db.expenseCategory.findMany({ orderBy: { name: 'asc' } });
  },
  category(db: Q, id: string) {
    return db.expenseCategory.findFirst({ where: { id } });
  },
  categoryByName(db: Q, name: string) {
    return db.expenseCategory.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
    });
  },
  async usedCategoryIds(db: Q) {
    const rows = await db.expense.findMany({
      distinct: ['categoryId'],
      select: { categoryId: true },
    });
    return new Set(rows.map((r) => r.categoryId));
  },
  createCategory(tx: Q, name: string) {
    return tx.expenseCategory.create({ data: { name } });
  },
  updateCategory(tx: Q, id: string, data: { name: string; active: boolean }) {
    return tx.expenseCategory.update({ where: { id }, data });
  },

  async nextVoucher(tx: Q) {
    const r = await tx.expense.aggregate({ _max: { voucherNo: true } });
    return (r._max.voucherNo ?? 0) + 1;
  },
  create(tx: Q, data: Omit<Prisma.ExpenseUncheckedCreateInput, 'schoolId'>) {
    return tx.expense.create({ data, include: withCategory });
  },
  update(tx: Q, id: string, data: Prisma.ExpenseUncheckedUpdateInput) {
    return tx.expense.update({ where: { id }, data, include: withCategory });
  },
  find(db: Q, id: string) {
    return db.expense.findFirst({ where: { id }, include: withCategory });
  },
  between(db: Q, from: Date, to: Date, f: { categoryId?: string; status?: string } = {}) {
    return db.expense.findMany({
      where: { spentOn: { gte: from, lte: to }, ...f },
      include: withCategory,
      orderBy: [{ spentOn: 'desc' }, { voucherNo: 'desc' }],
    });
  },
  /** Counted expenses in a date range (public API: income vs expense). */
  counted(db: Q, from: Date, to: Date) {
    return db.expense.findMany({
      where: { spentOn: { gte: from, lte: to }, status: 'counted' },
      select: { spentOn: true, amountPaise: true, category: { select: { name: true } } },
    });
  },
};
