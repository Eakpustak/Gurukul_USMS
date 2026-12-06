import { jwtVerify, SignJWT } from 'jose';
import type {
  PlatformLoginResult,
  PlatformOperator,
  PlatformSchool,
  PlatformSchoolCreateSchema,
  PlatformSchoolUpdateSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { PlatformContext } from '../platform/context.js';
import type { Db } from '../platform/db/index.js';
import { AppError, errors } from '../platform/errors/index.js';
import { tenant } from '../platform/tenant.js';
import { provisionSchool } from '../provision.js';
import {
  accounts,
  burnVerify,
  hashPassword,
  temporaryPassword,
  verifyPassword,
} from '../modules/core-auth/index.js';
import { grantSchoolOwner } from '../modules/core-rbac/index.js';
import { setupProgress } from '../modules/core-settings/index.js';
import { platformRepo } from './repo/platform.repo.js';
import { newTotpSecret, totpUri, verifyTotp } from './totp.js';

/** Console sessions last a working day; there is no refresh token. */
export const PLATFORM_SESSION_HOURS = 8;
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
/** Sealed-secret binding for operator secrets (school ids bind school secrets). */
const AAD = 'platform';

const ISSUER = 'usms-api';
/** Own audiences: a console token is never a school token, nor the other way round. */
const AUD = 'usms-platform';
const AUD_TOTP = 'usms-platform-totp';

export interface OperatorPrincipal {
  operatorId: string;
  sessionId: string;
  mustChangePassword: boolean;
}

type Where = { ip: string | null };

/**
 * Platform console (ADR-025): operators sign in (password, plus an authenticator code when they
 * turned it on) and manage schools: list with counts, add with a first Super Admin, rename,
 * suspend. Never a school's data. Everything runs outside any school and is audited.
 */
export function platformService(ctx: PlatformContext) {
  const db = ctx.db;
  const key = new TextEncoder().encode(ctx.config.JWT_SECRET);
  const P = <T>(fn: () => Promise<T>) => tenant.platform(fn);
  const audit = (
    operatorId: string | null,
    action: string,
    w: Where,
    extra: { schoolId?: string | null; detail?: object } = {},
  ) =>
    platformRepo.audit(db, {
      operatorId,
      action,
      schoolId: extra.schoolId,
      detail: extra.detail as never,
      ip: w.ip,
    });

  const view = (o: {
    id: string;
    email: string;
    name: string;
    totpEnabled: boolean;
    mustChangePassword: boolean;
  }): PlatformOperator => ({
    id: o.id,
    email: o.email,
    name: o.name,
    totpEnabled: o.totpEnabled,
    mustChangePassword: o.mustChangePassword,
  });

  async function sign(aud: string, claims: Record<string, string>, ttlSec: number, sub: string) {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(sub)
      .setIssuer(ISSUER)
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime(`${ttlSec}s`)
      .sign(key);
  }
  async function read(token: string, aud: string) {
    try {
      const { payload } = await jwtVerify(token, key, {
        issuer: ISSUER,
        audience: aud,
        algorithms: ['HS256'],
      });
      return payload;
    } catch {
      return null;
    }
  }

  async function startSession(operatorId: string, w: Where) {
    const expiresAt = new Date(Date.now() + PLATFORM_SESSION_HOURS * 3600_000);
    const s = await platformRepo.createSession(db, operatorId, expiresAt, w.ip);
    const op = await platformRepo.updateOperator(db, operatorId, {
      failedLogins: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
    });
    await audit(operatorId, 'platform.signin', w);
    const token = await sign(AUD, { sid: s.id }, PLATFORM_SESSION_HOURS * 3600, operatorId);
    return { token, operator: view(op) };
  }

  const refused = () =>
    errors.unauthenticated(
      'That email and password don’t match, or the account is locked for a while.',
    );

  async function failed(o: { id: string; failedLogins: number }, w: Where) {
    const n = o.failedLogins + 1;
    await platformRepo.updateOperator(db, o.id, {
      failedLogins: n,
      lockedUntil: n >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
    });
    await audit(o.id, 'platform.signin.failed', w, { detail: { attempts: n } });
  }

  function assertOpen(o: { status: string; lockedUntil: Date | null }) {
    if (o.status !== 'active') throw refused();
    // Locked: same answer as a wrong password, so a lock doesn't confirm the email exists.
    if (o.lockedUntil && o.lockedUntil > new Date()) throw refused();
  }

  async function schoolsView(): Promise<PlatformSchool[]> {
    const [rows, counts] = await Promise.all([platformRepo.schools(db), platformRepo.counts(db)]);
    // Setup guide progress: each school's steps answered yes/no inside that school.
    const setup = new Map(
      await Promise.all(
        rows.map(
          async (s) => [s.id, await tenant.run(s.id, () => setupProgress(ctx, db))] as const,
        ),
      ),
    );
    return rows.map((s) => {
      const c = counts.get(s.id);
      return {
        id: s.id,
        slug: s.slug,
        name: s.name,
        status: s.status,
        createdAt: s.createdAt.toISOString(),
        students: c?.students ?? 0,
        staff: c?.staff ?? 0,
        logins: c?.logins ?? 0,
        modulesOn: c?.modulesOn ?? 0,
        lastSignInAt: c?.lastSignInAt?.toISOString() ?? null,
        setup: setup.get(s.id) ?? { done: 0, total: 0 },
      };
    });
  }

  return {
    /** Verifies a console token; null when missing, expired, revoked or the operator is off. */
    authenticate: (token: string) =>
      P(async (): Promise<OperatorPrincipal | null> => {
        const p = await read(token, AUD);
        if (!p || typeof p.sub !== 'string' || typeof p.sid !== 'string') return null;
        const s = await platformRepo.session(db, p.sid);
        if (!s || s.revokedAt || s.expiresAt < new Date() || s.operatorId !== p.sub) return null;
        const o = await platformRepo.operator(db, p.sub);
        if (!o || o.status !== 'active') return null;
        return { operatorId: o.id, sessionId: s.id, mustChangePassword: o.mustChangePassword };
      }),

    login: (email: string, password: string, w: Where) =>
      P(async (): Promise<PlatformLoginResult & { token?: string }> => {
        const o = await platformRepo.operatorByEmail(db, email);
        if (!o) {
          await burnVerify(password);
          throw refused();
        }
        assertOpen(o);
        if (!(await verifyPassword(o.passwordHash, password))) {
          await failed(o, w);
          throw refused();
        }
        if (o.totpEnabled) {
          const challenge = await sign(AUD_TOTP, {}, 300, o.id);
          return { status: 'totp', challenge };
        }
        const { token, operator } = await startSession(o.id, w);
        return { status: 'signed-in', operator, token };
      }),

    loginTotp: (challenge: string, code: string, w: Where) =>
      P(async () => {
        const p = await read(challenge, AUD_TOTP);
        if (!p || typeof p.sub !== 'string')
          throw errors.unauthenticated('That sign-in took too long. Start again.');
        const o = await platformRepo.operator(db, p.sub);
        if (!o || !o.totpEnabled || !o.totpSecret) throw refused();
        assertOpen(o);
        const step = verifyTotp(ctx.secrets.open(o.totpSecret, AAD), code, o.totpLastStep);
        if (step === null) {
          await failed(o, w);
          throw errors.unauthenticated('That code isn’t right. Check the app and try again.');
        }
        await platformRepo.updateOperator(db, o.id, { totpLastStep: step });
        return startSession(o.id, w);
      }),

    logout: (who: OperatorPrincipal, w: Where) =>
      P(async () => {
        await platformRepo.revokeSession(db, who.sessionId);
        await audit(who.operatorId, 'platform.signout', w);
      }),

    me: (who: OperatorPrincipal) =>
      P(async () => view((await platformRepo.operator(db, who.operatorId))!)),

    changePassword: (who: OperatorPrincipal, current: string, next: string, w: Where) =>
      P(async () => {
        const o = (await platformRepo.operator(db, who.operatorId))!;
        if (!(await verifyPassword(o.passwordHash, current)))
          throw new AppError('VALIDATION_ERROR', 400, 'Your current password isn’t right.', {
            errors: [{ path: 'current', message: 'Not your current password' }],
          });
        if (await verifyPassword(o.passwordHash, next))
          throw new AppError('VALIDATION_ERROR', 400, 'Choose a new password.', {
            errors: [{ path: 'next', message: 'Use a different password' }],
          });
        const op = await platformRepo.updateOperator(db, o.id, {
          passwordHash: await hashPassword(next),
          mustChangePassword: false,
        });
        // Other sessions end; this one goes on.
        await platformRepo.revokeOperatorSessions(db, o.id, who.sessionId);
        await audit(o.id, 'platform.password.change', w);
        return view(op);
      }),

    /** A new secret to add to the authenticator app; not in force until a code confirms it. */
    totpSetup: (who: OperatorPrincipal, w: Where) =>
      P(async () => {
        const o = (await platformRepo.operator(db, who.operatorId))!;
        if (o.totpEnabled)
          throw errors.conflict('The authenticator is already on. Turn it off first.');
        if (!ctx.secrets.available)
          throw errors.conflict(
            'SECRETS_KEY isn’t set on the server, so a secret can’t be stored.',
          );
        const secret = newTotpSecret();
        await platformRepo.updateOperator(db, o.id, {
          totpSecret: ctx.secrets.seal(secret, AAD),
          totpLastStep: null,
        });
        await audit(o.id, 'platform.totp.setup', w);
        return { secret, uri: totpUri(secret, o.email) };
      }),

    totpEnable: (who: OperatorPrincipal, code: string, w: Where) =>
      P(async () => {
        const o = (await platformRepo.operator(db, who.operatorId))!;
        if (o.totpEnabled) throw errors.conflict('The authenticator is already on.');
        if (!o.totpSecret) throw errors.conflict('Start the setup first.');
        const step = verifyTotp(ctx.secrets.open(o.totpSecret, AAD), code, null);
        if (step === null)
          throw new AppError('VALIDATION_ERROR', 400, 'That code isn’t right.', {
            errors: [{ path: 'code', message: 'Not the code the app shows now' }],
          });
        const op = await platformRepo.updateOperator(db, o.id, {
          totpEnabled: true,
          totpLastStep: step,
        });
        await audit(o.id, 'platform.totp.enable', w);
        return view(op);
      }),

    totpDisable: (who: OperatorPrincipal, password: string, w: Where) =>
      P(async () => {
        const o = (await platformRepo.operator(db, who.operatorId))!;
        if (!(await verifyPassword(o.passwordHash, password)))
          throw new AppError('VALIDATION_ERROR', 400, 'Your password isn’t right.', {
            errors: [{ path: 'password', message: 'Not your password' }],
          });
        const op = await platformRepo.updateOperator(db, o.id, {
          totpEnabled: false,
          totpSecret: null,
          totpLastStep: null,
        });
        await audit(o.id, 'platform.totp.disable', w);
        return view(op);
      }),

    schools: () =>
      P(async () => ({ data: await schoolsView(), baseDomain: ctx.config.BASE_DOMAIN ?? null })),

    createSchool: (
      who: OperatorPrincipal,
      body: z.output<typeof PlatformSchoolCreateSchema>,
      w: Where,
    ) =>
      P(async () => {
        if (await platformRepo.schoolBySlug(db, body.slug))
          throw new AppError('VALIDATION_ERROR', 400, 'That address is taken.', {
            errors: [{ path: 'slug', message: 'Another school uses this address' }],
          });
        const id = await provisionSchool(db, ctx.registry, { slug: body.slug, name: body.name });
        const admin = await tenant.run(id, () =>
          db.$transaction(async (tx) => {
            const login = await accounts.createLogin(tx, {
              name: body.adminName,
              email: body.adminEmail,
            });
            await grantSchoolOwner(tx, login.userId);
            await ctx.audit.record(
              tx,
              { actorId: null, actorRole: 'platform', ip: w.ip, ua: null, requestId: null },
              {
                action: 'school.owner.create',
                entity: 'user',
                entityId: login.userId,
                after: { email: body.adminEmail, by: 'platform' },
              },
            );
            return login;
          }),
        );
        await audit(who.operatorId, 'platform.school.create', w, {
          schoolId: id,
          detail: { slug: body.slug, name: body.name, adminEmail: body.adminEmail },
        });
        ctx.schools.invalidate();
        const school = (await schoolsView()).find((s) => s.id === id)!;
        return {
          school,
          admin: { email: body.adminEmail, temporaryPassword: admin.temporaryPassword },
        };
      }),

    updateSchool: (
      who: OperatorPrincipal,
      id: string,
      body: z.output<typeof PlatformSchoolUpdateSchema>,
      w: Where,
    ) =>
      P(async () => {
        const before = await platformRepo.school(db, id);
        if (!before) throw errors.notFound('School');
        const next = { name: body.name ?? before.name, status: body.status ?? before.status };
        if (next.name !== before.name || next.status !== before.status) {
          await platformRepo.updateSchool(db, id, next);
          const action =
            next.status !== before.status
              ? next.status === 'suspended'
                ? 'platform.school.suspend'
                : 'platform.school.reactivate'
              : 'platform.school.rename';
          await audit(who.operatorId, action, w, {
            schoolId: id,
            detail: {
              before: { name: before.name, status: before.status },
              after: next,
            },
          });
          ctx.schools.invalidate();
        }
        return (await schoolsView()).find((s) => s.id === id)!;
      }),

    auditTrail: (limit: number) =>
      P(async () => {
        const rows = await platformRepo.recentAudit(db, limit);
        const ops = new Map(
          (
            await platformRepo.operatorNames(db, [
              ...new Set(rows.flatMap((r) => (r.operatorId ? [r.operatorId] : []))),
            ])
          ).map((o) => [o.id, o.name]),
        );
        const schools = new Map((await platformRepo.schools(db)).map((s) => [s.id, s.name]));
        return {
          data: rows.map((r) => ({
            id: r.id,
            at: r.at.toISOString(),
            action: r.action,
            operator: r.operatorId ? (ops.get(r.operatorId) ?? null) : null,
            school: r.schoolId ? (schools.get(r.schoolId) ?? null) : null,
            detail: r.detail,
            ip: r.ip,
          })),
        };
      }),
  };
}

/** For the CLI: adds an operator, or gives an existing one a new temporary password. */
export function upsertOperator(db: Db, email: string, name: string) {
  return tenant.platform(async () => {
    const password = temporaryPassword();
    const hash = await hashPassword(password);
    const found = await platformRepo.operatorByEmail(db, email);
    const o = found
      ? await platformRepo.updateOperator(db, found.id, {
          passwordHash: hash,
          mustChangePassword: true,
          status: 'active',
          failedLogins: 0,
          lockedUntil: null,
        })
      : await platformRepo.createOperator(db, { email, name, passwordHash: hash });
    if (found) await platformRepo.revokeOperatorSessions(db, o.id);
    await platformRepo.audit(db, {
      operatorId: null,
      action: found ? 'platform.operator.reset' : 'platform.operator.create',
      detail: { email, by: 'cli' },
      ip: null,
    });
    return { email, temporaryPassword: password, created: !found };
  });
}
