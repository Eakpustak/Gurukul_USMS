import { language, t } from '../../lib/i18n';
import { Link } from '@tanstack/react-router';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatPaise, type ChildOnline, type OnlineCheckout } from '@usms/shared';
import { Button, cn, Dialog, DialogContent, Spinner } from '@usms/ui';
import { useConfirmOnlinePayment, useOnlineOrderStatus, useStartOnlinePayment } from './api';
import { publicUrl } from '../../lib/address';
import { openCheckout, type RzpSuccess } from '../../lib/checkout';
import { phoneBrowser } from '../../lib/documents';

const RECEIPT: string = '/family/receipts/$studentId/$id';

type Step =
  | { kind: 'choose' }
  | { kind: 'paying' }
  /** The app: the parent is paying in the phone's browser. */
  | { kind: 'away'; orderId: string }
  | { kind: 'checking'; orderId: string }
  | { kind: 'done'; paymentId: string; receiptNo: string }
  | { kind: 'failed'; message: string };

/**
 * Parent: pay whole installments online (fees slice 11; Cashfree and PhonePe PG slice 18). Options are cumulative, oldest first;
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
  const watched = step.kind === 'checking' || step.kind === 'away' ? step.orderId : null;
  const status = useOnlineOrderStatus(studentId, watched, watched !== null);

  useEffect(() => {
    // Still paying in the browser: the same payment, so nobody pays twice.
    if (!open || step.kind === 'away') return;
    setPick(defaultPick());
    setStep({ kind: 'choose' });
    setAttempt(crypto.randomUUID());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // While the gateway finishes (webhook), the status is polled.
  useEffect(() => {
    const o = status.data;
    if ((step.kind !== 'checking' && step.kind !== 'away') || !o) return;
    if (o.status === 'paid' && o.receipt)
      setStep({ kind: 'done', paymentId: o.receipt.paymentId, receiptNo: o.receipt.receiptNo });
    // In the browser they can try again after a failure, so that isn't the end.
    else if ((o.status === 'failed' && step.kind === 'checking') || o.status === 'mismatch')
      setStep({ kind: 'failed', message: o.failureReason ?? t('The payment did not go through.') });
  }, [status.data, step.kind]);

  const chosen = options.find((o) => o.dueId === pick) ?? null;

  // Cashfree / PhonePe: no webhook yet → ask the server to look again now and then.
  useEffect(() => {
    if (!watched || online.provider === 'razorpay') return;
    let n = 0;
    const look = () => confirm.mutate({ studentId, orderId: watched, body: {} });
    const id = window.setInterval(() => {
      if (document.hidden) return;
      if (++n > 12) return window.clearInterval(id);
      look();
    }, 5000);
    // Back from the browser: look at once.
    const back = () => {
      if (document.hidden) return;
      n = 0;
      look();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', back);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.kind, online.provider]);

  const verify = (c: OnlineCheckout, r: RzpSuccess | null) => {
    setStep({ kind: 'checking', orderId: c.orderId });
    confirm.mutate(
      {
        studentId,
        orderId: c.orderId,
        body: r
          ? { providerPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature }
          : {},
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
              message: o.failureReason ?? t('The payment did not go through.'),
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
    const browser = phoneBrowser();
    try {
      const c = await start.mutateAsync({
        studentId,
        body: {
          yearId,
          upToDueId: chosen.dueId,
          idempotencyKey: attempt,
          ...(browser ? { browser: true } : {}),
        },
      });
      if (browser) {
        await browser(publicUrl(c.payPath!.replace('#', `?lang=${language()}#`)));
        setStep({ kind: 'away', orderId: c.orderId });
        return;
      }
      await openCheckout(online.provider, studentId, c, {
        onSigned: (r) => verify(c, r),
        onConcluded: () => verify(c, null),
        // Closed without paying: back to choosing, same attempt (same order) if they retry.
        onDismiss: () => setStep((s) => (s.kind === 'paying' ? { kind: 'choose' } : s)),
      });
    } catch (e) {
      setStep({
        kind: 'failed',
        message:
          e instanceof Error && e.message.includes('checkout')
            ? t('The payment page didn’t load. Check your connection and try again.')
            : e instanceof Error
              ? e.message
              : t('Something went wrong.'),
      });
    }
  };

  const busy = step.kind === 'paying' || step.kind === 'checking';

  return (
    <Dialog open={open} onOpenChange={(o) => (o || busy ? undefined : onClose())}>
      <DialogContent
        title={t('Pay {name}’s fees online', { name: firstName })}
        description={
          step.kind === 'choose'
            ? t('Choose what to pay. Installments are paid oldest first.')
            : undefined
        }
        footer={
          step.kind === 'choose' ? (
            <>
              <Button variant="ghost" onClick={onClose}>
                {t('Not now')}
              </Button>
              <Button disabled={!chosen} onClick={() => void pay()}>
                {chosen ? t('Pay {amount}', { amount: formatPaise(chosen.totalPaise) }) : t('Pay')}
              </Button>
            </>
          ) : step.kind === 'away' ? (
            <>
              <Button variant="ghost" onClick={() => setStep({ kind: 'choose' })}>
                {t('I didn’t pay')}
              </Button>
              <Button onClick={() => void pay()}>{t('Open the payment page again')}</Button>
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
                  {t('Try again')}
                </Button>
              ) : null}
              <Button onClick={onClose}>{t('Close')}</Button>
            </>
          ) : null
        }
      >
        {step.kind === 'choose' ? (
          <div className="flex flex-col gap-3">
            <div role="radiogroup" aria-label={t('What to pay')} className="flex flex-col gap-2">
              {options.map((o) => (
                <button
                  key={o.dueId}
                  type="button"
                  role="radio"
                  aria-checked={pick === o.dueId}
                  onClick={() => {
                    // Another amount is another payment: the old key would bring back the old one.
                    if (o.dueId !== pick) setAttempt(crypto.randomUUID());
                    setPick(o.dueId);
                  }}
                  className={cn(
                    'flex items-center justify-between gap-3 rounded-[var(--radius-input)] border p-3 text-left',
                    pick === o.dueId ? 'border-accent bg-accent/10' : 'border-border',
                  )}
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="font-medium">{o.installments.join(', ')}</span>
                    <span className="text-xs text-muted">
                      {o.dueNow ? t('Due now') : t('Includes fees not due yet')}
                    </span>
                  </span>
                  <span className="font-medium tabular">{formatPaise(o.duesPaise)}</span>
                </button>
              ))}
            </div>
            {chosen ? (
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-[var(--radius-input)] bg-surface-2 p-3 text-sm">
                <dt className="text-muted">{t('Fees (with any late fine)')}</dt>
                <dd className="text-right tabular">{formatPaise(chosen.duesPaise)}</dd>
                {chosen.feePaise ? (
                  <>
                    <dt className="text-muted">{t('Online convenience fee')}</dt>
                    <dd className="text-right tabular">{formatPaise(chosen.feePaise)}</dd>
                  </>
                ) : null}
                <dt className="font-medium">{t('You pay')}</dt>
                <dd className="text-right font-semibold tabular">
                  {formatPaise(chosen.totalPaise)}
                </dd>
              </dl>
            ) : null}
            <p className="text-xs text-muted">
              {t(
                'You’ll pay on a secure page (UPI, card or net banking). Card details never reach the school.',
              )}
            </p>
          </div>
        ) : step.kind === 'away' ? (
          <div className="flex flex-col gap-2 py-4 text-sm" role="status" aria-live="polite">
            <p className="flex items-center gap-3 font-medium">
              <Spinner /> {t('Pay in the browser, then come back here.')}
            </p>
            <p className="text-muted">
              {t('If you’ve paid, don’t pay again: the receipt appears by itself.')}
            </p>
          </div>
        ) : step.kind === 'paying' || step.kind === 'checking' ? (
          <p className="flex items-center gap-3 py-4 text-sm" role="status" aria-live="polite">
            <Spinner />
            {step.kind === 'paying'
              ? t('Opening the payment page…')
              : t('Checking the payment with the bank. Please keep this open.')}
          </p>
        ) : step.kind === 'done' ? (
          <div className="flex flex-col items-start gap-2 py-2" role="status" aria-live="polite">
            <p className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="size-5 text-success" aria-hidden /> {t('Paid. Thank you!')}
            </p>
            <p className="text-sm text-muted">
              {t('Receipt {no} is ready.', { no: step.receiptNo })}
            </p>
            <Button asChild size="sm" variant="outline">
              <Link to={RECEIPT} params={{ studentId, id: step.paymentId } as never}>
                {t('See receipt')}
              </Link>
            </Button>
          </div>
        ) : (
          <p className="flex items-start gap-2 py-2 text-sm" role="alert">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
            <span>
              {step.message}{' '}
              {t(
                'If money left your account, it will be either receipted here or returned by the bank.',
              )}
            </span>
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
