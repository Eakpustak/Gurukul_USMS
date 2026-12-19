import { t } from '../../lib/i18n';
import { Link } from '@tanstack/react-router';
import { ChevronDown, CreditCard, ReceiptIndianRupee } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  FEES_FLAGS,
  PAYMENT_MODE_LABEL,
  formatPaise,
  type ChildFees,
  type PaymentStatus,
} from '@usms/shared';
import { Badge, Button, Card, cn, ErrorState, Skeleton, toast } from '@usms/ui';
import type { ChildCardProps } from '../../app/module-kit';
import { useFlag } from '../../lib/bootstrap';
import { formatDate } from '../../lib/format';
import { useChildFees, useConfirmOnlinePayment } from './api';
import { pendingOnline } from '../../lib/checkout';
import PayOnlineDialog from './PayOnlineDialog';

const RECEIPT: string = '/family/receipts/$studentId/$id';
const RECEIPTS_SHOWN = 5;

const RECEIPT_STATUS: Record<
  PaymentStatus,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'outline' }
> = {
  paid: { label: 'Paid', tone: 'success' },
  pending: { label: 'Waiting to clear', tone: 'warning' },
  bounced: { label: 'Didn’t clear', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'outline' },
};

/** Parent home card: what to pay today, each installment, and receipts. Mobile first (360 px). */
export default function ChildFeesCard({ studentId, firstName }: ChildCardProps) {
  // Shown only once the school shares fees with parents.
  if (!useFlag(FEES_FLAGS.parentView)) return null;
  return <FeesCard studentId={studentId} firstName={firstName} />;
}

/**
 * Back from a gateway's pay page (redirect checkout, /family?paid=…): ask the server to check
 * the payment with the gateway once, then tidy the address bar.
 */
function useResumeOnlinePayment(studentId: string) {
  const confirm = useConfirmOnlinePayment();
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('paid')) return;
    const p = pendingOnline.take(studentId);
    if (!p) return;
    url.searchParams.delete('paid');
    window.history.replaceState(window.history.state, '', url);
    confirm.mutate(
      { studentId, orderId: p.orderId, body: {} },
      {
        onSuccess: (o) =>
          o.status === 'paid'
            ? toast.success(t('Paid. Thank you!'), {
                description: o.receipt
                  ? t('Receipt {no} is ready.', { no: o.receipt.receiptNo ?? '' })
                  : undefined,
              })
            : o.status === 'failed'
              ? toast.error(t('The payment did not go through.'), {
                  description: o.failureReason ?? undefined,
                })
              : toast(t('Payment is being checked'), {
                  description: t('The receipt appears here once the bank confirms it.'),
                }),
        onError: (e) => toast.error(t('Payment not checked yet'), { description: e.message }),
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId]);
}

