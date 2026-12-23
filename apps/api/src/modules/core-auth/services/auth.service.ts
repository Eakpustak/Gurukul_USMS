import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { v7 as uuidv7 } from 'uuid';
import {
  OTP_LENGTH,
  OTP_TTL_MIN,
  PARENT_LANGUAGES,
  PARENT_LOGIN_METHODS,
  needsTwoStep,
  type AuthUser,
  type ParentLanguage,
  type ParentLoginMethod,
} from '@usms/shared';
import { AppError, errors } from '../../../platform/errors/index.js';
import type { AuditRequestMeta, PlatformContext, Tx } from '../../../platform/context.js';
import type { Jwt } from '../../../platform/auth/jwt.js';
import { authRepo } from '../repo/auth.repo.js';
import { tenant } from '../../../platform/tenant.js';
import { burnVerify, hashPassword, verifyPassword } from './password.js';
import { hashRefreshToken, newRefreshToken } from './tokens.js';
import type { Channel, Sender } from './senders/index.js';
import { maskEmail, maskPhone } from './senders/mask.js';
import { verifyGoogleCredential } from './google.js';
import { createTwoStep } from './two-step.js';
import { deviceName } from './device-name.js';

export const REFRESH_COOKIE = 'usms_rt';
/** A random value per browser, only to notice a new one. It signs nobody in. */
export const DEVICE_COOKIE = 'usms_dv';
export const DEVICE_DAYS = 400;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
/** Two tabs refreshing at once: the loser gets a 401 but the family isn't burned. */
const ROTATION_GRACE_MS = 10_000;

const BAD_CREDENTIALS = 'Email or password is incorrect.';
const BAD_GOOGLE =
  'No login at this school uses that Google account. Sign in another way, or ask the school office.';

/* Parent phone sign-in (SECURITY.md §2): 6 digits, 5 min, 3 tries; 3 codes per 15 min. */
const OTP_TRIES = 3;
const OTP_PER_WINDOW = 3;
const OTP_WINDOW_MS = 15 * 60_000;
const BAD_CODE = 'That code is wrong or has expired. Ask for a new one.';
/** Code sign-in is for portal roles; staff sign in with email + password (or Google). */
const CODE_ROLES = new Set(['parent']);
const PORTAL_ROLES = new Set(['parent', 'student']);
const DEFAULT_PARENT_METHODS: ParentLoginMethod[] = ['phone_otp'];

/** Where a code goes: a mobile number or an email address. */
export type OtpTarget = { phone?: string; email?: string };
const channelOf = (t: OtpTarget): Channel => (t.phone ? 'sms' : 'email');
const methodOf = (c: Channel): ParentLoginMethod => (c === 'sms' ? 'phone_otp' : 'email_otp');

type UserWithRoles = NonNullable<Awaited<ReturnType<typeof authRepo.findUserById>>>;

export function toAuthUser(u: UserWithRoles): AuthUser {
  const required = needsTwoStep(u.roles.map((r) => r.role.key));
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    roles: u.roles.map((r) => r.role.key),
    theme: u.theme,
    locale: u.locale,
    mustChangePassword: u.mustChangePassword,
    twoStep: {
      enabled: u.totpEnabled,
      required,
      dueAt: required && !u.totpEnabled ? (u.twoStepDueAt?.toISOString() ?? null) : null,
    },
  };
}

export interface Issued {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: AuthUser;
}

/** The password or Google was right; a code from the authenticator app is still needed. */
export interface NeedsCode {
  challenge: string;
}

/** Where a session lives: a browser cookie or the phone app (ADR-030). Never interchangeable. */
export type SessionClient = 'web' | 'android';

/** Password sign-in: an email, or (parents) the mobile number on their login. */
export type LoginId = { email?: string; phone?: string };

