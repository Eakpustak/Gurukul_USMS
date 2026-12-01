import { Link } from '@tanstack/react-router';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatPaise, type ChildOnline, type OnlineCheckout } from '@usms/shared';
import { Button, cn, Dialog, DialogContent, Spinner } from '@usms/ui';
import { useConfirmOnlinePayment, useOnlineOrderStatus, useStartOnlinePayment } from './api';

const RECEIPT: string = '/family/receipts/$studentId/$id';

/* Razorpay Standard Checkout (https://checkout.razorpay.com/v1/checkout.js), the part we use. */
interface RzpSuccess {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}
interface RzpInstance {
  open(): void;
  on(event: 'payment.failed', cb: (r: { error?: { description?: string } }) => void): void;
}
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RzpInstance;
  }
}

const SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let loading: Promise<void> | null = null;
function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC;
    s.async = true;
    s.onload = () => (window.Razorpay ? resolve() : reject(new Error('no checkout')));
    s.onerror = () => {
      loading = null;
      s.remove();
      reject(new Error('checkout failed to load'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

type Step =
  | { kind: 'choose' }
  | { kind: 'paying' }
  | { kind: 'checking'; orderId: string }
  | { kind: 'done'; paymentId: string; receiptNo: string }
  | { kind: 'failed'; message: string };

/**
 * Parent: pay whole installments online (fees slice 11). Options are cumulative, oldest first;
 * the default is everything due today. The receipt is issued only once the server has checked
 * the payment with the gateway.
 */
export default function PayOnlineDialog({
  open,
  onClose,
  studentId,
  firstName,
  yearId,
  online,
}: {
  open: boolean;
  onClose: () => void;
  studentId: string;
  firstName: string;
  yearId: string;
  online: ChildOnline;
}) {
  const options = online.options;
  const defaultPick = () => {
    const due = options.filter((o) => o.dueNow);
    return (due.at(-1) ?? options[0])?.dueId ?? null;
  };
  const [pick, setPick] = useState<string | null>(defaultPick);
  const [step, setStep] = useState<Step>({ kind: 'choose' });
  const [attempt, setAttempt] = useState(() => crypto.randomUUID());
  const start = useStartOnlinePayment();
  const confirm = useConfirmOnlinePayment();
  const status = useOnlineOrderStatus(
    studentId,
    step.kind === 'checking' ? step.orderId : null,
    step.kind === 'checking',
  );

  useEffect(() => {
    if (!open) return;
    setPick(defaultPick());
    setStep({ kind: 'choose' });
    setAttempt(crypto.randomUUID());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // While the gateway finishes (webhook), the status is polled.
  useEffect(() => {
    const o = status.data;
    if (step.kind !== 'checking' || !o) return;
    if (o.status === 'paid' && o.receipt)
      setStep({ kind: 'done', paymentId: o.receipt.paymentId, receiptNo: o.receipt.receiptNo });
    else if (o.status === 'failed' || o.status === 'mismatch')
      setStep({ kind: 'failed', message: o.failureReason ?? 'The payment did not go through.' });
  }, [status.data, step.kind]);

  const chosen = options.find((o) => o.dueId === pick) ?? null;

  const verify = (c: OnlineCheckout, r: RzpSuccess) => {
    setStep({ kind: 'checking', orderId: c.orderId });
    confirm.mutate(
      {
        studentId,
        orderId: c.orderId,
        body: { providerPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature },
      },
      {
        onSuccess: (o) => {
          if (o.status === 'paid' && o.receipt)
            setStep({
              kind: 'done',
              paymentId: o.receipt.paymentId,
              receiptNo: o.receipt.receiptNo,
            });
          else if (o.status === 'failed')
            setStep({
              kind: 'failed',
              message: o.failureReason ?? 'The payment did not go through.',
            });
          // created: keep polling until the gateway confirms.
        },
        // Keep polling: the webhook may still confirm it.
        onError: () => undefined,
      },
    );
  };

  const pay = async () => {
    if (!chosen) return;
    setStep({ kind: 'paying' });
    try {
      const [c] = await Promise.all([
        start.mutateAsync({
          studentId,
          body: { yearId, upToDueId: chosen.dueId, idempotencyKey: attempt },
        }),
        loadCheckout(),
      ]);
      const accent = getComputedStyle(document.documentElement)
        .getPropertyValue('--color-accent')
        .trim();
      const rzp = new window.Razorpay!({
        key: c.checkout.keyId,
        order_id: c.checkout.providerOrderId,
        amount: c.checkout.amountPaise,
        currency: c.checkout.currency,
        name: c.checkout.name,
        description: c.checkout.description,
        theme: accent.startsWith('#') ? { color: accent } : undefined,
        handler: (r: RzpSuccess) => verify(c, r),
        modal: {
          // Closed without paying: back to choosing, same attempt (same order) if they retry.
          ondismiss: () => setStep((s) => (s.kind === 'paying' ? { kind: 'choose' } : s)),
        },
      });
      rzp.on('payment.failed', () => undefined); // Checkout shows it and lets them retry.
      rzp.open();
    } catch (e) {
      setStep({
        kind: 'failed',
        message:
          e instanceof Error && e.message.includes('checkout')
            ? "The payment page didn't load. Check your connection and try again."
            : e instanceof Error
              ? e.message
              : 'Something went wrong.',
      });
    }
  };

  const busy = step.kind === 'paying' || step.kind === 'checking';

  return (
    <Dialog open={open} onOpenChange={(o) => (o || busy ? undefined : onClose())}>
      <DialogContent
        title={`Pay ${firstName}'s fees online`}
        description={
          step.kind === 'choose'
            ? 'Choose what to pay. Installments are paid oldest first.'
            : undefined
        }
        footer={
          step.kind === 'choose' ? (
            <>
              <Button variant="ghost" onClick={onClose}>
                Not now
              </Button>
              <Button disabled={!chosen} onClick={() => void pay()}>
                Pay {chosen ? formatPaise(chosen.totalPaise) : ''}
              </Button>
            </>
          ) : step.kind === 'done' || step.kind === 'failed' ? (
            <>
              {step.kind === 'failed' ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setAttempt(crypto.randomUUID());
                    setStep({ kind: 'choose' });
                  }}
                >
                  Try again
                </Button>
              ) : null}
              <Button onClick={onClose}>Close</Button>
            </>
          ) : null
        }
      >
        {step.kind === 'choose' ? (
          <div className="flex flex-col gap-3">
            <div role="radiogroup" aria-label="What to pay" className="flex flex-col gap-2">
              {options.map((o) => (
                <button
                  key={o.dueId}
                  type="button"
                  role="radio"
                  aria-checked={pick === o.dueId}
                  onClick={() => setPick(o.dueId)}
                  className={cn(
                    'flex items-center justify-between gap-3 rounded-[var(--radius-input)] border p-3 text-left',
                    pick === o.dueId ? 'border-accent bg-accent/10' : 'border-border',
                  )}
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="font-medium">{o.installments.join(', ')}</span>
                    <span className="text-xs text-muted">
                      {o.dueNow ? 'Due now' : 'Includes fees not due yet'}
                    </span>
                  </span>
                  <span className="font-medium tabular">{formatPaise(o.duesPaise)}</span>
                </button>
              ))}
            </div>
            {chosen ? (
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-[var(--radius-input)] bg-surface-2 p-3 text-sm">
                <dt className="text-muted">Fees (with any late fine)</dt>
                <dd className="text-right tabular">{formatPaise(chosen.duesPaise)}</dd>
                {chosen.feePaise ? (
                  <>
                    <dt className="text-muted">Online convenience fee</dt>
                    <dd className="text-right tabular">{formatPaise(chosen.feePaise)}</dd>
                  </>
                ) : null}
                <dt className="font-medium">You pay</dt>
                <dd className="text-right font-semibold tabular">
                  {formatPaise(chosen.totalPaise)}
                </dd>
              </dl>
            ) : null}
            <p className="text-xs text-muted">
              You'll pay on a secure page (UPI, card or net banking). Card details never reach the
              school.
            </p>
          </div>
        ) : step.kind === 'paying' || step.kind === 'checking' ? (
          <p className="flex items-center gap-3 py-4 text-sm" role="status" aria-live="polite">
            <Spinner />
            {step.kind === 'paying'
              ? 'Opening the payment page…'
              : 'Checking the payment with the bank. Please keep this open.'}
          </p>
        ) : step.kind === 'done' ? (
          <div className="flex flex-col items-start gap-2 py-2" role="status" aria-live="polite">
            <p className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="size-5 text-success" aria-hidden /> Paid. Thank you!
            </p>
            <p className="text-sm text-muted">Receipt {step.receiptNo} is ready.</p>
            <Button asChild size="sm" variant="outline">
              <Link to={RECEIPT} params={{ studentId, id: step.paymentId } as never}>
                See receipt
              </Link>
            </Button>
          </div>
        ) : (
          <p className="flex items-start gap-2 py-2 text-sm" role="alert">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
            <span>
              {step.message} If money left your account, it will be either receipted here or
              returned by the bank.
            </span>
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
