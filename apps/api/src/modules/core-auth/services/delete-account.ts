import type { AccountDeletion } from '@usms/shared';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { errors } from '../../../platform/errors/index.js';
import { authRepo } from '../repo/auth.repo.js';
import { accounts } from './accounts.js';

/** Other modules drop what they keep for the login (never the child's record). */
export const ACCOUNT_DELETED = 'auth.account.deleted';

/** Deleting can't be undone, so a phone left lying about isn't enough: sign in, then delete. */
const FRESH_MS = 15 * 60_000;

/**
 * A parent deletes their own login (ADR-030 (9)), any time. The child's record stays with the
 * school under its own rules (privacy.md §13). Staff logins belong to the job: the school ends
 * them, also when the person is a parent too.
 */
export function accountDeletion(ctx: PlatformContext) {
  const look = async (userId: string, sessionId: string): Promise<AccountDeletion> => {
    const info = await authRepo.loginInfo(ctx.db, userId);
    const parentOnly =
      Boolean(info?.roles.length) && info!.roles.every((r) => r.role.key === 'parent');
    if (!parentOnly) return { allowed: false, signInAgain: false };
    const since = await authRepo.signedInAt(ctx.db, sessionId);
    return { allowed: true, signInAgain: !since || Date.now() - since.getTime() > FRESH_MS };
  };

  return {
    look,
    async remove(userId: string, sessionId: string, meta: AuditRequestMeta) {
      const state = await look(userId, sessionId);
      if (!state.allowed)
        throw errors.conflict(
          'This login is part of your work at the school. Ask the school to end it.',
        );
      if (state.signInAgain)
        throw errors.conflict('To be sure it’s you, sign in again and then delete your account.');
      await ctx.db.$transaction(async (tx) => {
        // Checks the roles once more inside the transaction.
        if (!(await accounts.eraseParentLogin(tx, userId)))
          throw errors.conflict('This login can’t be deleted here. Ask the school.');
        await authRepo.eraseTraces(tx, userId);
        await ctx.audit.record(tx, meta, {
          action: 'auth.account.delete',
          entity: 'user',
          entityId: userId,
        });
        await ctx.events.publish(tx, ACCOUNT_DELETED, { userId });
      });
      return { ok: true as const };
    },
  };
}
