import {
  PAYROLL_PERMISSIONS as P,
  type PayBankAccounts,
  type PayBankAccountInputSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { listActiveStaff, staffCards } from '../../staff/index.js';
import { payrollRepo as repo } from '../repo/payroll.repo.js';

/**
 * Staff bank accounts for salary (payroll slice 4, §13 (16)): the account number is sealed with the
 * school's key and shown only as its last 4 digits; it is opened only into the bank file.
 */
export function bankService(ctx: PlatformContext) {
  const db = ctx.db;
  return {
    async list(who: Principal): Promise<PayBankAccounts> {
      const staff = await listActiveStaff(db);
      const ids = staff.map((s) => s.id);
      const [cards, accounts] = await Promise.all([
        staffCards(db, ids),
        repo.bankAccounts(db, ids),
      ]);
      const byStaff = new Map(accounts.map((a) => [a.staffId, a]));
      return {
        data: staff.map((s) => {
          const a = byStaff.get(s.id);
          return {
            staff: {
              id: s.id,
              name: s.name,
              designation: s.designation,
              employeeCode: cards.get(s.id)?.employeeCode ?? '',
            },
            account: a
              ? {
                  holderName: a.holderName,
                  ifsc: a.ifsc,
                  bankName: a.bankName,
                  last4: a.accountLast4,
                  updatedAt: a.updatedAt.toISOString(),
                }
              : null,
          };
        }),
        canManage: who.permissions.has(P.salaryManage),
        canSeal: ctx.secrets.available,
      };
    },

    async save(
      staffId: string,
      b: z.output<typeof PayBankAccountInputSchema>,
      meta: AuditRequestMeta,
    ) {
      if (!ctx.secrets.available)
        throw new AppError(
          'SERVICE_UNAVAILABLE',
          503,
          "Bank details can't be saved yet: the server has no secrets key (SECRETS_KEY). Ask your administrator.",
        );
      if (!(await staffCards(db, [staffId])).get(staffId)) throw errors.notFound('Staff member');
      const before = await repo.bankAccount(db, staffId);
      const after = {
        holderName: b.holderName,
        ifsc: b.ifsc,
        bankName: b.bankName ?? null,
        accountLast4: b.accountNo.slice(-4),
      };
      await db.$transaction(async (tx) => {
        await repo.saveBankAccount(tx, staffId, {
          ...after,
          accountSealed: ctx.secrets.seal(b.accountNo, tenant.requireSchoolId()),
          updatedBy: meta.actorId,
        });
        // The number itself never goes in the audit log: only its last 4 digits.
        await ctx.audit.record(tx, meta, {
          action: before ? 'payroll.bank.update' : 'payroll.bank.create',
          entity: 'staff',
          entityId: staffId,
          before: before
            ? {
                holderName: before.holderName,
                ifsc: before.ifsc,
                bankName: before.bankName,
                accountLast4: before.accountLast4,
              }
            : null,
          after,
        });
      });
      ctx.sse.broadcast('payroll.changed', {});
      return { ok: true as const };
    },
  };
}
