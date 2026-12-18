import {
  EXPENSE_CATEGORY_STARTERS,
  EXPENSES_PERMISSIONS as P,
  todayIst,
  type Expense,
  type ExpenseInputSchema,
  type ExpenseMode,
  type ExpenseSetup,
  type ExpenseStatus,
  type ExpensesList,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { notify } from '../../core-notifications/index.js';
import { usersHolding } from '../../core-rbac/index.js';
import { expensesRepo as repo } from '../repo/expenses.repo.js';

type Row = NonNullable<Awaited<ReturnType<typeof repo.find>>>;

const DEFAULT_LIMIT = 500_000;
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const conflict = (reason: string, message: string) =>
  new AppError('CONFLICT', 409, message, { reason });
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const monthRange = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return {
    from: new Date(Date.UTC(y!, mo! - 1, 1)),
    to: new Date(Date.UTC(y!, mo!, 0)),
  };
};
const rupees = (p: number) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const audited = (r: Row) => ({
  voucherNo: r.voucherNo,
  spentOn: ymd(r.spentOn),
  category: r.category.name,
  payee: r.payee,
  amountPaise: r.amountPaise,
  mode: r.mode,
  status: r.status,
});

/**
 * School spending (expenses.md §13): the accountant records each expense with its bill; above the
 * principal's limit it waits for approval, otherwise it counts at once; never deleted, cancelled
 * with a reason.
 */