function FeesCard({ studentId, firstName }: ChildCardProps) {
  const q = useChildFees(studentId);
  const [paying, setPaying] = useState(false);
  useResumeOnlinePayment(studentId);
  if (q.isError)
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!q.data) return <Skeleton className="h-48" aria-busy />;
  const f = q.data;

  return (
    <Card className="flex flex-col gap-4 p-5" aria-labelledby={`fees-${studentId}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id={`fees-${studentId}`} className="text-lg font-semibold">
            {t('Fees')} · {f.year.label}
          </h2>
          <p className="text-sm text-muted">{t('{name}’s school fees', { name: firstName })}</p>
        </div>
        <div className="text-right">
          {f.owedTodayPaise > 0 ? (
            <>
              <span className="block text-xs text-muted">{t('To pay today')}</span>
              <span className="text-2xl font-semibold tabular">
                {formatPaise(f.owedTodayPaise)}
              </span>
            </>
          ) : f.installments.length ? (
            <Badge tone="success">{t('All paid so far')}</Badge>
          ) : null}
        </div>
      </div>

      {f.online?.options.length ? (
        <>
          <Button className="self-stretch sm:self-start" onClick={() => setPaying(true)}>
            <CreditCard aria-hidden /> {t('Pay online')}
          </Button>
          <PayOnlineDialog
            open={paying}
            onClose={() => setPaying(false)}
            studentId={studentId}
            firstName={firstName}
            yearId={f.year.id}
            online={f.online}
          />
        </>
      ) : null}

      {f.pendingPaise || f.creditPaise ? (
        <p className="text-sm text-muted">
          {f.pendingPaise
            ? `${t('{amount} by cheque or transfer is waiting to clear.', { amount: formatPaise(f.pendingPaise) })} `
            : ''}
          {f.creditPaise
            ? t('{amount} paid ahead will go to the next fees.', {
                amount: formatPaise(f.creditPaise),
              })
            : ''}
        </p>
      ) : null}

      {f.installments.length === 0 ? (
        <p className="text-sm text-muted">
          {t('No fees due yet for {year}.', { year: f.year.label })}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border/70">
          {f.installments.map((i) => (
            <Installment key={`${i.name}-${i.dueOn}`} i={i} today={f.today} />
          ))}
        </ul>
      )}

      {f.receipts.length ? (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">{t('Receipts')}</h3>
          <ul className="flex flex-col divide-y divide-border/70 text-sm">
            {f.receipts.slice(0, RECEIPTS_SHOWN).map((r) => {
              const s = RECEIPT_STATUS[r.status];
              const body = (
                <>
                  <span className="flex min-w-0 flex-col">
                    <span className="font-mono text-xs">{r.receiptNo ?? '—'}</span>
                    <span className="text-xs text-muted">
                      {formatDate(r.receivedOn)} · {t(PAYMENT_MODE_LABEL[r.mode])}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-0.5">
                    <span
                      className={cn(
                        'tabular',
                        (r.status === 'cancelled' || r.status === 'bounced') &&
                          'text-muted line-through decoration-1',
                        r.status === 'pending' && 'text-muted',
                      )}
                    >
                      {formatPaise(r.amountPaise)}
                    </span>
                    <Badge tone={s.tone}>{t(s.label)}</Badge>
                  </span>
                </>
              );
              return (
                <li key={r.id}>
                  {r.receiptNo ? (
                    <Link
                      to={RECEIPT}
                      params={{ studentId, id: r.id } as never}
                      className="flex items-center justify-between gap-3 py-2 hover:text-accent"
                    >
                      {body}
                    </Link>
                  ) : (
                    <div className="flex items-center justify-between gap-3 py-2">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted">
          <ReceiptIndianRupee className="size-4" aria-hidden /> {t('No payments yet.')}
        </p>
      )}
    </Card>
  );
}

function Installment({ i, today }: { i: ChildFees['installments'][number]; today: string }) {
  const [open, setOpen] = useState(false);
  const overdue = i.outstandingPaise > 0 && i.dueOn < today;
  const fineOwed =
    i.fine.status === 'charged'
      ? i.fine.outstandingPaise
      : i.fine.status === 'running'
        ? i.fine.paise
        : 0;
  return (
    <li className="py-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <span className="flex min-w-0 flex-col">
          <span className="font-medium">{i.name}</span>
          <span className={cn('text-xs', overdue ? 'text-warning' : 'text-muted')}>
            {overdue
              ? t('Overdue since {date}', { date: formatDate(i.dueOn) })
              : t('Due {date}', { date: formatDate(i.dueOn) })}
          </span>
        </span>
        <span className="flex items-center gap-2">
          {i.outstandingPaise ? (
            <span className="font-medium tabular">{formatPaise(i.outstandingPaise)}</span>
          ) : (
            <Badge tone="success">{t('Paid')}</Badge>
          )}
          <ChevronDown
            className={cn(
              'size-4 text-muted transition-transform motion-reduce:transition-none',
              open && 'rotate-180',
            )}
            aria-hidden
          />
        </span>
      </button>
      {fineOwed > 0 ? (
        <p className="mt-1 text-xs text-warning">
          {i.fine.status === 'running'
            ? t('Late fine {amount} so far ({n} days late), until paid', {
                amount: formatPaise(fineOwed),
                n: i.fine.daysLate,
              })
            : t('Late fine {amount}', { amount: formatPaise(fineOwed) })}
        </p>
      ) : null}
      {open ? (
        <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-[var(--radius-input)] bg-surface-2 p-3 text-sm">
          {i.lines.map((l) => (
            <div key={l.name} className="contents">
              <dt className="text-muted">
                {l.name}
                {l.periods > 1 ? ` × ${l.periods}` : ''}
              </dt>
              <dd className="text-right tabular">{formatPaise(l.grossPaise)}</dd>
            </div>
          ))}
          {i.concessionPaise ? (
            <>
              <dt className="text-muted">{t('Concession')}</dt>
              <dd className="text-right tabular">−{formatPaise(i.concessionPaise)}</dd>
            </>
          ) : null}
          <dt className="font-medium">{t('Fee')}</dt>
          <dd className="text-right font-medium tabular">{formatPaise(i.totalPaise)}</dd>
          {i.reducedPaise ? (
            <>
              <dt className="text-muted">{t('Reduced by the school')}</dt>
              <dd className="text-right tabular">−{formatPaise(i.reducedPaise)}</dd>
            </>
          ) : null}
          {i.paidPaise ? (
            <>
              <dt className="text-muted">{t('Paid')}</dt>
              <dd className="text-right tabular">−{formatPaise(i.paidPaise)}</dd>
            </>
          ) : null}
          {i.fine.waived ? (
            <>
              <dt className="text-muted">{t('Late fine')}</dt>
              <dd className="text-right">{t('Waived')}</dd>
            </>
          ) : null}
        </dl>
      ) : null}
    </li>
  );
}
