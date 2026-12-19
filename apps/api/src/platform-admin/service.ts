import { jwtVerify, SignJWT } from 'jose';
import type { FastifyBaseLogger } from 'fastify';
import {
  FirebaseKeySchema,
  SERVICE_KINDS,
  SERVICE_SCHEMAS,
  type ParentLanguage,
  type ServiceKind,
} from '@usms/shared';
import type {
  PlatformLoginResult,
  PlatformOperator,
  PlatformSchool,
  PlatformSchoolCreateSchema,
  PlatformAppVersionOut,
  PlatformAppVersionPutSchema,
  PlatformSchoolUpdateSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { PlatformContext } from '../platform/context.js';
import type { Db, Prisma } from '../platform/db/index.js';
import { Services } from '../platform/services.js';
import { AppError, errors } from '../platform/errors/index.js';
import { coloursOf, lightShadeOf } from '../platform/schools.js';
import { tenant } from '../platform/tenant.js';
import { provisionSchool } from '../provision.js';
import {
  accounts,
  burnVerify,
  hashPassword,
  sendTestMessage,
  temporaryPassword,
  verifyPassword,
  createTwoStep,
} from '../modules/core-auth/index.js';
import { grantSchoolOwner, schoolOwners } from '../modules/core-rbac/index.js';
import { checkFirebase, firebaseAccount } from '../modules/core-notifications/index.js';
import { setupProgress } from '../modules/core-settings/index.js';
import { billingService } from './billing.js';
import { platformRepo } from './repo/platform.repo.js';
import { newTotpSecret, totpUri, verifyTotp } from '../platform/auth/totp.js';

/** Console sessions last a working day; there is no refresh token. */
export const PLATFORM_SESSION_HOURS = 8;
const MAX_FAILS = 5;
/** A deleted school can be restored for this long, then it is erased (ADR-025). */
export const DELETE_GRACE_DAYS = 30;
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
 * The key file from Firebase: which project it is for becomes the settings, the private key alone
 * becomes the secret. Without a new file the stored one stays.
 */
function firebaseKey(
  file: string | undefined,
  stored: { settings: unknown; secret: string | null } | undefined,
): { settings: Record<string, unknown>; secret?: string } {
  if (!file && stored?.secret) return { settings: stored.settings as Record<string, unknown> };
  let json: unknown;
  try {
    json = JSON.parse(file ?? '');
  } catch {
    json = null;
  }
  const key = FirebaseKeySchema.safeParse(json);
  if (!key.success)
    throw new AppError('VALIDATION_ERROR', 400, 'That isn’t a Firebase key file.', {
      errors: [{ path: 'secret', message: 'Paste the whole service account file (JSON)' }],
    });
  const { project_id: projectId, client_email: clientEmail, private_key: secret } = key.data;
  return { settings: { projectId, clientEmail }, secret };
}

/**
 * Platform console (ADR-025): operators sign in (password, plus an authenticator code when they
 * turned it on) and manage schools: list with counts, add with a first Super Admin, rename,
 * suspend. Never a school's data. Everything runs outside any school and is audited.
 */
export function platformService(ctx: PlatformContext) {
  const db = ctx.db;
  const key = new TextEncoder().encode(ctx.config.JWT_SECRET);
  const P = <T>(fn: () => Promise<T>) => tenant.platform(fn);
  const billing = billingService(ctx);
  const twoStep = createTwoStep(ctx);
  const appVersion = async (): Promise<PlatformAppVersionOut> => {
    const v = await platformRepo.appVersion(db, 'android');
    return {
      android: v && {
        latest: v.latest,
        minimum: v.minimum,
        storeUrl: v.storeUrl,
        updatedAt: v.updatedAt.toISOString(),
      },
    };
  };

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
    const [rows, counts, plans] = await Promise.all([
      platformRepo.schools(db),
      platformRepo.counts(db),
      billing.summaries(),
    ]);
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
        deleteAfter: s.deleteAfter?.toISOString() ?? null,
        parentLanguages: s.parentLanguages as ParentLanguage[],
        colours: coloursOf(s.colours),
        lightShade: lightShadeOf(s.lightShade),
        plan: plans.get(s.id) ?? null,
      };
    });
  }

  async function svcView(kind: ServiceKind, schoolId: string | null) {
    const rows = await platformRepo.services(db, schoolId);
    const r = rows.find((x) => x.kind === kind);
    return r
      ? {
          settings: r.settings as Record<string, unknown>,
          hasSecret: Boolean(r.secret),
          updatedAt: r.updatedAt.toISOString(),
        }
      : null;
  }

  /**
   * The operator proves it's them again before a step that can't be undone or that opens a
   * school's account: their password, and the authenticator code when it's on.
   */
  async function confirmOperator(
    who: OperatorPrincipal,
    body: { password: string; code?: string },
  ) {
    const op = (await platformRepo.operator(db, who.operatorId))!;
    if (!(await verifyPassword(op.passwordHash, body.password)))
      throw new AppError('VALIDATION_ERROR', 400, 'Your password isn’t right.', {
        errors: [{ path: 'password', message: 'Not your password' }],
      });
    if (op.totpEnabled && op.totpSecret) {
      const step = verifyTotp(
        ctx.secrets.open(op.totpSecret, AAD),
        body.code ?? '',
        op.totpLastStep,
      );
      if (step === null)
        throw new AppError('VALIDATION_ERROR', 400, 'Enter the code from your authenticator app.', {
          errors: [{ path: 'code', message: 'Not the code the app shows now' }],
        });
      await platformRepo.updateOperator(db, op.id, { totpLastStep: step });
    }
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
        return { secret, uri: totpUri(secret, o.email, 'EakPustak Platform') };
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
        if (before.deleteAfter && body.status === 'active')
          throw errors.conflict('This school is being deleted. Restore it first.');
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
        if (body.parentLanguages) {
          const after = [...body.parentLanguages].sort();
          const was = [...before.parentLanguages].sort();
          if (after.join() !== was.join()) {
            await platformRepo.updateSchool(db, id, { parentLanguages: after });
            await audit(who.operatorId, 'platform.school.languages', w, {
              schoolId: id,
              detail: { before: was, after },
            });
            ctx.schools.invalidate();
          }
        }
        if (body.colours !== undefined) {
          const c = body.colours;
          const after = c ? [c.primary, c.secondary, c.tertiary] : [];
          if (after.join() !== before.colours.join()) {
            await platformRepo.updateSchool(db, id, { colours: after });
            await audit(who.operatorId, 'platform.school.colours', w, {
              schoolId: id,
              detail: { before: before.colours, after },
            });
            ctx.schools.invalidate();
          }
        }
        if (body.lightShade && body.lightShade !== before.lightShade) {
          await platformRepo.updateSchool(db, id, { lightShade: body.lightShade });
          await audit(who.operatorId, 'platform.school.light', w, {
            schoolId: id,
            detail: { before: before.lightShade, after: body.lightShade },
          });
          ctx.schools.invalidate();
        }
        return (await schoolsView()).find((s) => s.id === id)!;
      }),

    appVersion: () => P(appVersion),
    setAppVersion: (
      who: OperatorPrincipal,
      body: z.output<typeof PlatformAppVersionPutSchema>,
      w: Where,
    ) =>
      P(async () => {
        const { android: before } = await appVersion();
        await platformRepo.saveAppVersion(db, 'android', { ...body, updatedBy: who.operatorId });
        await audit(who.operatorId, 'platform.app-version', w, {
          detail: {
            before: before && { latest: before.latest, minimum: before.minimum },
            after: { latest: body.latest, minimum: body.minimum },
          },
        });
        return appVersion();
      }),

    /** Each service: the platform default, the school's own (when asked), and what's in use. */
    services: (schoolId: string | undefined) =>
      P(async () => {
        if (schoolId && !(await platformRepo.school(db, schoolId))) throw errors.notFound('School');
        const [platform, own] = await Promise.all([
          platformRepo.services(db, null),
          schoolId ? platformRepo.services(db, schoolId) : Promise.resolve([]),
        ]);
        const row = (r: (typeof platform)[number] | undefined) =>
          r
            ? {
                settings: r.settings as Record<string, unknown>,
                hasSecret: Boolean(r.secret),
                updatedAt: r.updatedAt.toISOString(),
              }
            : null;
        const envOn: Record<ServiceKind, boolean> = {
          email: ctx.config.emailDriver !== 'none',
          sms: ctx.config.smsDriver !== 'none',
          google: Boolean(ctx.config.GOOGLE_CLIENT_ID),
          push: false,
        };
        return {
          // One app, one Firebase project: no school has its own.
          data: SERVICE_KINDS.filter((k) => k !== 'push' || !schoolId).map((kind) => {
            const p = platform.find((r) => r.kind === kind);
            const o = own.find((r) => r.kind === kind);
            return {
              kind,
              platform: row(p),
              school: row(o),
              inUse: o
                ? ('school' as const)
                : p
                  ? ('platform' as const)
                  : envOn[kind]
                    ? ('env' as const)
                    : ('off' as const),
            };
          }),
        };
      }),

    saveService: (
      who: OperatorPrincipal,
      kind: ServiceKind,
      body: { schoolId?: string; settings: Record<string, unknown>; secret?: string },
      w: Where,
    ) =>
      P(async () => {
        const schoolId = body.schoolId ?? null;
        if (schoolId && !(await platformRepo.school(db, schoolId))) throw errors.notFound('School');
        if (kind === 'push' && schoolId)
          throw errors.conflict('Phone notifications are set up once, for every school.');
        const existing = (await platformRepo.services(db, schoolId)).find((r) => r.kind === kind);
        if (kind === 'push') body = { ...body, ...firebaseKey(body.secret, existing) };
        const parsed = SERVICE_SCHEMAS[kind].safeParse(body.settings);
        if (!parsed.success)
          throw new AppError('VALIDATION_ERROR', 400, 'Check the highlighted fields.', {
            errors: parsed.error.issues.map((i) => ({
              path: ['settings', ...i.path].join('.'),
              message: i.message,
            })),
          });
        const needsSecret = kind !== 'google';
        if (needsSecret && body.secret === undefined && !existing?.secret && kind === 'email')
          throw new AppError('VALIDATION_ERROR', 400, 'Enter the SMTP password.', {
            errors: [{ path: 'secret', message: 'Enter the password' }],
          });
        let secret: string | null | undefined;
        if (!needsSecret) secret = null;
        else if (body.secret === undefined) secret = undefined;
        else if (body.secret === '') secret = null;
        else {
          if (!ctx.secrets.available)
            throw errors.conflict(
              'SECRETS_KEY isn’t set on the server, so a password can’t be stored.',
            );
          secret = Services.seal(ctx.secrets, body.secret);
        }
        await platformRepo.saveService(db, schoolId, kind, {
          settings: parsed.data as Prisma.InputJsonValue,
          ...(secret !== undefined ? { secret } : {}),
          updatedBy: who.operatorId,
        });
        // Settings in the trail, never the secret.
        await audit(who.operatorId, 'platform.service.save', w, {
          schoolId,
          detail: { kind, settings: parsed.data, secretChanged: secret !== undefined },
        });
        await ctx.services.reload();
        return svcView(kind, schoolId);
      }),

    removeService: (
      who: OperatorPrincipal,
      kind: ServiceKind,
      schoolId: string | undefined,
      w: Where,
    ) =>
      P(async () => {
        const n = await platformRepo.removeService(db, schoolId ?? null, kind);
        if (!n.count) throw errors.notFound('Service setup');
        await audit(who.operatorId, 'platform.service.remove', w, {
          schoolId: schoolId ?? null,
          detail: { kind },
        });
        await ctx.services.reload();
        return svcView(kind, schoolId ?? null);
      }),

    testService: (
      who: OperatorPrincipal,
      kind: 'email' | 'sms' | 'push',
      body: { schoolId?: string; to?: string },
      log: FastifyBaseLogger,
      w: Where,
    ) =>
      P(async () => {
        await ctx.services.reload();
        const cfg = ctx.services.get(kind, body.schoolId ?? null);
        try {
          if (kind === 'push') {
            const account = firebaseAccount(cfg);
            if (!account) throw new Error('add the key file first');
            await checkFirebase(account);
          } else {
            if (!body.to) throw new Error('say where to send it');
            await sendTestMessage(kind, cfg, ctx.config, log, body.to);
          }
        } catch (e) {
          throw errors.conflict(`The test didn’t go through: ${(e as Error).message}`);
        }
        await audit(who.operatorId, 'platform.service.test', w, {
          schoolId: body.schoolId ?? null,
          detail: { kind },
        });
        return { sent: true as const };
      }),

    /**
     * Closes a school now and erases it after DELETE_GRACE_DAYS. The operator types the school's
     * address and re-enters their password (and authenticator code when it's on).
     */
    deleteSchool: (
      who: OperatorPrincipal,
      id: string,
      body: { confirm: string; password: string; code?: string },
      w: Where,
    ) =>
      P(async () => {
        const school = await platformRepo.school(db, id);
        if (!school) throw errors.notFound('School');
        if (school.deleteAfter) throw errors.conflict('This school is already being deleted.');
        if (school.slug === ctx.config.DEFAULT_SCHOOL)
          throw errors.conflict(
            'This is the server’s default school (DEFAULT_SCHOOL). Point DEFAULT_SCHOOL at another school first.',
          );
        if (body.confirm.trim().toLowerCase() !== school.slug)
          throw new AppError('VALIDATION_ERROR', 400, 'Type the school’s address to confirm.', {
            errors: [{ path: 'confirm', message: `Type ${school.slug}` }],
          });
        await confirmOperator(who, body);
        const deleteAfter = new Date(Date.now() + DELETE_GRACE_DAYS * 86_400_000);
        await platformRepo.markForDelete(db, id, deleteAfter, who.operatorId);
        await audit(who.operatorId, 'platform.school.delete', w, {
          schoolId: id,
          detail: { slug: school.slug, name: school.name, deleteAfter: deleteAfter.toISOString() },
        });
        ctx.schools.invalidate();
        return (await schoolsView()).find((s) => s.id === id)!;
      }),

    /** A school's Super Admin accounts, for a password reset (ADR-025 (8)). */
    schoolAdmins: (id: string) =>
      P(async () => {
        const school = await platformRepo.school(db, id);
        if (!school) throw errors.notFound('School');
        const data = await tenant.run(id, () => schoolOwners(db));
        return { data };
      }),

    /**
     * Gives one of a school's Super Admins a new temporary password (ADR-025 (8)): shown once,
     * changed at their next sign-in; they are signed out everywhere, unlocked and re-enabled.
     * The operator re-enters their password (and code); the school's own audit log shows it.
     */
    resetSchoolAdmin: (
      who: OperatorPrincipal,
      id: string,
      userId: string,
      body: { password: string; code?: string; twoStep?: boolean },
      w: Where,
    ) =>
      P(async () => {
        const school = await platformRepo.school(db, id);
        if (!school) throw errors.notFound('School');
        if (school.deleteAfter)
          throw errors.conflict('This school is being deleted. Restore it first.');
        const admin = (await tenant.run(id, () => schoolOwners(db))).find((u) => u.id === userId);
        if (!admin) throw errors.notFound('Super Admin');
        await confirmOperator(who, body);
        const reset = await tenant.run(id, () =>
          db.$transaction(async (tx) => {
            const r = await accounts.resetLogin(tx, userId);
            // Lost phone: they set the authenticator up again at the next sign-in (ADR-027).
            if (body.twoStep) await twoStep.reset(tx, userId);
            await ctx.audit.record(
              tx,
              { actorId: null, actorRole: 'platform', ip: w.ip, ua: null, requestId: null },
              {
                action: 'school.owner.reset',
                entity: 'user',
                entityId: userId,
                after: {
                  email: admin.email,
                  by: 'platform',
                  ...(body.twoStep ? { twoStep: 'reset' } : {}),
                },
              },
            );
            return r;
          }),
        );
        await audit(who.operatorId, 'platform.school.admin_reset', w, {
          schoolId: id,
          detail: { adminEmail: admin.email, ...(body.twoStep ? { twoStep: 'reset' } : {}) },
        });
        return { email: admin.email, temporaryPassword: reset.temporaryPassword };
      }),

    restoreSchool: (who: OperatorPrincipal, id: string, w: Where) =>
      P(async () => {
        const school = await platformRepo.school(db, id);
        if (!school) throw errors.notFound('School');
        if (!school.deleteAfter) throw errors.conflict('This school isn’t being deleted.');
        await platformRepo.restore(db, id);
        await audit(who.operatorId, 'platform.school.restore', w, {
          schoolId: id,
          detail: { slug: school.slug, name: school.name },
        });
        ctx.schools.invalidate();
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

/**
 * Erases schools whose deletion grace has run out: their rows, their stored files, then the
 * school. Runs from the scheduler on every instance; a row lock stops double work.
 */
export async function purgeDeletedSchools(ctx: PlatformContext, now = new Date()) {
  return tenant.platform(async () => {
    const due = await platformRepo.dueForPurge(ctx.db, now);
    for (const school of due) {
      const keys = await platformRepo.purgeSchool(ctx.db, school.id);
      if (!keys.length && (await platformRepo.school(ctx.db, school.id))) continue; // another instance has it
      await ctx.files.removeKeys(keys);
      await platformRepo.audit(ctx.db, {
        operatorId: null,
        action: 'platform.school.purge',
        schoolId: school.id,
        detail: { slug: school.slug, name: school.name, files: keys.length },
        ip: null,
      });
    }
    if (due.length) ctx.schools.invalidate();
    return due.length;
  });
}
