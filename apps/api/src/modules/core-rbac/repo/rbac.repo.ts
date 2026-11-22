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
            name: true,
            email: true,
            status: true,
            theme: true,
            locale: true,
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
  createSystemRole(
    db: Db,
    r: {
      key: string;
      name: string;
      description: string;
      allPermissions: boolean;
      grants: Array<{ permission: string; scope: string }>;
    },
  ) {
    return db.role.create({
      data: {
        key: r.key,
        name: r.name,
        description: r.description,
        isSystem: true,
        allPermissions: r.allPermissions,
        permissions: r.grants.length
          ? { create: r.grants.map((g) => ({ permissionKey: g.permission, scope: g.scope })) }
          : undefined,
      },
    });
  },
  existingPermissionKeys(tx: Tx, keys: string[]) {
    return tx.permission.findMany({ where: { key: { in: keys } }, select: { key: true } });
  },
};
