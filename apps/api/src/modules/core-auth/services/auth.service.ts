import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import { OTP_LENGTH, OTP_TTL_MIN, type AuthUser } from '@usms/shared';
import { AppError, errors } from '../../../platform/errors/index.js';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import type { Jwt } from '../../../platform/auth/jwt.js';
import { authRepo } from '../repo/auth.repo.js';
import { tenant } from '../../../platform/tenant.js';
import { burnVerify, hashPassword, verifyPassword } from './password.js';
import { hashRefreshToken, newRefreshToken } from './tokens.js';
import type { SmsSender } from './sms.js';

export const REFRESH_COOKIE = 'usms_rt';
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
/** Two tabs refreshing at once: the loser gets a 401 but the family isn't burned. */
const ROTATION_GRACE_MS = 10_000;

const BAD_CREDENTIALS = 'Email or password is incorrect.';

/* Parent phone sign-in (SECURITY.md §2): 6 digits, 5 min, 3 tries; 3 codes per 15 min. */
const OTP_TRIES = 3;
const OTP_PER_WINDOW = 3;
const OTP_WINDOW_MS = 15 * 60_000;
const BAD_CODE = 'That code is wrong or has expired. Ask for a new one.';
/** Phone sign-in is for portal roles; staff sign in with email + password. */
const PHONE_ROLES = new Set(['parent']);

type UserWithRoles = NonNullable<Awaited<ReturnType<typeof authRepo.findUserById>>>;

export function toAuthUser(u: UserWithRoles): AuthUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    roles: u.roles.map((r) => r.role.key),
    theme: u.theme,
    locale: u.locale,
    mustChangePassword: u.mustChangePassword,
  };
}

export interface Issued {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: AuthUser;
}

