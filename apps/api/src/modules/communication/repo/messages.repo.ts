import type { DeliveryStatus } from '@usms/shared';
import type { Db, Prisma } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

export type TemplateRow = NonNullable<Awaited<ReturnType<typeof messagesRepo.template>>>;
export type MessageRow = NonNullable<Awaited<ReturnType<typeof messagesRepo.message>>>;

export const messagesRepo = {
  templates(db: Q) {
    return db.smsTemplate.findMany({
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
      include: { _count: { select: { messages: true } } },
    });
  },

  template(db: Q, id: string) {
    return db.smsTemplate.findUnique({
      where: { id },
      include: { _count: { select: { messages: true } } },
    });
  },

  createTemplate(tx: Tx, data: Prisma.SmsTemplateUncheckedCreateInput) {
    return tx.smsTemplate.create({ data, include: { _count: { select: { messages: true } } } });
  },

  updateTemplate(tx: Tx, id: string, data: Prisma.SmsTemplateUncheckedUpdateInput) {
    return tx.smsTemplate.update({
      where: { id },
      data,
      include: { _count: { select: { messages: true } } },
    });
  },

  removeTemplate(tx: Tx, id: string) {
    return tx.smsTemplate.delete({ where: { id } });
  },

  createMessage(
    tx: Tx,
    data: Prisma.MessageUncheckedCreateInput,
    deliveries: Array<Omit<Prisma.MessageDeliveryCreateManyInput, 'messageId'>>,
  ) {
    return tx.message.create({ data, select: { id: true } }).then(async (m) => {
      await tx.messageDelivery.createMany({
        data: deliveries.map((d) => ({ ...d, messageId: m.id })),
      });
      return m;
    });
  },

  /** Newest first, cursor paging by id (UUIDv7 = time order). */
  list(db: Q, opts: { noticeId?: string; cursor?: string; limit: number }) {
    return db.message.findMany({
      where: {
        ...(opts.noticeId ? { noticeId: opts.noticeId } : {}),
        ...(opts.cursor ? { id: { lt: opts.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: opts.limit + 1,
      include: { template: { select: { name: true } } },
    });
  },

  message(db: Q, id: string) {
    return db.message.findUnique({
      where: { id },
      include: {
        template: { select: { name: true } },
        notice: { select: { title: true } },
      },
    });
  },

  deliveries(db: Q, messageId: string) {
    return db.messageDelivery.findMany({
      where: { messageId },
      orderBy: [{ about: 'asc' }, { id: 'asc' }],
    });
  },

  /** Delivery counts per message and status. */
  async counts(db: Q, messageIds: string[]) {
    const out = new Map<string, Record<DeliveryStatus, number>>();
    if (!messageIds.length) return out;
    const rows = await db.messageDelivery.groupBy({
      by: ['messageId', 'status'],
      where: { messageId: { in: messageIds } },
      _count: { _all: true },
    });
    for (const r of rows) {
      const c = out.get(r.messageId) ?? { queued: 0, sending: 0, sent: 0, failed: 0 };
      c[r.status] = r._count._all;
      out.set(r.messageId, c);
    }
    return out;
  },

  /** Delivery reports per message: delivered / undelivered (slice 6). */
  async reports(db: Q, messageIds: string[]) {
    const out = new Map<string, { delivered: number; undelivered: number }>();
    if (!messageIds.length) return out;
    const rows = await db.messageDelivery.groupBy({
      by: ['messageId', 'report'],
      where: { messageId: { in: messageIds }, report: { not: null } },
      _count: { _all: true },
    });
    for (const r of rows) {
      const c = out.get(r.messageId) ?? { delivered: 0, undelivered: 0 };
      c[r.report as 'delivered' | 'undelivered'] = r._count._all;
      out.set(r.messageId, c);
    }
    return out;
  },

  /**
   * Records a provider's report on one delivery. Delivered is final; undelivered can still turn
   * into delivered (providers retry). Returns the message id, or null when nothing changed.
   */
  async report(
    db: Q,
    id: string,
    data: { report: 'delivered' | 'undelivered'; error: string | null },
  ) {
    const r = await db.messageDelivery.updateMany({
      where: {
        id,
        OR: [{ report: null }, ...(data.report === 'delivered' ? [{ report: 'undelivered' }] : [])],
      },
      data: { report: data.report, reportedAt: new Date(), error: data.error },
    });
    if (!r.count) return null;
    const d = await db.messageDelivery.findUnique({ where: { id }, select: { messageId: true } });
    return d?.messageId ?? null;
  },

  names(db: Q, ids: string[]) {
    if (!ids.length) return Promise.resolve(new Map<string, string>());
    return db.user
      .findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } })
      .then((rows) => new Map(rows.map((u) => [u.id, u.name])));
  },

  /** Up to `limit` queued deliveries, oldest first. */
  queued(db: Q, limit: number) {
    return db.messageDelivery.findMany({
      where: { status: 'queued' },
      orderBy: { id: 'asc' },
      take: limit,
      select: {
        id: true,
        messageId: true,
        to: true,
        text: true,
        message: {
          select: {
            channel: true,
            account: true,
            subject: true,
            body: true,
            template: { select: { dltTemplateId: true, senderId: true } },
          },
        },
      },
    });
  },

  /** Claims one queued delivery for this worker; false when another took it. */
  async claim(db: Q, id: string) {
    const r = await db.messageDelivery.updateMany({
      where: { id, status: 'queued' },
      data: { status: 'sending', attempts: { increment: 1 } },
    });
    return r.count === 1;
  },

  settle(db: Q, id: string, data: { status: 'sent' | 'failed'; error?: string | null }) {
    return db.messageDelivery.update({
      where: { id },
      data: {
        status: data.status,
        error: data.error ?? null,
        sentAt: data.status === 'sent' ? new Date() : null,
      },
    });
  },

  /**
   * Messages still sending with nothing queued or in flight are done. `before` runs first for
   * each (settling its usage), so a done message is always settled; if it throws, the message
   * stays sending and the next pass tries again.
   */
  async finish(
    db: Q,
    messageIds: string[],
    before: (m: { id: string; account: string }) => Promise<void>,
  ) {
    for (const id of new Set(messageIds)) {
      const open = await db.messageDelivery.count({
        where: { messageId: id, status: { in: ['queued', 'sending'] } },
      });
      if (open) continue;
      const m = await db.message.findUnique({
        where: { id },
        select: { status: true, account: true },
      });
      if (!m || m.status !== 'sending') continue;
      await before({ id, account: m.account });
      await db.message.updateMany({
        where: { id, status: 'sending' },
        data: { status: 'done', finishedAt: new Date() },
      });
    }
  },

  /** Messages not finished yet. */
  sendingIds(db: Q) {
    return db.message
      .findMany({ where: { status: 'sending' }, select: { id: true } })
      .then((r) => r.map((m) => m.id));
  },

  /** SMS parts / emails sent so far for a message. */
  async sentUnits(db: Q, messageId: string) {
    const r = await db.messageDelivery.aggregate({
      where: { messageId, status: 'sent' },
      _sum: { parts: true },
    });
    return r._sum.parts ?? 0;
  },

  async failedUnits(db: Q, messageId: string) {
    const r = await db.messageDelivery.aggregate({
      where: { messageId, status: 'failed' },
      _sum: { parts: true },
    });
    return r._sum.parts ?? 0;
  },

  /** A crashed send: back in the queue, or failed after three tries. */
  async recoverStuck(db: Q, before: Date) {
    const stuck = { status: 'sending' as const, updatedAt: { lt: before } };
    await db.messageDelivery.updateMany({
      where: { ...stuck, attempts: { gte: 3 } },
      data: { status: 'failed', error: 'No answer from the provider' },
    });
    const back = await db.messageDelivery.updateMany({
      where: stuck,
      data: { status: 'queued' },
    });
    return back.count;
  },

  hasQueued(db: Q) {
    return db.messageDelivery.count({ where: { status: 'queued' } }).then((n) => n > 0);
  },

  /** Failed deliveries of a message go back in the queue. */
  async retry(tx: Tx, messageId: string) {
    const r = await tx.messageDelivery.updateMany({
      where: { messageId, status: 'failed' },
      data: { status: 'queued', error: null, attempts: 0 },
    });
    if (r.count) {
      await tx.message.update({
        where: { id: messageId },
        data: { status: 'sending', finishedAt: null },
      });
    }
    return r.count;
  },
};
