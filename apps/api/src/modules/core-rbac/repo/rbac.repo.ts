import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

export const rbacRepo = {
  /** One round-trip per request: live session + user + roles + grants. */
  findActiveSessionPrincipal(db: Db, userId: string, sessionId: string) {
    return db.session.findFirst({
      where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: {
        user: {
          select: {
            id: true,
            schoolId: true,
            name: true,
            email: true,
            status: true,
            theme: true,
            locale: true,
            mustChangePassword: true,
            totpEnabled: true,
            twoStepDueAt: true,
            roles: {
              select: {
                role: {
                  select: {
                    key: true,
                    allPermissions: true,
                    permissions: { select: { permissionKey: true, scope: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
  },
  /** Active users holding `permission` through any role (any scope), or an all-permissions role. */
  async usersWithPermission(db: Db | Tx, permission: string) {
    return (await rbacRepo.usersHolding(db, permission)).map((r) => r.id);
  },
  /**
   * Active users holding `permission`, optionally only those who also have one of `roleKeys`
   * (the role giving the permission and the audience role may differ). Sorted by name.
   */
  usersHolding(db: Db | Tx, permission: string, roleKeys?: readonly string[]) {
    return db.user.findMany({
      where: {
        status: 'active',
        AND: [
          {
            roles: {
              some: {
                role: {
                  OR: [
                    { allPermissions: true },
                    { permissions: { some: { permissionKey: permission } } },
                  ],
                },
              },
            },
          },
          ...(roleKeys ? [{ roles: { some: { role: { key: { in: [...roleKeys] } } } } }] : []),
        ],
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true },
    });
  },
  /** Every role except the portal ones (parent/student), for choosing an audience. */
  staffRoles(db: Db | Tx) {
    return db.role.findMany({
      where: { key: { notIn: ['parent', 'student'] } },
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      select: { key: true, name: true },
    });
  },
  listRoles(db: Db) {
    return db.role.findMany({
      orderBy: [{ isSystem: 'desc' }, { createdAt: 'asc' }],
      include: { permissions: true, _count: { select: { users: true } } },
    });
  },
  findRole(db: Db | Tx, id: string) {
    return db.role.findUnique({
      where: { id },
      include: { permissions: true, _count: { select: { users: true } } },
    });
  },
  listPermissions(db: Db) {
    return db.permission.findMany({ orderBy: [{ moduleKey: 'asc' }, { key: 'asc' }] });
  },
  async replaceGrants(
    tx: Tx,
    roleId: string,
    grants: Array<{ permission: string; scope: string }>,
  ) {
    await tx.rolePermission.deleteMany({ where: { roleId } });
    if (grants.length) {
      await tx.rolePermission.createMany({
        data: grants.map((g) => ({ roleId, permissionKey: g.permission, scope: g.scope })),
      });
    }
  },
  async roleExists(db: Db, key: string) {
    return (await db.role.count({ where: { key } })) > 0;
  },
  async findSystemRoleState(db: Db, key: string) {
    const r = await db.role.findFirst({
      where: { key },
      select: {
        id: true,
        defaultsAppliedAt: true,
        permissions: { select: { permissionKey: true } },
      },
    });
    return r
      ? {
          id: r.id,
          defaultsAppliedAt: r.defaultsAppliedAt,
          permissions: new Set(r.permissions.map((p) => p.permissionKey)),
        }
      : null;
  },
  /** Of `keys`, those whose permission row was created after `since` (new in a release). */
  async permissionsCreatedAfter(db: Db, keys: string[], since: Date) {
    const rows = await db.permission.findMany({
      where: { key: { in: keys }, createdAt: { gt: since } },
      select: { key: true },
    });
    return new Set(rows.map((r) => r.key));
  },
  addGrants(tx: Tx, roleId: string, grants: Array<{ permission: string; scope: string }>) {
    return tx.rolePermission.createMany({
      data: grants.map((g) => ({ roleId, permissionKey: g.permission, scope: g.scope })),
      skipDuplicates: true,
    });
  },
  markDefaultsApplied(tx: Tx, roleId: string, at: Date) {
    return tx.role.update({ where: { id: roleId }, data: { defaultsAppliedAt: at } });
  },
  createSystemRole(
    db: Db,
    r: {
      key: string;
      name: string;
      description: string;
      allPermissions: boolean;
      grants: Array<{ permission: string; scope: string }>;
      defaultsAppliedAt: Date;
    },
  ) {
    return db.role.create({
      data: {
        key: r.key,
        name: r.name,
        description: r.description,
        isSystem: true,
        allPermissions: r.allPermissions,
        defaultsAppliedAt: r.defaultsAppliedAt,
        permissions: r.grants.length
          ? { create: r.grants.map((g) => ({ permissionKey: g.permission, scope: g.scope })) }
          : undefined,
      },
    });
  },
  existingPermissionKeys(tx: Tx, keys: string[]) {
    return tx.permission.findMany({ where: { key: { in: keys } }, select: { key: true } });
  },

  /** Users with this role, any status, by name. */
  roleHolders(db: Db | Tx, roleKey: string) {
    return db.user.findMany({
      where: { roles: { some: { role: { key: roleKey } } } },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, email: true, status: true, mustChangePassword: true },
    });
  },
  rolesByKeys(db: Db | Tx, keys: string[]) {
    return db.role.findMany({
      where: { key: { in: keys } },
      select: { id: true, key: true, allPermissions: true },
    });
  },
  /** Roles a user can be given through other modules' screens (no god role, no portal roles). */
  assignableRoles(db: Db | Tx) {
    return db.role.findMany({
      where: { allPermissions: false, key: { notIn: ['parent', 'student'] } },
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      select: { key: true, name: true, description: true },
    });
  },
  addUserRole(tx: Tx, userId: string, roleId: string) {
    return tx.userRole.createMany({ data: [{ userId, roleId }], skipDuplicates: true });
  },
  async replaceUserRoles(tx: Tx, userId: string, roleIds: string[]) {
    await tx.userRole.deleteMany({ where: { userId } });
    if (roleIds.length) {
      await tx.userRole.createMany({ data: roleIds.map((roleId) => ({ userId, roleId })) });
    }
  },
};