export function createAuthService(ctx: PlatformContext, jwt: Jwt, sms: SmsSender) {
  const refreshTtlMs = ctx.config.REFRESH_TOKEN_TTL_DAYS * 86_400_000;
  /** Keyed by the challenge id, so equal codes never share a hash. */
  const codeHash = (challengeId: string, code: string) =>
    createHmac('sha256', ctx.config.JWT_SECRET).update(`${challengeId}:${code}`).digest('hex');

  /** The active parent login with this phone in the request's school, or null. */
  async function phoneUser(phone: string) {
    if (!tenant.schoolId()) return null;
    const user = await authRepo.findUserByPhone(ctx.db, phone);
    if (!user || user.status !== 'active') return null;
    return user.roles.some((r) => PHONE_ROLES.has(r.role.key)) ? user : null;
  }

  async function issue(
    tx: Parameters<Parameters<typeof ctx.db.$transaction>[0]>[0],
    user: UserWithRoles,
    familyId: string,
    meta: AuditRequestMeta,
  ): Promise<Issued> {
    const { token, hash } = newRefreshToken();
    const expiresAt = new Date(Date.now() + refreshTtlMs);
    const session = await authRepo.createSession(tx, {
      userId: user.id,
      familyId,
      refreshHash: hash,
      ip: meta.ip ?? undefined,
      userAgent: meta.ua ?? undefined,
      expiresAt,
    });
    const accessToken = await jwt.sign({ sub: user.id, sid: session.id, sch: user.schoolId });
    return {
      accessToken,
      refreshToken: token,
      refreshExpiresAt: expiresAt,
      user: toAuthUser(user),
    };
  }

  return {
    async login(email: string, password: string, meta: AuditRequestMeta): Promise<Issued> {
      // Unknown school → same answer as a wrong password (no school enumeration).
      const user = tenant.schoolId() ? await authRepo.findUserByEmail(ctx.db, email) : null;
      if (!user || !user.passwordHash) {
        await burnVerify(password);
        throw errors.unauthenticated(BAD_CREDENTIALS);
      }
      if (user.lockedUntil && user.lockedUntil > new Date()) {
        await burnVerify(password);
        // Same message as bad credentials: no account-state enumeration.
        throw errors.unauthenticated(BAD_CREDENTIALS);
      }
      const ok = await verifyPassword(user.passwordHash, password);
      if (!ok || user.status !== 'active') {
        const failed = user.failedLogins + 1;
        const lock = failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null;
        await authRepo.recordFailure(ctx.db, user.id, lock ? 0 : failed, lock);
        throw errors.unauthenticated(BAD_CREDENTIALS);
      }
      return ctx.db.$transaction(async (tx) => {
        await authRepo.recordSuccess(tx, user.id);
        const familyId = uuidv7();
        const issued = await issue(tx, user, familyId, meta);
        await ctx.audit.record(
          tx,
          { ...meta, actorId: user.id, actorRole: issued.user.roles[0] ?? null },
          { action: 'auth.login', entity: 'session', entityId: familyId },
        );
        return issued;
      });
    },

    /**
     * Sends a sign-in code if the number belongs to a parent login. The answer is the same
     * either way (no enumeration); extra requests in the window are dropped silently.
     */
    async requestOtp(phone: string, meta: AuditRequestMeta) {
      if (!sms.enabled) {
        throw new AppError(
          'SERVICE_UNAVAILABLE',
          503,
          "Phone sign-in isn't set up yet. Ask the school office.",
        );
      }
      const user = await phoneUser(phone);
      if (user) {
        const recent = await authRepo.countChallengesSince(
          ctx.db,
          user.id,
          new Date(Date.now() - OTP_WINDOW_MS),
        );
        if (recent < OTP_PER_WINDOW) {
          const code = String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');
          const id = uuidv7();
          await ctx.db.$transaction((tx) =>
            authRepo.openChallenge(tx, {
              id,
              userId: user.id,
              codeHash: codeHash(id, code),
              expiresAt: new Date(Date.now() + OTP_TTL_MIN * 60_000),
              ip: meta.ip,
            }),
          );
          await sms.send(
            phone,
            `${code} is your EakPustak Gurukul sign-in code. It expires in ${OTP_TTL_MIN} minutes. Never share it.`,
          );
        }
      }
      return { ok: true as const, expiresIn: OTP_TTL_MIN * 60 };
    },

    async verifyOtp(phone: string, code: string, meta: AuditRequestMeta): Promise<Issued> {
      const user = await phoneUser(phone);
      const challenge = user ? await authRepo.liveChallenge(ctx.db, user.id) : null;
      if (!user || !challenge) throw errors.unauthenticated(BAD_CODE);
      const expected = Buffer.from(challenge.codeHash, 'hex');
      const given = Buffer.from(codeHash(challenge.id, code), 'hex');
      if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
        const attempts = challenge.attempts + 1;
        await authRepo.failChallenge(ctx.db, challenge.id, attempts, attempts >= OTP_TRIES);
        throw errors.unauthenticated(BAD_CODE);
      }
      return ctx.db.$transaction(async (tx) => {
        const used = await authRepo.consumeChallenge(tx, challenge.id);
        if (used.count !== 1) throw errors.unauthenticated(BAD_CODE);
        await authRepo.recordSuccess(tx, user.id);
        const familyId = uuidv7();
        const issued = await issue(tx, user, familyId, meta);
        await ctx.audit.record(
          tx,
          { ...meta, actorId: user.id, actorRole: issued.user.roles[0] ?? null },
          { action: 'auth.login', entity: 'session', entityId: familyId, after: { method: 'otp' } },
        );
        return issued;
      });
    },

    async refresh(token: string | undefined, meta: AuditRequestMeta): Promise<Issued> {
      if (!token) throw errors.unauthenticated();
      const session = await authRepo.findSessionByHash(ctx.db, hashRefreshToken(token));
      if (!session || session.revokedAt || session.expiresAt < new Date()) {
        throw errors.unauthenticated('Your session has ended. Sign in again.');
      }
      if (session.rotatedAt) {
        if (Date.now() - session.rotatedAt.getTime() < ROTATION_GRACE_MS) {
          throw errors.unauthenticated('Session was refreshed elsewhere.');
        }
        // Reuse of an old refresh token → assume theft, burn the whole family.
        await authRepo.revokeFamily(ctx.db, session.familyId);
        throw errors.unauthenticated('Your session has ended. Sign in again.');
      }
      const user = await authRepo.findUserById(ctx.db, session.userId);
      if (!user || user.status !== 'active') throw errors.unauthenticated();
      return ctx.db.$transaction(async (tx) => {
        const res = await authRepo.markRotated(tx, session.id);
        if (res.count !== 1) throw errors.unauthenticated('Session was refreshed elsewhere.');
        return issue(tx, user, session.familyId, meta);
      });
    },

    async logout(token: string | undefined, meta: AuditRequestMeta): Promise<void> {
      if (!token) return;
      const session = await authRepo.findSessionByHash(ctx.db, hashRefreshToken(token));
      if (!session) return;
      await ctx.db.$transaction(async (tx) => {
        await authRepo.revokeFamily(tx, session.familyId);
        await ctx.audit.record(
          tx,
          { ...meta, actorId: meta.actorId ?? session.userId },
          { action: 'auth.logout', entity: 'session', entityId: session.familyId },
        );
      });
    },

    async me(userId: string): Promise<AuthUser> {
      const user = await authRepo.findUserById(ctx.db, userId);
      if (!user) throw errors.notFound('User');
      return toAuthUser(user);
    },

    async updatePrefs(
      userId: string,
      prefs: { theme?: 'dark' | 'light' | 'system'; locale?: string },
      meta: AuditRequestMeta,
    ): Promise<AuthUser> {
      return ctx.db.$transaction(async (tx) => {
        const before = await authRepo.findPrefs(tx, userId);
        if (!before) throw new AppError('NOT_FOUND', 404, 'User not found.');
        await authRepo.updatePrefs(tx, userId, prefs);
        await ctx.audit.record(tx, meta, {
          action: 'user.prefs.update',
          entity: 'user',
          entityId: userId,
          before,
          after: prefs,
        });
        const user = await authRepo.findUserById(tx, userId);
        return toAuthUser(user!);
      });
    },

    /** The signed-in user changes their password. Other devices are signed out; this one stays. */
    async changePassword(
      userId: string,
      sessionId: string,
      body: { currentPassword: string; newPassword: string },
      meta: AuditRequestMeta,
    ): Promise<AuthUser> {
      const row = await authRepo.findPasswordHash(ctx.db, userId);
      if (!row?.passwordHash || !(await verifyPassword(row.passwordHash, body.currentPassword))) {
        throw new AppError('VALIDATION_ERROR', 400, 'Your current password is not right.', {
          errors: [{ path: 'currentPassword', message: 'Your current password is not right.' }],
        });
      }
      const hash = await hashPassword(body.newPassword);
      const family = await authRepo.findSessionFamily(ctx.db, sessionId);
      return ctx.db.$transaction(async (tx) => {
        await authRepo.setPassword(tx, userId, hash, false);
        await authRepo.revokeUserSessions(tx, userId, family?.familyId);
        await ctx.audit.record(tx, meta, {
          action: 'auth.password.change',
          entity: 'user',
          entityId: userId,
        });
        return toAuthUser((await authRepo.findUserById(tx, userId))!);
      });
    },
  };
}
