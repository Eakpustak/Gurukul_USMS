import type { FastifyReply, FastifyRequest } from 'fastify';
import { errors } from '../errors/index.js';
import type { Principal } from '../context.js';
import type { ModuleRegistry } from '../registry/registry.js';
import type { Jwt } from './jwt.js';

export type PrincipalLoader = (userId: string, sessionId: string) => Promise<Principal | null>;
type Hook = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

export interface Guards {
  /** onRequest: verifies the access token and loads the principal. */
  authenticate: Hook;
  /** preHandler: deny unless the principal has the permission (any scope). */
  requirePermission: (permission: string) => Hook;
  /** preHandler: 403 MODULE_DISABLED when the module is off. Mounted automatically per module. */
  requireModule: (key: string) => Hook;
}

export function createGuards(deps: {
  jwt: Jwt;
  registry: ModuleRegistry;
  loadPrincipal: PrincipalLoader;
}): Guards {
  return {
    async authenticate(req) {
      const header = req.headers.authorization;
      const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
      if (!token) throw errors.unauthenticated();
      const claims = await deps.jwt.verify(token);
      if (!claims) throw errors.unauthenticated('Your session has expired. Sign in again.');
      const principal = await deps.loadPrincipal(claims.sub, claims.sid);
      if (!principal) throw errors.unauthenticated('Your session has ended. Sign in again.');
      req.principal = principal;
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
  };
}
