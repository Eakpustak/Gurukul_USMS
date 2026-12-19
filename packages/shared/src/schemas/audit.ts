import { z } from 'zod';
import { CursorQuerySchema, pageOf } from './common.js';

export const AuditEntrySchema = z.object({
  id: z.uuid(),
  at: z.string(),
  actorId: z.string().nullable(),
  actorName: z.string().nullable(),
  action: z.string(),
  entity: z.string(),
  entityId: z.string().nullable(),
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
  requestId: z.string().nullable(),
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

export const AuditQuerySchema = CursorQuerySchema.extend({
  actorId: z.uuid().optional(),
  entity: z.string().max(100).optional(),
  action: z.string().max(100).optional(),
  /** Only who opened sensitive records (`.view` actions and the payroll bank file). */
  opened: z.literal('true').optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
});
export type AuditQuery = z.infer<typeof AuditQuerySchema>;

export const AuditPageSchema = pageOf(AuditEntrySchema);
