import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError, errors } from '../errors/index.js';
import type { Principal } from '../context.js';
import type { ModuleRegistry } from '../registry/registry.js';
import type { BillingAccess } from '../billing-access.js';
import type { Jwt } from './jwt.js';
import type { Schools } from '../schools.js';
import { tenant } from '../tenant.js';

export type PrincipalLoader = (userId: string, sessionId: string) => Promise<Principal | null>;
type Hook = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

export interface Guards {
  /** onRequest: verifies the access token and loads the principal. */
  authenticate: Hook;
  /** preValidation: deny unless the principal has the permission (any scope). */
  requirePermission: (permission: string) => Hook;
  /** preValidation: 403 MODULE_DISABLED when the module is off. Mounted automatically per module. */
  requireModule: (key: string) => Hook;
  /** preValidation: 403 MODULE_READ_ONLY on writes while the module is view only. Automatic too. */
  requireWritable: (key: string) => Hook;
}

const ALLOWED_BEFORE_PASSWORD = new Set([
  '/api/v1/me',
  '/api/v1/me/password',
  '/api/v1/system/bootstrap',
  '/api/v1/stream',
]);

export function createGuards(deps: {
  jwt: Jwt;
  registry: ModuleRegistry;
  schools: Schools;
  billing: BillingAccess;
  loadPrincipal: PrincipalLoader;
}): Guards {
  return {
    async authenticate(req) {
      const header = req.headers.authorization;
      const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
      if (!token) throw errors.unauthenticated();
      const claims = await deps.jwt.verify(token);
      if (!claims) throw errors.unauthenticated('Your session has expired. Sign in again.');
      // The token's school is the request's school. A request that names another school
      // (header/subdomain) is refused rather than silently served from the token's one.
      const store = tenant.store();
      if (!store) throw new Error('tenant scope missing');
      if (req.schoolHint?.explicit && store.schoolId !== claims.sch) {
        throw errors.unauthenticated('Sign in to this school.');
      }
      const school = await deps.schools.byId(claims.sch);
      if (!school || school.status !== 'active') {
        throw errors.unauthenticated("Your school's access is paused. Contact support.");
      }
      store.schoolId = claims.sch;
      const principal = await deps.loadPrincipal(claims.sub, claims.sid);
      if (!principal) throw errors.unauthenticated('Your session has ended. Sign in again.');
      req.principal = principal;
      // Temporary password: only "who am I", "set my password" and sign-out work until it's changed.
      if (
        principal.mustChangePassword &&
        !ALLOWED_BEFORE_PASSWORD.has(req.routeOptions.url ?? '')
      ) {
        throw new AppError(
          'PASSWORD_CHANGE_REQUIRED',
          403,
          'Choose your own password to continue.',
        );
      }
    },
    requirePermission(permission) {
      return async (req) => {
        if (!req.principal) throw errors.unauthenticated();
        if (!req.principal.permissions.has(permission)) throw errors.forbidden(permission);
      };
    },
    requireModule(key) {
      return async () => {
        if (!deps.registry.isEnabled(key))
          throw errors.moduleDisabled(key, deps.registry.get(key)?.name);
      };
    },
    requireWritable(key) {
      return async (req) => {
        if (req.method === 'GET' || req.method === 'HEAD') return;
        if (req.routeOptions.config.worksReadOnly) return;
        if (deps.billing.isReadOnly(key))
          throw errors.moduleReadOnly(key, deps.registry.get(key)?.name);
      };
    },
  };
}
