import type { PlatformContext } from '../../../platform/context.js';
import { AppError } from '../../../platform/errors/index.js';
import { GatewayError } from '../integrations/index.js';
import { onlineRepo } from '../repo/online.repo.js';
import { gatewayService } from './gateway.service.js';

/**
 * Sends a cancelled online receipt's refund to the gateway (fees.md §13, slice 11). Runs after
 * the cancel has committed: the receipt stays cancelled whatever the gateway says. A refund the
 * gateway refuses (or can't be reached for) is marked failed with the reason; the principal
 * retries it. Webhooks move a pending refund to processed or failed.
 */
export async function sendRefund(ctx: PlatformContext, paymentId: string) {
  const r = await onlineRepo.refundOf(ctx.db, paymentId);
  if (!r || (r.status !== 'requested' && r.status !== 'failed')) return;
  try {
    const { gateway } = await gatewayService(ctx).gateway();
    const order = await onlineRepo.orderOfPayment(ctx.db, paymentId);
    if (!order)
      throw new AppError('CONFLICT', 409, 'The online order for this receipt is missing.');
    const out = await gateway.refund({
      paymentId: r.payment.reference!,
      orderId: order.providerOrderId,
      amountPaise: r.amountPaise,
      // Ours, unique per refund: the gateway refuses a second refund with the same id.
      ref: `rf_${r.id.replace(/-/g, '')}`,
      notes: { receipt: r.payment.receiptNo ?? '' },
    });
    await onlineRepo.updateRefund(ctx.db, r.id, {
      providerRefundId: out.refundId,
      status: out.status,
      failureReason: out.status === 'failed' ? 'The gateway could not refund this payment.' : null,
    });
  } catch (e) {
    // Gateway refused or unreachable, or the school's keys are gone: keep the reason, retry later.
    if (!(e instanceof GatewayError) && !(e instanceof AppError)) throw e;
    await onlineRepo.updateRefund(ctx.db, r.id, { status: 'failed', failureReason: e.message });
  }
}
