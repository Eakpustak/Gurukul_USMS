import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  CORE_PERMISSIONS,
  PermissionListSchema,
  RoleListSchema,
  RolePermissionsBodySchema,
  RoleSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { createRbacService } from '../services/rbac.service.js';

export async function rbacRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const rbac = createRbacService(ctx);
  const { authenticate, requirePermission } = ctx.guards;

  r.get(
    '/roles',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(CORE_PERMISSIONS.roleRead)],
      schema: {
        tags: ['rbac'],
        summary: 'List roles with grants',
        response: { 200: RoleListSchema },
      },
    },
    async () => ({ data: await rbac.listRoles() }),
  );

  r.get(
    '/permissions',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(CORE_PERMISSIONS.roleRead)],
      schema: {
        tags: ['rbac'],
        summary: 'List grantable permissions (enabled modules only)',
        response: { 200: PermissionListSchema },
      },
    },
    async () => ({ data: await rbac.listPermissions() }),
  );

  r.put(
    '/roles/:id/permissions',
    {
      onRequest: [authenticate],
      preValidation: [requirePermission(CORE_PERMISSIONS.roleManage)],
      schema: {
        tags: ['rbac'],
        summary: "Replace a role's grants",
        params: z.object({ id: z.uuid() }),
        body: RolePermissionsBodySchema,
        response: { 200: RoleSchema },
      },
    },
    async (req) => rbac.setGrants(req.params.id, req.body.grants, auditMeta(req)),
  );
}
