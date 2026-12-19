import { createHmac, randomInt } from 'node:crypto';
import { RECOVERY_CODES, TWO_STEP_GRACE_DAYS, needsTwoStep } from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Tx } from '../../../platform/context.js';
import { newTotpSecret, totpUri, verifyTotp } from '../../../platform/auth/totp.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { authRepo } from '../repo/auth.repo.js';
import { verifyPassword } from './password.js';

/** No 0/O, 1/l/I. 10 characters ≈ 50 bits, and tries are limited like passwords. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const newRecoveryCode = () => {
  const s = Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `${s.slice(0, 5)}-${s.slice(5)}`;
};

const badCode = (path = 'code') =>
  new AppError('VALIDATION_ERROR', 400, 'That code isn’t right.', {
    errors: [{ path, message: 'Not the code the app shows now, or a used recovery code' }],
  });

interface TwoStepUser {
  id: string;
  schoolId: string;
  totpEnabled: boolean;
  totpSecret: string | null;
  totpLastStep: number | null;
}

/**
 * Two-step sign-in for school staff (ADR-027): a code from an authenticator app after the
 * password or Google, or a one-time recovery code. Required for Super Admin, Principal and
 * Accountant once their grace period is over; anyone else on the staff may turn it on.
 */
export function createTwoStep(ctx: PlatformContext) {
  const hash = (userId: string, code: string) =>
    createHmac('sha256', ctx.config.JWT_SECRET)
      .update(`recovery:${userId}:${code.toLowerCase().replace(/[^a-z0-9]/g, '')}`)
      .digest('hex');

  async function freshCodes(tx: Tx, userId: string) {
    const codes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
    await authRepo.replaceRecoveryCodes(
      tx,
      userId,
      codes.map((c) => hash(userId, c)),
    );
    return codes;
  }

  /** Uses up a code: the app's (each once) or a recovery code. Null when it isn't right. */
  async function use(tx: Tx, u: TwoStepUser, code: string): Promise<'app' | 'recovery' | null> {
    if (!u.totpEnabled || !u.totpSecret) return null;
    const given = code.trim();
    const step = verifyTotp(ctx.secrets.open(u.totpSecret, u.schoolId), given, u.totpLastStep);
    if (step !== null) return (await authRepo.useTotpStep(tx, u.id, step)) ? 'app' : null;
    return (await authRepo.useRecoveryCode(tx, u.id, hash(u.id, given))) ? 'recovery' : null;
  }

  const load = async (userId: string) => {
    const u = await authRepo.findUserById(ctx.db, userId);
    if (!u) throw errors.notFound('User');
    return u;
  };
  const rolesOf = (u: Awaited<ReturnType<typeof load>>) => u.roles.map((r) => r.role.key);

  const view = async (userId: string) => {
    const u = await load(userId);
    return {
      enabled: u.totpEnabled,
      required: needsTwoStep(rolesOf(u)),
      dueAt: u.twoStepDueAt?.toISOString() ?? null,
      recoveryCodesLeft: u.totpEnabled ? await authRepo.recoveryCodesLeft(ctx.db, userId) : 0,
      available: ctx.secrets.available,
    };
  };

  return {
    use,
    view,

    /** The grace period starts the first time a person who needs it has a session. */
    async startGrace(
      tx: Tx,
      u: { id: string; totpEnabled: boolean; twoStepDueAt: Date | null },
      roles: string[],
    ) {
      if (u.totpEnabled || u.twoStepDueAt || !needsTwoStep(roles)) return;
      u.twoStepDueAt = new Date(Date.now() + TWO_STEP_GRACE_DAYS * 86_400_000);
      await authRepo.setTwoStepDue(tx, u.id, u.twoStepDueAt);
    },

    /** A new secret for the app; not in force until a code confirms it. */
    async setup(userId: string, meta: AuditRequestMeta) {
      const u = await load(userId);
      if (rolesOf(u).every((r) => r === 'parent' || r === 'student'))
        throw errors.conflict('Two-step sign-in is for school staff.');
      if (u.totpEnabled) throw errors.conflict('Two-step sign-in is already on.');
      if (!ctx.secrets.available)
        throw errors.conflict('Two-step sign-in can’t be set up on this server yet.');
      const secret = newTotpSecret();
      await ctx.db.$transaction(async (tx) => {
        await authRepo.setTotp(tx, userId, {
          totpSecret: ctx.secrets.seal(secret, u.schoolId),
          totpEnabled: false,
          totpLastStep: null,
        });
        await ctx.audit.record(tx, meta, {
          action: 'auth.two-step.setup',
          entity: 'user',
          entityId: userId,
        });
      });
      return { secret, uri: totpUri(secret, u.email ?? u.name, 'EakPustak Gurukul') };
    },

    /** Turns it on with the first code; signs out other devices; shows the recovery codes once. */
    async enable(userId: string, sessionId: string, code: string, meta: AuditRequestMeta) {
      const u = await load(userId);
      if (u.totpEnabled) throw errors.conflict('Two-step sign-in is already on.');
      if (!u.totpSecret) throw errors.conflict('Start the setup first.');
      const step = verifyTotp(ctx.secrets.open(u.totpSecret, u.schoolId), code.trim(), null);
      if (step === null) throw badCode();
      const family = await authRepo.findSessionFamily(ctx.db, sessionId);
      const recoveryCodes = await ctx.db.$transaction(async (tx) => {
        await authRepo.setTotp(tx, userId, { totpEnabled: true, totpLastStep: step });
        await authRepo.revokeUserSessions(tx, userId, family?.familyId);
        const codes = await freshCodes(tx, userId);
        await ctx.audit.record(tx, meta, {
          action: 'auth.two-step.enable',
          entity: 'user',
          entityId: userId,
        });
        return codes;
      });
      return { recoveryCodes };
    },

    /** New recovery codes; the old ones stop working. Needs a current code. */
    async newCodes(userId: string, code: string, meta: AuditRequestMeta) {
      const u = await load(userId);
      const recoveryCodes = await ctx.db.$transaction(async (tx) => {
        if (!(await use(tx, u, code))) throw badCode();
        const codes = await freshCodes(tx, userId);
        await ctx.audit.record(tx, meta, {
          action: 'auth.two-step.codes',
          entity: 'user',
          entityId: userId,
        });
        return codes;
      });
      return { recoveryCodes };
    },

    /** Only for people who don't need it. Needs a current code. */
    async disable(userId: string, code: string, meta: AuditRequestMeta) {
      const u = await load(userId);
      if (needsTwoStep(rolesOf(u)))
        throw errors.conflict('Your role needs two-step sign-in, so it can’t be turned off.');
      await ctx.db.$transaction(async (tx) => {
        if (!(await use(tx, u, code))) throw badCode();
        await authRepo.clearTotp(tx, userId, null);
        await ctx.audit.record(tx, meta, {
          action: 'auth.two-step.disable',
          entity: 'user',
          entityId: userId,
        });
      });
      return view(userId);
    },

    /**
     * Lost phone: takes the authenticator off and signs them out everywhere. Someone whose role
     * needs two-step must set it up again at their next sign-in, with no new grace period.
     * Callers check who may do this, and audit.
     */
    async reset(tx: Tx, userId: string) {
      const u = await authRepo.findUserById(tx, userId);
      const required = u ? needsTwoStep(rolesOf(u)) : false;
      await authRepo.clearTotp(tx, userId, required ? new Date() : null);
      await authRepo.revokeUserSessions(tx, userId);
    },

    /** Re-checks who is asking: their password, or their own code when they have no password. */
    async confirm(userId: string, proof: { password?: string; code?: string }) {
      const u = await load(userId);
      if (u.passwordHash) {
        if (!proof.password || !(await verifyPassword(u.passwordHash, proof.password)))
          throw new AppError('VALIDATION_ERROR', 400, 'Your password isn’t right.', {
            errors: [{ path: 'password', message: 'Not your password' }],
          });
        return;
      }
      if (!u.totpEnabled)
        throw errors.conflict(
          'You sign in with Google. Turn on your own two-step sign-in first, then confirm with its code.',
        );
      if (!(await ctx.db.$transaction((tx) => use(tx, u, proof.code ?? '')))) throw badCode();
    },
  };
}
export type TwoStep = ReturnType<typeof createTwoStep>;
