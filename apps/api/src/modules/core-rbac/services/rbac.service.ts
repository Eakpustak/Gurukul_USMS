import type { Role, RoleGrant, Scope } from '@usms/shared';
import { SCOPES, SYSTEM_ROLES, needsTwoStep } from '@usms/shared';
import type {
  AuditRequestMeta,
  AuditWriter,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import type { Db } from '../../../platform/db/index.js';
import type { ModuleRegistry } from '../../../platform/registry/registry.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { rbacRepo } from '../repo/rbac.repo.js';

/** Scope breadth, widest first — when two roles grant the same permission, the wider scope wins. */
const BREADTH: Record<Scope, number> = {
  all: 0,
  'own-class': 1,
  'own-children': 2,
  'own-record': 3,
};

/**
 * Effective permissions = union of the user's roles ∩ permissions of enabled modules (RBAC.md §1).
 * Loaded per request so role changes and module toggles apply immediately.
 */
export function createPrincipalLoader(db: Db, registry: ModuleRegistry) {
  return async (userId: string, sessionId: string): Promise<Principal | null> => {
    const row = await rbacRepo.findActiveSessionPrincipal(db, userId, sessionId);
    if (!row || row.user.status !== 'active') return null;
    const active = registry.activePermissionKeys();
    const permissions = new Map<string, Scope>();
    for (const { role } of row.user.roles) {
      if (role.allPermissions) {
        for (const k of active) permissions.set(k, 'all');
        continue;
      }
      for (const g of role.permissions) {
        if (!active.has(g.permissionKey)) continue;
        const scope = (SCOPES as readonly string[]).includes(g.scope)
          ? (g.scope as Scope)
          : 'own-record';
        const prev = permissions.get(g.permissionKey);
        if (!prev || BREADTH[scope] < BREADTH[prev]) permissions.set(g.permissionKey, scope);
      }
    }
    const roles = row.user.roles.map((r) => r.role.key);
    const required = needsTwoStep(roles);
    return {
      userId: row.user.id,
      schoolId: row.user.schoolId,
      sessionId,
      name: row.user.name,
      email: row.user.email,
      roles,
      permissions,
      theme: row.user.theme,
      locale: row.user.locale,
      mustChangePassword: row.user.mustChangePassword,
      twoStep: {
        enabled: row.user.totpEnabled,
        required,
        dueAt:
          required && !row.user.totpEnabled ? (row.user.twoStepDueAt?.toISOString() ?? null) : null,
      },
    };
  };
}

/** Serialises a principal's permissions for the client: `key` or `key:scope` (API.md §4). */
export function permissionList(p: Principal): string[] {
  return [...p.permissions].map(([k, s]) => (s === 'all' ? k : `${k}:${s}`)).sort();
}

/**
 * Idempotent. Creates missing system roles, and gives existing ones the default grants of
 * permissions that are *new since the last boot* (a release added a module or feature).
 * Grants an admin added or removed for older permissions are never touched.
 */
export async function seedSystemRoles(db: Db, audit?: AuditWriter) {
  const now = new Date();
  for (const seed of SYSTEM_ROLES) {
    const role = await rbacRepo.findSystemRoleState(db, seed.key);
    if (!role) {
      await rbacRepo.createSystemRole(db, {
        key: seed.key,
        name: seed.name,
        description: seed.description,
        allPermissions: seed.grants === '*',
        grants: seed.grants === '*' ? [] : [...seed.grants],
        defaultsAppliedAt: now,
      });
      continue;
    }
    if (seed.grants === '*') continue; // Super Admin already has everything.
    const since = role.defaultsAppliedAt;
    const fresh = since
      ? await rbacRepo.permissionsCreatedAfter(
          db,
          seed.grants.map((g) => g.permission),
          since,
        )
      : new Set<string>();
    const add = seed.grants.filter(
      (g) => fresh.has(g.permission) && !role.permissions.has(g.permission),
    );
    await db.$transaction(async (tx) => {
      if (add.length) {
        await rbacRepo.addGrants(tx, role.id, add);
        await audit?.record(
          tx,
          { actorId: null, actorRole: 'system', ip: null, ua: null, requestId: null },
          {
            action: 'rbac.role.defaults',
            entity: 'role',
            entityId: role.id,
            after: { role: seed.key, added: add.map((g) => `${g.permission}:${g.scope}`) },
          },
        );
      }
      await rbacRepo.markDefaultsApplied(tx, role.id, now);
    });
  }
}

type RoleRow = NonNullable<Awaited<ReturnType<typeof rbacRepo.findRole>>>;
const toRole = (r: RoleRow): Role => ({
  id: r.id,
  key: r.key,
  name: r.name,
  description: r.description,
  isSystem: r.isSystem,
  allPermissions: r.allPermissions,
  userCount: r._count.users,
  grants: r.permissions
    .map((p) => ({ permission: p.permissionKey, scope: p.scope as Scope }))
    .sort((a, b) => a.permission.localeCompare(b.permission)),
});

export function createRbacService(ctx: PlatformContext) {
  return {
    async listRoles(): Promise<Role[]> {
      return (await rbacRepo.listRoles(ctx.db)).map(toRole);
    },
    async listPermissions() {
      const rows = await rbacRepo.listPermissions(ctx.db);
      // Hide permissions of disabled modules — they're not grantable while off.
      const active = ctx.registry.activePermissionKeys();
      return rows
        .filter((p) => active.has(p.key))
        .map((p) => ({ key: p.key, moduleKey: p.moduleKey, description: p.description }));
    },
    async setGrants(roleId: string, grants: RoleGrant[], meta: AuditRequestMeta): Promise<Role> {
      return ctx.db.$transaction(async (tx) => {
        const role = await rbacRepo.findRole(tx, roleId);
        if (!role) throw errors.notFound('Role');
        if (role.allPermissions) {
          throw new AppError(
            'CONFLICT',
            409,
            'Super Admin always has every permission and cannot be edited.',
          );
        }
        const unique = new Map(grants.map((g) => [g.permission, g]));
        const keys = [...unique.keys()];
        const known = new Set((await rbacRepo.existingPermissionKeys(tx, keys)).map((p) => p.key));
        const unknown = keys.filter((k) => !known.has(k));
        if (unknown.length) {
          throw new AppError('VALIDATION_ERROR', 400, 'Unknown permissions.', {
            errors: unknown.map((k) => ({ path: 'grants', message: `Unknown permission ${k}` })),
          });
        }
        const before = toRole(role).grants;
        await rbacRepo.replaceGrants(tx, roleId, [...unique.values()]);
        const after = toRole((await rbacRepo.findRole(tx, roleId))!);
        await ctx.audit.record(tx, meta, {
          action: 'rbac.role.permissions.update',
          entity: 'role',
          entityId: roleId,
          before,
          after: after.grants,
        });
        return after;
      });
    },
  };
}

/**
 * Gives a user exactly these roles. Used by staff "app access". Refuses the all-permissions role
 * (Super Admin is never handed out from a staff screen) and portal roles (parent/student).
 */
export async function setUserRoles(tx: Tx, userId: string, roleKeys: string[]) {
  const keys = [...new Set(roleKeys)];
  const roles = await rbacRepo.rolesByKeys(tx, keys);
  const unknown = keys.filter((k) => !roles.some((r) => r.key === k));
  if (unknown.length)
    throw new AppError('VALIDATION_ERROR', 400, `Unknown role: ${unknown.join(', ')}`);
  if (roles.some((r) => r.allPermissions || r.key === 'parent' || r.key === 'student')) {
    throw new AppError('FORBIDDEN', 403, "That role can't be given from here.");
  }
  await rbacRepo.replaceUserRoles(
    tx,
    userId,
    roles.map((r) => r.id),
  );
  return roles.map((r) => r.key);
}

/**
 * Makes a login the school's Super Admin. Only for a new school's first login, created by the
 * platform console (ADR-025); the school's own screens can't hand out this role.
 */
export async function grantSchoolOwner(tx: Tx, userId: string) {
  const [role] = await rbacRepo.rolesByKeys(tx, ['super_admin']);
  if (!role)
    throw errors.conflict('The Super Admin role is missing. Restart the API to restore it.');
  await rbacRepo.addUserRole(tx, userId, role.id);
}

/** Users holding the Super Admin role, any status (the platform console's password reset). */
export function schoolOwners(db: Db | Tx) {
  return rbacRepo.roleHolders(db, 'super_admin');
}

/** Adds a portal role (parent/student) to a user, keeping any others. Used by parent app access. */
export async function grantPortalRole(tx: Tx, userId: string, roleKey: 'parent' | 'student') {
  const [role] = await rbacRepo.rolesByKeys(tx, [roleKey]);
  if (!role)
    throw errors.conflict(`The ${roleKey} role is missing. Restart the API to restore it.`);
  await rbacRepo.addUserRole(tx, userId, role.id);
}

export const assignableRoles = (db: Db) => rbacRepo.assignableRoles(db);

/** Ids of active users who hold `permission` (any scope). For choosing notification recipients. */
export const usersWithPermission = (db: Db | Tx, permission: string) =>
  rbacRepo.usersWithPermission(db, permission);

/** Active users holding `permission`, optionally limited to those with one of `roleKeys`. */
export const usersHolding = (db: Db | Tx, permission: string, roleKeys?: readonly string[]) =>
  rbacRepo.usersHolding(db, permission, roleKeys);

/** Roles staff can hold (everything but parent/student): `{ key, name }`. */
export const staffRoles = (db: Db | Tx) => rbacRepo.staffRoles(db);
