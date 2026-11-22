import type { FastifyRequest } from 'fastify';
import type { AuditRequestMeta } from '../context.js';

export function auditMeta(req: FastifyRequest): AuditRequestMeta {
  const ua = req.headers['user-agent'];
  return {
    actorId: req.principal?.userId ?? null,
    actorRole: req.principal?.roles[0] ?? null,
    ip: req.ip ?? null,
    ua: typeof ua === 'string' ? ua.slice(0, 300) : null,
    requestId: req.id,
  };
}
