import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers.js';
import { seedSystemRoles } from '../src/modules/core-rbac/index.js';
import { tenant } from '../src/platform/tenant.js';

/**
 * A release adds a permission (here: the calendar) → existing system roles get its default
 * grant once. Anything an admin decided about older permissions stays as they left it.
 */
let t: TestApp;
const NEW = 'settings:calendar:read';
const OLD = 'academics:class:read';

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const teacher = () =>
  t.db.role.findFirstOrThrow({
    where: { key: 'teacher', schoolId: t.schoolId },
    include: { permissions: true },
  });
const has = async (perm: string) =>
  (await teacher()).permissions.some((p) => p.permissionKey === perm);

describe('system role defaults for new permissions', () => {
  it('grants a permission that is new since the last boot, and audits it', async () => {
    const role = await teacher();
    const created = (await t.db.permission.findUniqueOrThrow({ where: { key: NEW } })).createdAt;
    // As on a server running the previous release: the role predates the calendar permission,
    // and an admin had removed an older default.
    await t.db.rolePermission.deleteMany({
      where: { roleId: role.id, permissionKey: { in: [NEW, OLD] } },
    });
    await t.db.role.update({
      where: { id: role.id },
      data: { defaultsAppliedAt: new Date(created.getTime() - 60_000) },
    });
    await t.db.permission.update({
      where: { key: OLD },
      data: { createdAt: new Date(created.getTime() - 120_000) },
    });

    await tenant.run(t.schoolId, () => seedSystemRoles(t.db, t.ctx.audit));

    expect(await has(NEW)).toBe(true);
    expect(await has(OLD)).toBe(false); // the admin's removal stands
    const entry = await t.db.auditLog.findFirstOrThrow({
      where: { action: 'rbac.role.defaults', entityId: role.id },
      orderBy: { at: 'desc' },
    });
    const after = entry.after as { role: string; added: string[] };
    expect(after.role).toBe('teacher');
    expect(after.added).toContain(`${NEW}:all`);
    expect(after.added).not.toContain(`${OLD}:all`);
  });

  it('only once: removing it afterwards sticks across restarts', async () => {
    const role = await teacher();
    await t.db.rolePermission.deleteMany({ where: { roleId: role.id, permissionKey: NEW } });
    await tenant.run(t.schoolId, () => seedSystemRoles(t.db, t.ctx.audit));
    expect(await has(NEW)).toBe(false);
    // Put things back for other suites.
    await t.db.rolePermission.createMany({
      data: [
        { schoolId: t.schoolId, roleId: role.id, permissionKey: NEW, scope: 'all' },
        { schoolId: t.schoolId, roleId: role.id, permissionKey: OLD, scope: 'all' },
      ],
    });
  });
});
