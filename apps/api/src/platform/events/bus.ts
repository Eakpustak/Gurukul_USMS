import type { FastifyBaseLogger } from 'fastify';
import type { Db, Prisma } from '../db/index.js';
import type { ModuleRegistry } from '../registry/registry.js';
import { tenant } from '../tenant.js';

type Handler = (payload: unknown) => Promise<void>;
type Tx = Prisma.TransactionClient;

/**
 * Transactional outbox (ADR-011). `publish` writes inside the caller's transaction;
 * the dispatcher delivers at-least-once to subscribers of *enabled* modules.
 * Events for disabled subscribers stay processed for others — subscribers must be idempotent.
 * Each row carries its school; handlers run inside that school (ADR-020), and "enabled" means
 * enabled for that school.
 */
export class EventBus {
  private readonly subs = new Map<string, Array<{ moduleKey: string; handler: Handler }>>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: Db,
    private readonly registry: ModuleRegistry,
  ) {}

  async publish(tx: Tx, type: string, payload: Prisma.InputJsonValue): Promise<void> {
    await tx.eventOutbox.create({ data: { type, payload } });
  }

  subscribe(moduleKey: string, type: string, handler: Handler): void {
    const list = this.subs.get(type) ?? [];
    list.push({ moduleKey, handler });
    this.subs.set(type, list);
  }

  /** Processes one batch. Exposed for tests. */
  async dispatchOnce(log?: FastifyBaseLogger, batch = 50): Promise<number> {
    return tenant.platform(() => this.dispatch(log, batch));
  }

  private dispatch(log: FastifyBaseLogger | undefined, batch: number): Promise<number> {
    return this.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{ id: string; school_id: string; type: string; payload: unknown }>
      >`
        SELECT id, school_id, type, payload FROM event_outbox
        WHERE processed_at IS NULL AND attempts < 10
        ORDER BY created_at
        LIMIT ${batch}
        FOR UPDATE SKIP LOCKED`;
      for (const row of rows) {
        try {
          await tenant.run(row.school_id, async () => {
            for (const s of this.subs.get(row.type) ?? []) {
              if (this.registry.isEnabled(s.moduleKey)) await s.handler(row.payload);
            }
          });
          await tx.eventOutbox.update({ where: { id: row.id }, data: { processedAt: new Date() } });
        } catch (err) {
          log?.error({ err, eventId: row.id, type: row.type }, 'event handler failed');
          await tx.eventOutbox.update({
            where: { id: row.id },
            data: { attempts: { increment: 1 }, error: String(err).slice(0, 1000) },
          });
        }
      }
      return rows.length;
    });
  }

  start(log: FastifyBaseLogger, intervalMs = 1000): void {
    if (this.timer) return;
    let running = false;
    this.timer = setInterval(() => {
      if (running) return;
      running = true;
      this.dispatchOnce(log)
        .catch((err) => log.error({ err }, 'outbox dispatch failed'))
        .finally(() => {
          running = false;
        });
    }, intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
