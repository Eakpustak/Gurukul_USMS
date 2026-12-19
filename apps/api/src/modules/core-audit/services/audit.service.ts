import type { AuditEntry, AuditQuery } from '@usms/shared';
import type { AuditWriter } from '../../../platform/context.js';
import type { Db, Prisma } from '../../../platform/db/index.js';
import { auditRepo } from '../repo/audit.repo.js';
import { raiseAlerts } from './alerts.js';

const json = (v: unknown) =>
  v === undefined || v === null
    ? undefined
    : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue);

export function createAuditWriter(): AuditWriter {
  return {
    async record(tx, meta, input) {
      await auditRepo.insert(tx, {
        actorId: meta.actorId,
        actorRole: meta.actorRole,
        ip: meta.ip,
        ua: meta.ua,
        requestId: meta.requestId,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId ?? null,
        before: json(input.before),
        after: json(input.after),
      });
      await raiseAlerts(tx, meta, input);
    },
  };
}

export async function listAudit(db: Db, q: AuditQuery) {
  const { data, hasMore, names } = await auditRepo.page(db, q);
  const items: AuditEntry[] = data.map((r) => ({
    id: r.id,
    at: r.at.toISOString(),
    actorId: r.actorId,
    actorName: r.actorId ? (names.get(r.actorId) ?? null) : null,
    action: r.action,
    entity: r.entity,
    entityId: r.entityId,
    before: r.before ?? null,
    after: r.after ?? null,
    requestId: r.requestId,
  }));
  return {
    data: items,
    page: { nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null, hasMore },
  };
}
