import { z } from 'zod';
import { SCOPES } from '../permissions.js';

export const PermissionSchema = z.object({
  key: z.string(),
  moduleKey: z.string(),
  description: z.string(),
});
export type Permission = z.infer<typeof PermissionSchema>;

export const RoleGrantSchema = z.object({
  permission: z.string(),
  scope: z.enum(SCOPES),
});
export type RoleGrant = z.infer<typeof RoleGrantSchema>;

export const RoleSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  description: z.string(),
  isSystem: z.boolean(),
  allPermissions: z.boolean(),
  userCount: z.number().int(),
  grants: z.array(RoleGrantSchema),
});
export type Role = z.infer<typeof RoleSchema>;

export const RoleListSchema = z.object({ data: z.array(RoleSchema) });
export const PermissionListSchema = z.object({ data: z.array(PermissionSchema) });

export const RolePermissionsBodySchema = z.object({
  grants: z.array(RoleGrantSchema).max(2000),
});
export type RolePermissionsBody = z.infer<typeof RolePermissionsBodySchema>;
