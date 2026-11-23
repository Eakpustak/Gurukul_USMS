import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import {
  OTP_LENGTH,
  OTP_TTL_MIN,
  PARENT_LOGIN_METHODS,
  type AuthUser,
  type ParentLoginMethod,
} from '@usms/shared';
import { AppError, errors } from '../../../platform/errors/index.js';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import type { Jwt } from '../../../platform/auth/jwt.js';
import { authRepo } from '../repo/auth.repo.js';
import { tenant } from '../../../platform/tenant.js';
import { burnVerify, hashPassword, verifyPassword } from './password.js';
import { hashRefreshToken, newRefreshToken } from './tokens.js';
import type { Channel, Sender } from './sms.js';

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
/** Code sign-in is for portal roles; staff sign in with email + password. */
const CODE_ROLES = new Set(['parent']);
const PORTAL_ROLES = new Set(['parent', 'student']);
const DEFAULT_PARENT_METHODS: ParentLoginMethod[] = ['phone_otp'];

/** Where a code goes: a mobile number or an email address. */
export type OtpTarget = { phone?: string; email?: string };
const channelOf = (t: OtpTarget): Channel => (t.phone ? 'sms' : 'email');
const methodOf = (c: Channel): ParentLoginMethod => (c === 'sms' ? 'phone_otp' : 'email_otp');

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

export function createAuthService(
  ctx: PlatformContext,
  jwt: Jwt,
  senders: Record<Channel, Sender>,
) {
  const refreshTtlMs = ctx.config.REFRESH_TOKEN_TTL_DAYS * 86_400_000;
  /** Keyed by the challenge id, so equal codes never share a hash. */
  const codeHash = (challengeId: string, code: string) =>
    createHmac('sha256', ctx.config.JWT_SECRET).update(`${challengeId}:${code}`).digest('hex');

  /** How parents may sign in at the request's school (defaults when never set). */
  async function parentMethods(): Promise<ParentLoginMethod[]> {
    if (!tenant.schoolId()) return [];
    const row = await authRepo.getSettings(ctx.db);
    const saved = (row?.parentMethods ?? DEFAULT_PARENT_METHODS) as ParentLoginMethod[];
    return PARENT_LOGIN_METHODS.filter((m) => saved.includes(m));
  }

  /** The active parent login with this phone / email in the request's school, or null. */
  async function codeUser(t: OtpTarget) {
    if (!tenant.schoolId()) return null;
    const user = t.phone
      ? await authRepo.findUserByPhone(ctx.db, t.phone)
      : await authRepo.findUserByEmail(ctx.db, t.email!);
    if (!user || user.status !== 'active') return null;
    return user.roles.some((r) => CODE_ROLES.has(r.role.key)) ? user : null;
  }

  /** Refuses a channel the school switched off or the deployment can't deliver. */
  async function assertChannel(c: Channel) {
    if (!(await parentMethods()).includes(methodOf(c))) {
      throw new AppError(
        'SERVICE_UNAVAILABLE',
        503,
        c === 'sms'
          ? 'Sign-in with a mobile number is off for this school.'
          : 'Sign-in with an email code is off for this school.',
      );
    }
    if (!senders[c].enabled) {
      throw new AppError(
        'SERVICE_UNAVAILABLE',
        503,
        c === 'sms'
          ? "Text messages aren't set up yet. Ask the school office."
          : "Email isn't set up yet. Ask the school office.",
      );
    }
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
      // Parents may use a password only where the school allows it (else: same answer).
      const portalOnly =
        user.roles.length > 0 && user.roles.every((r) => PORTAL_ROLES.has(r.role.key));
      if (portalOnly && !(await parentMethods()).includes('email_password')) {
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

    parentMethods,

    /**
     * Sends a sign-in code if the phone / email belongs to a parent login. The answer is the same
     * either way (no enumeration); extra requests in the window are dropped silently.
     */
    async requestOtp(target: OtpTarget, meta: AuditRequestMeta) {
      const channel = channelOf(target);
      await assertChannel(channel);
      const user = await codeUser(target);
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
              channel,
              codeHash: codeHash(id, code),
              expiresAt: new Date(Date.now() + OTP_TTL_MIN * 60_000),
              ip: meta.ip,
            }),
          );
          await senders[channel].send(
            (target.phone ?? target.email)!,
            `${code} is your EakPustak Gurukul sign-in code. It expires in ${OTP_TTL_MIN} minutes. Never share it.`,
          );
        }
      }
      return { ok: true as const, expiresIn: OTP_TTL_MIN * 60 };
    },

    async verifyOtp(target: OtpTarget, code: string, meta: AuditRequestMeta): Promise<Issued> {
      const channel = channelOf(target);
      await assertChannel(channel);
      const user = await codeUser(target);
      const challenge = user ? await authRepo.liveChallenge(ctx.db, user.id, channel) : null;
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
          {
            action: 'auth.login',
            entity: 'session',
            entityId: familyId,
            after: { method: methodOf(channel) },
          },
        );
        return issued;
      });
    },

    /** Super Admin: which sign-in methods parents may use in this school. */
    async setParentMethods(methods: ParentLoginMethod[], meta: AuditRequestMeta) {
      const before = await parentMethods();
      await ctx.db.$transaction(async (tx) => {
        await authRepo.saveSettings(tx, methods, meta.actorId);
        await ctx.audit.record(tx, meta, {
          action: 'auth.sign-in.update',
          entity: 'auth_settings',
          entityId: null,
          before: { parentMethods: before },
          after: { parentMethods: methods },
        });
      });
      return { parentMethods: methods };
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