export function expensesService(ctx: PlatformContext) {
  const db = ctx.db;
  const changed = () => ctx.sse.broadcast('expenses.changed', {});
  const limit = async () => (await repo.settings(db))?.approvalLimitPaise ?? DEFAULT_LIMIT;

  async function views(rows: Row[]): Promise<Expense[]> {
    const names = await repo.userNames(db, [
      ...new Set(rows.flatMap((r) => [r.recordedBy, r.decidedBy].filter((x): x is string => !!x))),
    ]);
    const who = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    return rows.map((r) => ({
      id: r.id,
      voucherNo: r.voucherNo,
      spentOn: ymd(r.spentOn),
      category: r.category,
      payee: r.payee,
      description: r.description,
      amountPaise: r.amountPaise,
      mode: r.mode as ExpenseMode,
      ref: r.ref,
      billUrl: r.billFileId ? ctx.files.link(r.billFileId) : null,
      status: r.status as ExpenseStatus,
      recordedBy: who(r.recordedBy),
      recordedAt: r.recordedAt.toISOString(),
      decidedBy: who(r.decidedBy),
      decisionNote: r.decisionNote,
      cancelReason: r.cancelReason,
    }));
  }
  const one = async (id: string) => (await views([(await repo.find(db, id))!]))[0]!;

  async function principals(exceptUserId: string | null) {
    const list = await usersHolding(db, P.approve, ['principal']);
    const all = list.length ? list : await usersHolding(db, P.approve);
    return all.map((u) => u.id).filter((id) => id !== exceptUserId);
  }

  return {
    // ---------- setup ----------
    async setup(who: Principal): Promise<ExpenseSetup> {
      const [cats, used, l] = await Promise.all([
        repo.categories(db),
        repo.usedCategoryIds(db),
        limit(),
      ]);
      return {
        categories: cats.map((c) => ({
          id: c.id,
          name: c.name,
          active: c.active,
          used: used.has(c.id),
        })),
        settings: { approvalLimitPaise: l },
        canManageCategories: who.permissions.has(P.categoryManage),
        canManageSettings: who.permissions.has(P.settingsManage),
      };
    },

    async addStarters(who: Principal, meta: AuditRequestMeta) {
      await db.$transaction(async (tx) => {
        await repo.lock(tx);
        const added: string[] = [];
        for (const name of EXPENSE_CATEGORY_STARTERS)
          if (!(await repo.categoryByName(tx, name))) {
            await repo.createCategory(tx, name);
            added.push(name);
          }
        if (added.length)
          await ctx.audit.record(tx, meta, {
            action: 'expenses.category.starters',
            entity: 'exp_category',
            entityId: null,
            after: { added },
          });
      });
      changed();
      return this.setup(who);
    },

    async saveCategory(
      id: string | null,
      b: { name: string; active?: boolean },
      meta: AuditRequestMeta,
    ) {
      const before = id ? await repo.category(db, id) : null;
      if (id && !before) throw errors.notFound('Category');
      const out = await db.$transaction(async (tx) => {
        await repo.lock(tx);
        const same = await repo.categoryByName(tx, b.name);
        if (same && same.id !== id) throw invalid('name', 'There is a category with this name');
        const row = before
          ? await repo.updateCategory(tx, before.id, {
              name: b.name,
              active: b.active ?? before.active,
            })
          : await repo.createCategory(tx, b.name);
        await ctx.audit.record(tx, meta, {
          action: before ? 'expenses.category.update' : 'expenses.category.create',
          entity: 'exp_category',
          entityId: row.id,
          before: before ? { name: before.name, active: before.active } : null,
          after: { name: row.name, active: row.active },
        });
        return row;
      });
      changed();
      return { id: out.id };
    },

    async saveSettings(approvalLimitPaise: number, meta: AuditRequestMeta) {
      const before = await limit();
      await db.$transaction(async (tx) => {
        await repo.lock(tx);
        await repo.saveSettings(tx, { approvalLimitPaise, updatedBy: meta.actorId });
        await ctx.audit.record(tx, meta, {
          action: 'expenses.settings.update',
          entity: 'exp_settings',
          entityId: null,
          before: { approvalLimitPaise: before },
          after: { approvalLimitPaise },
        });
      });
      changed();
      return { approvalLimitPaise };
    },

    // ---------- expenses ----------
    async list(
      who: Principal,
      q: { month?: string; categoryId?: string; status?: ExpenseStatus },
    ): Promise<ExpensesList> {
      const month = q.month ?? todayIst().slice(0, 7);
      const { from, to } = monthRange(month);
      const [rows, all, l] = await Promise.all([
        repo.between(db, from, to, { categoryId: q.categoryId, status: q.status }),
        repo.between(db, from, to),
        limit(),
      ]);
      const counted = all.filter((r) => r.status === 'counted');
      const pending = all.filter((r) => r.status === 'pending');
      const byCat = new Map<string, number>();
      for (const r of counted)
        byCat.set(r.category.name, (byCat.get(r.category.name) ?? 0) + r.amountPaise);
      return {
        month,
        data: await views(rows),
        totals: {
          countedPaise: counted.reduce((n, r) => n + r.amountPaise, 0),
          pendingPaise: pending.reduce((n, r) => n + r.amountPaise, 0),
          pending: pending.length,
          byCategory: [...byCat]
            .map(([name, countedPaise]) => ({ name, countedPaise }))
            .sort((a, b) => b.countedPaise - a.countedPaise),
        },
        approvalLimitPaise: l,
        canRecord: who.permissions.has(P.record),
        canApprove: who.permissions.has(P.approve),
      };
    },

    async csv(month: string) {
      const { from, to } = monthRange(month);
      const rows = await views(await repo.between(db, from, to));
      const cell = (x: string) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
      const head = [
        'Voucher',
        'Date',
        'Category',
        'Payee',
        'Description',
        'Amount',
        'Mode',
        'Reference',
        'Status',
      ];
      const lines = rows
        .slice()
        .reverse()
        .map((r) =>
          [
            String(r.voucherNo),
            r.spentOn,
            r.category.name,
            r.payee,
            r.description ?? '',
            (r.amountPaise / 100).toFixed(2),
            r.mode,
            r.ref ?? '',
            r.status,
          ]
            .map(cell)
            .join(','),
        );
      return {
        csv: [head.join(','), ...lines].join('\r\n') + '\r\n',
        fileName: `expenses-${month}.csv`,
      };
    },

    /** Records an expense: above the limit it waits for the principal (§13 (1)). */
    async record(who: Principal, b: z.output<typeof ExpenseInputSchema>, meta: AuditRequestMeta) {
      if (b.spentOn > todayIst()) throw invalid('spentOn', 'Can’t be in the future');
      const cat = await repo.category(db, b.categoryId);
      if (!cat || !cat.active) throw invalid('categoryId', 'Choose a category in use');
      const l = await limit();
      const status: ExpenseStatus = b.amountPaise > l ? 'pending' : 'counted';
      const row = await db.$transaction(async (tx) => {
        await repo.lock(tx);
        let r = await repo.create(tx, {
          voucherNo: await repo.nextVoucher(tx),
          spentOn: new Date(`${b.spentOn}T00:00:00Z`),
          categoryId: cat.id,
          payee: b.payee,
          description: b.description ?? null,
          amountPaise: b.amountPaise,
          mode: b.mode,
          ref: b.mode === 'cash' ? null : b.ref!.trim(),
          status,
          recordedBy: meta.actorId,
        });
        if (b.bill) {
          const file = await ctx.files.store(tx, {
            data: Buffer.from(b.bill.file, 'base64'),
            fileName: b.bill.fileName,
            kind: 'document',
            ownerType: 'exp_expense',
            ownerId: r.id,
            actorId: meta.actorId,
          });
          r = await repo.update(tx, r.id, { billFileId: file.id });
        }
        if (status === 'pending')
          await notify(tx, {
            userIds: await principals(who.userId),
            type: 'expenses.expense.pending',
            title: `Expense to approve: ${rupees(r.amountPaise)}`,
            body: `${r.category.name} · ${r.payee}`,
            link: '/expenses?status=pending',
            data: { expenseId: r.id },
            dedupeKey: `expenses.pending:${r.id}`,
          });
        await ctx.audit.record(tx, meta, {
          action: 'expenses.expense.record',
          entity: 'exp_expense',
          entityId: r.id,
          after: { ...audited(r), bill: Boolean(r.billFileId), limitPaise: l },
        });
        return r;
      });
      changed();
      return one(row.id);
    },

    async decide(
      who: Principal,
      id: string,
      approve: boolean,
      note: string | null,
      meta: AuditRequestMeta,
    ) {
      const r = await repo.find(db, id);
      if (!r) throw errors.notFound('Expense');
      if (r.recordedBy === who.userId)
        throw errors.forbidden('Someone else approves an expense you recorded');
      const after = await db.$transaction(async (tx) => {
        await repo.lock(tx);
        const now = (await repo.find(tx, id))!;
        if (now.status !== 'pending')
          throw conflict('decided', 'This expense has already been decided.');
        const row = await repo.update(tx, id, {
          status: approve ? 'counted' : 'declined',
          decidedBy: meta.actorId,
          decidedAt: new Date(),
          decisionNote: note,
        });
        if (row.recordedBy)
          await notify(tx, {
            userIds: [row.recordedBy],
            type: approve ? 'expenses.expense.approved' : 'expenses.expense.declined',
            title: `Expense ${approve ? 'approved' : 'declined'}: ${rupees(row.amountPaise)}`,
            body: [row.payee, note].filter(Boolean).join(' · '),
            link: '/expenses',
            data: { expenseId: row.id },
            dedupeKey: `expenses.decided:${row.id}`,
          });
        await ctx.audit.record(tx, meta, {
          action: approve ? 'expenses.expense.approve' : 'expenses.expense.decline',
          entity: 'exp_expense',
          entityId: id,
          before: { status: 'pending' },
          after: { status: row.status, note },
        });
        return row;
      });
      changed();
      return one(after.id);
    },

    /** Cancels with a reason (never deleted); a counted one stops counting (§13 (2)). */
    async cancel(id: string, reason: string, meta: AuditRequestMeta) {
      const r = await repo.find(db, id);
      if (!r) throw errors.notFound('Expense');
      await db.$transaction(async (tx) => {
        await repo.lock(tx);
        const now = (await repo.find(tx, id))!;
        if (now.status !== 'pending' && now.status !== 'counted')
          throw conflict('closed', 'Only a pending or counted expense can be cancelled.');
        await repo.update(tx, id, {
          status: 'cancelled',
          cancelledBy: meta.actorId,
          cancelledAt: new Date(),
          cancelReason: reason,
        });
        await ctx.audit.record(tx, meta, {
          action: 'expenses.expense.cancel',
          entity: 'exp_expense',
          entityId: id,
          before: { status: now.status },
          after: { status: 'cancelled', reason },
        });
      });
      changed();
      return one(id);
    },
  };
}