export function createAuthService(
  ctx: PlatformContext,
  jwt: Jwt,
  senders: Record<Channel, Sender>,
  opts: {
    googleClientId?: string | null | (() => string | null);
    log?: Pick<FastifyBaseLogger, 'error'>;
  } = {},
) {
  const googleId = (): string | null =>
    (typeof opts.googleClientId === 'function' ? opts.googleClientId() : opts.googleClientId) ||
    null;
  const log = opts.log ?? { error: () => undefined };
  const twoStep = createTwoStep(ctx);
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

  /** The school's parent app languages besides English, so parents can choose one before signing in. */
  async function parentLanguages(): Promise<ParentLanguage[]> {
    const id = tenant.schoolId();
    if (!id) return [];
    const school = await ctx.schools.byId(id);
    return ((school?.parentLanguages ?? []) as string[]).filter((l): l is ParentLanguage =>
      (PARENT_LANGUAGES as readonly string[]).includes(l),
    );
  }

  /** Google sign-in is on when the deployment has a client ID and the school switched it on. */
  async function googleOn(): Promise<boolean> {
    await ctx.services.refresh();
    if (!googleId() || !tenant.schoolId()) return false;
    return (await authRepo.getSettings(ctx.db))?.googleEnabled ?? false;
  }

  const portalOnly = (user: UserWithRoles) =>
    user.roles.length > 0 && user.roles.every((r) => PORTAL_ROLES.has(r.role.key));

  /** Ends the sign-in: new session family, last-login stamp, audit. */
  function startSession(
    user: UserWithRoles,
    method: string | null,
    meta: AuditRequestMeta,
    client: SessionClient,
    extra?: (tx: Parameters<Parameters<typeof ctx.db.$transaction>[0]>[0]) => Promise<unknown>,
  ) {
    return ctx.db.$transaction(async (tx) => {
      await extra?.(tx);
      await authRepo.recordSuccess(tx, user.id);
      const familyId = uuidv7();
      const issued = await issue(tx, user, familyId, meta, client);
      await ctx.audit.record(
        tx,
        { ...meta, actorId: user.id, actorRole: issued.user.roles[0] ?? null },
        {
          action: 'auth.login',
          entity: 'session',
          entityId: familyId,
          ...(method || client !== 'web'
            ? {
                after: { ...(method ? { method } : {}), ...(client !== 'web' ? { client } : {}) },
              }
            : {}),
        },
      );
      return issued;
    });
  }

  /** Password or Google was right: asks for a code if they use one, else signs them in. */
  async function firstStepDone(
    user: UserWithRoles,
    method: string | null,
    meta: AuditRequestMeta,
    client: SessionClient,
  ): Promise<Issued | NeedsCode> {
    if (user.totpEnabled)
      return {
        challenge: await jwt.signChallenge({ sub: user.id, sch: user.schoolId, method }),
      };
    return finish(user, method, meta, client);
  }

  /** A temporary password that was never used is retired once they sign in with Google. */
  const finish = (
    user: UserWithRoles,
    method: string | null,
    meta: AuditRequestMeta,
    client: SessionClient,
  ) =>
    startSession(user, method, meta, client, async (tx) => {
      if (method === 'google' && user.mustChangePassword) {
        await authRepo.dropTemporaryPassword(tx, user.id);
        user.mustChangePassword = false;
      }
    });

  /** One more miss; the fifth locks the account for a while and is put on record. */
  async function missed(user: UserWithRoles, meta: AuditRequestMeta) {
    const failed = user.failedLogins + 1;
    const lock = failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null;
    await ctx.db.$transaction(async (tx) => {
      await authRepo.recordFailure(tx, user.id, lock ? 0 : failed, lock);
      if (lock)
        await ctx.audit.record(tx, meta, {
          action: 'auth.locked',
          entity: 'user',
          entityId: user.id,
          after: { staff: user.status === 'active' && !portalOnly(user) },
        });
    });
  }

  /** Super Admin view of the school's sign-in choices. */
  async function signInSettings() {
    await ctx.services.refresh();
    const row = tenant.schoolId() ? await authRepo.getSettings(ctx.db) : null;
    return {
      parentMethods: await parentMethods(),
      google: row?.googleEnabled ?? false,
      googleAvailable: Boolean(googleId()),
    };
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
    await ctx.services.refresh();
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
    client: SessionClient,
    /** The app makes its next token itself, so a lost answer can be asked for again. */
    nextToken?: string,
  ): Promise<Issued> {
    await twoStep.startGrace(
      tx,
      user,
      user.roles.map((r) => r.role.key),
    );
    const { token, hash } = nextToken
      ? { token: nextToken, hash: hashRefreshToken(nextToken) }
      : newRefreshToken();
    const expiresAt = new Date(Date.now() + refreshTtlMs);
    const session = await authRepo.createSession(tx, {
      userId: user.id,
      familyId,
      refreshHash: hash,
      ip: meta.ip ?? undefined,
      userAgent: meta.ua ?? undefined,
      client,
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
    async login(
      id: LoginId,
      password: string,
      meta: AuditRequestMeta,
      client: SessionClient = 'web',
    ): Promise<Issued | NeedsCode> {
      // Unknown school → same answer as a wrong password (no school enumeration).
      const found = !tenant.schoolId()
        ? null
        : id.phone
          ? await authRepo.findUserByPhone(ctx.db, id.phone)
          : await authRepo.findUserByEmail(ctx.db, id.email!);
      // A mobile number signs in parents only; staff use their email.
      const user = found && (!id.phone || portalOnly(found)) ? found : null;
      if (!user || !user.passwordHash) {
        await burnVerify(password);
        throw errors.unauthenticated(BAD_CREDENTIALS);
      }
      // Parents may use a password only where the school allows it (else: same answer).
      if (portalOnly(user) && !(await parentMethods()).includes('email_password')) {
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
        await missed(user, meta);
        throw errors.unauthenticated(BAD_CREDENTIALS);
      }
      return firstStepDone(user, id.phone ? 'phone_password' : null, meta, client);
    },

    /** The second step: a code from the app or a recovery code (ADR-027). Misses lock too. */
    async loginTwoStep(
      challenge: string,
      code: string,
      meta: AuditRequestMeta,
      client: SessionClient = 'web',
    ): Promise<Issued> {
      const c = await jwt.verifyChallenge(challenge);
      if (!c || c.sch !== tenant.schoolId())
        throw errors.unauthenticated('That sign-in took too long. Start again.');
      const user = await authRepo.findUserById(ctx.db, c.sub);
      if (
        !user ||
        user.status !== 'active' ||
        !user.totpEnabled ||
        (user.lockedUntil && user.lockedUntil > new Date())
      )
        throw errors.unauthenticated('Sign in again from the start.');
      const how = await ctx.db.$transaction((tx) => twoStep.use(tx, user, code));
      if (!how) {
        await missed(user, meta);
        throw errors.unauthenticated('That code isn’t right. Check the app and try again.');
      }
      return finish(user, c.method ?? (how === 'recovery' ? 'recovery_code' : null), meta, client);
    },

    twoStep,

    /**
     * "Sign in with Google": the token's verified email must be an active login in this school
     * (staff or parent). Google never creates logins; the office still does. A temporary password
     * that was never used is retired, since the person now signs in with Google.
     */
    async googleLogin(
      credential: string,
      meta: AuditRequestMeta,
      client: SessionClient = 'web',
    ): Promise<Issued | NeedsCode> {
      if (!(await googleOn())) {
        throw new AppError('SERVICE_UNAVAILABLE', 503, 'Google sign-in is off for this school.');
      }
      const identity = await verifyGoogleCredential(credential, googleId()!);
      if (!identity) throw errors.unauthenticated('Google sign-in didn’t go through. Try again.');
      const user = await authRepo.findUserByEmail(ctx.db, identity.email);
      if (!user || user.status !== 'active') throw errors.unauthenticated(BAD_GOOGLE);
      return firstStepDone(user, 'google', meta, client);
    },

    parentMethods,

    /** Public: what the sign-in page shows. */
    async methods() {
      return {
        parent: await parentMethods(),
        google: (await googleOn()) ? { clientId: googleId()! } : null,
        languages: await parentLanguages(),
      };
    },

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
          const to = (target.phone ?? target.email)!;
          // A provider failure must not answer differently from "not registered" (enumeration):
          // it is logged, and the parent can ask for a new code.
          await senders[channel]
            .send(
              to,
              `${code} is your EakPustak Gurukul sign-in code. It expires in ${OTP_TTL_MIN} minutes. Never share it.`,
            )
            .catch((err: Error) =>
              log.error(
                { to: target.phone ? maskPhone(to) : maskEmail(to), err: err.message },
                'sign-in code not sent',
              ),
            );
        }
      }
      return { ok: true as const, expiresIn: OTP_TTL_MIN * 60 };
    },

    async verifyOtp(
      target: OtpTarget,
      code: string,
      meta: AuditRequestMeta,
      client: SessionClient = 'web',
    ): Promise<Issued | NeedsCode> {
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
      const consume = async (tx: Tx) => {
        const used = await authRepo.consumeChallenge(tx, challenge.id);
        if (used.count !== 1) throw errors.unauthenticated(BAD_CODE);
      };
      // Someone who is staff too may use an authenticator app: a texted code never skips it.
      if (user.totpEnabled) {
        await ctx.db.$transaction(consume);
        return firstStepDone(user, methodOf(channel), meta, client);
      }
      return startSession(user, methodOf(channel), meta, client, consume);
    },

    signInSettings,

    /** Super Admin: which ways parents may sign in, and whether Google is on (staff + parents). */
    async setSignIn(
      input: { parentMethods: ParentLoginMethod[]; google?: boolean },
      meta: AuditRequestMeta,
    ) {
      const before = await signInSettings();
      const google = input.google ?? before.google;
      if (google && !googleId() && !before.google) {
        throw new AppError(
          'SERVICE_UNAVAILABLE',
          503,
          'Google sign-in isn’t set up on this server yet (GOOGLE_CLIENT_ID).',
        );
      }
      await ctx.db.$transaction(async (tx) => {
        await authRepo.saveSettings(
          tx,
          { parentMethods: input.parentMethods, googleEnabled: google },
          meta.actorId,
        );
        await ctx.audit.record(tx, meta, {
          action: 'auth.sign-in.update',
          entity: 'auth_settings',
          entityId: null,
          before: { parentMethods: before.parentMethods, google: before.google },
          after: { parentMethods: input.parentMethods, google },
        });
      });
      return signInSettings();
    },

    /**
     * Swaps a refresh token for the next one. The app sends `nextToken`, which it made and stored
     * first: repeating the same pair after a lost answer returns the session already made from it.
     * Whoever can name that successor already holds it, so reuse detection stays as strict.
     */
    async refresh(
      token: string | undefined,
      meta: AuditRequestMeta,
      client: SessionClient = 'web',
      nextToken?: string,
    ): Promise<Issued> {
      if (!token) throw errors.unauthenticated();
      const session = await authRepo.findSessionByHash(ctx.db, hashRefreshToken(token));
      if (
        !session ||
        session.client !== client ||
        session.schoolId !== tenant.schoolId() ||
        session.revokedAt ||
        session.expiresAt < new Date()
      ) {
        throw errors.unauthenticated('Your session has ended. Sign in again.');
      }
      const next = nextToken
        ? await authRepo.findSessionByHash(ctx.db, hashRefreshToken(nextToken))
        : null;
      if (session.rotatedAt) {
        if (
          next &&
          next.familyId === session.familyId &&
          !next.rotatedAt &&
          !next.revokedAt &&
          next.expiresAt > new Date()
        ) {
          const user = await authRepo.findUserById(ctx.db, next.userId);
          if (!user || user.status !== 'active') throw errors.unauthenticated();
          return {
            accessToken: await jwt.sign({ sub: user.id, sid: next.id, sch: user.schoolId }),
            refreshToken: nextToken!,
            refreshExpiresAt: next.expiresAt,
            user: toAuthUser(user),
          };
        }
        if (Date.now() - session.rotatedAt.getTime() < ROTATION_GRACE_MS) {
          throw errors.unauthenticated('Session was refreshed elsewhere.');
        }
        // Reuse of an old refresh token → assume theft, burn the whole family.
        await authRepo.revokeFamily(ctx.db, session.familyId);
        throw errors.unauthenticated('Your session has ended. Sign in again.');
      }
      if (next) throw errors.unauthenticated();
      const user = await authRepo.findUserById(ctx.db, session.userId);
      if (!user || user.status !== 'active') throw errors.unauthenticated();
      return ctx.db.$transaction(async (tx) => {
        const res = await authRepo.markRotated(tx, session.id);
        if (res.count !== 1) throw errors.unauthenticated('Session was refreshed elsewhere.');
        return issue(tx, user, session.familyId, meta, client, nextToken);
      });
    },

    /**
     * Remembers the browser someone signed in from and tells them when it's a new one. Their very
     * first is only remembered. Returns the browser's token for its cookie.
     */
    async rememberDevice(
      userId: string,
      token: string | undefined,
      meta: AuditRequestMeta,
    ): Promise<string> {
      const value = token && token.length <= 100 ? token : newRefreshToken().token;
      const hash = hashRefreshToken(value);
      const now = Date.now();
      await ctx.db.$transaction(async (tx) => {
        const known = await authRepo.findDevice(tx, userId, hash);
        const others = known ? 0 : await authRepo.countDevices(tx, userId);
        await authRepo.saveDevice(tx, userId, hash, new Date(now - DEVICE_DAYS * 86_400_000));
        if (known || !others) return;
        // core.audit tells the person (alerts.ts).
        await ctx.audit.record(
          tx,
          { ...meta, actorId: userId },
          {
            action: 'auth.new-device',
            entity: 'user',
            entityId: userId,
            after: { device: deviceName(meta.ua) },
          },
        );
      });
      return value;
    },

    async logout(
      token: string | undefined,
      meta: AuditRequestMeta,
      client: SessionClient = 'web',
    ): Promise<void> {
      if (!token) return;
      const session = await authRepo.findSessionByHash(ctx.db, hashRefreshToken(token));
      if (!session || session.client !== client) return;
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
export type AuthService = ReturnType<typeof createAuthService>;
