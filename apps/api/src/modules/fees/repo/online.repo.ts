import { DbNull, type Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

export type OrderRow = NonNullable<Awaited<ReturnType<typeof onlineRepo.order>>>;

/** Gateway account, online orders, gateway events and refunds (fees slice 11). */
export const onlineRepo = {
  account(db: Q) {
    return db.feeGatewayAccount.findFirst();
  },

  saveAccount(
    tx: Tx,
    data: {
      provider: string;
      keyId: string;
      sandbox: boolean;
      clientVersion: number | null;
      keySecretEnc?: string | null;
      webhookSecretEnc?: string | null;
      onlineFee: object | null;
      updatedBy: string | null;
    },
  ) {
    const { onlineFee, ...rest } = data;
    const row = { ...rest, onlineFee: onlineFee ?? DbNull };
    return tx.feeGatewayAccount
      .findFirst()
      .then((cur) =>
        cur
          ? tx.feeGatewayAccount.update({ where: { id: cur.id }, data: row })
          : tx.feeGatewayAccount.create({ data: row }),
      );
  },

  order(db: Q, id: string) {
    return db.feeOnlineOrder.findUnique({
      where: { id },
      include: { payment: { select: { receiptNo: true } } },
    });
  },

  orderByApplication(db: Q, applicationId: string) {
    return db.feeOnlineOrder.findFirst({
      where: { applicationId },
      include: { payment: { select: { receiptNo: true } } },
    });
  },

  orderByKey(db: Q, idempotencyKey: string) {
    return db.feeOnlineOrder.findFirst({
      where: { idempotencyKey },
      include: { payment: { select: { receiptNo: true } } },
    });
  },

  orderByProvider(db: Q, provider: string, providerOrderId: string) {
    return db.feeOnlineOrder.findFirst({
      where: { provider, providerOrderId },
      include: { payment: { select: { receiptNo: true } } },
    });
  },

  createOrder(
    db: Q,
    data: {
      studentId: string | null;
      yearId: string;
      userId: string | null;
      /** Admission form fee orders (admissions slice 7). */
      purpose?: 'fees' | 'admission_form';
      applicationId?: string | null;
      receivedFrom?: string | null;
      forText?: string | null;
      idempotencyKey: string;
      provider: string;
      providerOrderId: string;
      checkoutToken: string | null;
      installments: string[];
      duesPaise: number;
      feePaise: number;
      totalPaise: number;
    },
  ) {
    const { yearId, ...rest } = data;
    return db.feeOnlineOrder.create({ data: { ...rest, academicYearId: yearId } });
  },

  /** A new link replaces the last one, which stops working. */
  setPayLink(db: Q, id: string, hash: string, until: Date) {
    return db.feeOnlineOrder.update({
      where: { id },
      data: { payLinkHash: hash, payLinkUntil: until, payLinkOpenedAt: null },
    });
  },

  /** Opens a link: true for the first caller only, and only in time. */
  async openPayLink(db: Q, hash: string, now: Date) {
    const r = await db.feeOnlineOrder.updateMany({
      where: { payLinkHash: hash, payLinkOpenedAt: null, payLinkUntil: { gt: now } },
      data: { payLinkOpenedAt: now },
    });
    return r.count === 1;
  },

  orderByPayLink(db: Q, hash: string) {
    return db.feeOnlineOrder.findFirst({
      where: { payLinkHash: hash, payLinkOpenedAt: { not: null } },
      include: { payment: { select: { receiptNo: true } } },
    });
  },

  /** Moves an order on only if it is still in one of `from`. */
  async moveOrder(db: Q, id: string, from: string[], data: Record<string, unknown>) {
    const r = await db.feeOnlineOrder.updateMany({ where: { id, status: { in: from } }, data });
    return r.count === 1;
  },

  listOrders(db: Q, where: { status?: string; from?: Date; to?: Date }, take: number) {
    return db.feeOnlineOrder.findMany({
      where: {
        ...(where.status ? { status: where.status } : {}),
        ...(where.from ? { createdAt: { gte: where.from, lt: where.to } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take,
      include: { payment: { select: { receiptNo: true } } },
    });
  },

  /** Stores a webhook once per provider event id; returns the stored row (new or earlier). */
  async storeEvent(db: Q, e: { provider: string; eventId: string; type: string; payload: object }) {
    const found = await db.feeGatewayEvent.findFirst({
      where: { provider: e.provider, eventId: e.eventId },
    });
    if (found) return found;
    return db.feeGatewayEvent.create({ data: e });
  },

  eventDone(db: Q, id: string, error: string | null) {
    return db.feeGatewayEvent.update({
      where: { id },
      data: error ? { error } : { processedAt: new Date(), error: null },
    });
  },

  createRefund(
    tx: Tx,
    data: { paymentId: string; provider: string; amountPaise: number; requestedBy: string | null },
  ) {
    return tx.feeRefund.create({ data });
  },

  /** The online order a receipt came from (refunds need the gateway's order id). */
  orderOfPayment(db: Q, paymentId: string) {
    return db.feeOnlineOrder.findUnique({ where: { paymentId } });
  },

  refundOf(db: Q, paymentId: string) {
    return db.feeRefund.findUnique({
      where: { paymentId },
      include: { payment: { select: { reference: true, receiptNo: true, studentId: true } } },
    });
  },

  updateRefund(db: Q, id: string, data: Record<string, unknown>) {
    return db.feeRefund.update({ where: { id }, data });
  },

  /** A refund by the gateway's id, else by the gateway payment it refunds. */
  refundForEvent(db: Q, providerRefundId: string, providerPaymentId: string) {
    return db.feeRefund.findFirst({
      where: {
        OR: [
          { providerRefundId },
          { providerRefundId: null, payment: { reference: providerPaymentId, mode: 'online' } },
        ],
      },
    });
  },
};
