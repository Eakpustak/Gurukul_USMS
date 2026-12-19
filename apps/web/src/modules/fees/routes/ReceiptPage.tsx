import { Link, useParams } from '@tanstack/react-router';
import { ArrowLeft, Printer } from 'lucide-react';
import type { UseQueryResult } from '@tanstack/react-query';
import { GATEWAY_LABEL, PAYMENT_MODE_LABEL, formatPaise, type FeeReceipt } from '@usms/shared';
import { Button, ErrorState, Skeleton } from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { SchoolLogo } from '../../../lib/SchoolLogo';
import { formatDate, formatIst } from '../../../lib/format';
import { useReceipt } from '../api';
import { printPage } from '../../../lib/documents';

// Module routes are registered at runtime, so they aren't in the router's typed path union.
const COUNTER: string = '/fees/collect';

/** A printable fee receipt (A4, half page). Cancelled receipts print with a CANCELLED mark. */
export default function ReceiptPage() {
  const { id } = useParams({ strict: false }) as { id?: string };
  return <ReceiptView q={useReceipt(id)} backTo={COUNTER} backLabel="Fee counter" />;
}

/** The printable receipt, for staff and (without internal notes) for parents. */
export function ReceiptView({
  q,
  backTo,
  backLabel,
}: {
  q: UseQueryResult<FeeReceipt, Error>;
  backTo: string;
  backLabel: string;
}) {
  if (q.isLoading) return <Skeleton className="mx-auto h-96 w-full max-w-2xl" />;
  if (q.error)
    return (
      <ErrorState
        detail={q.error.message}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  const r = q.data;
  if (!r) return null;
  const cancelled = r.status === 'cancelled';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          to={backTo}
          className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"
        >
          <ArrowLeft className="size-4" /> {backLabel}
        </Link>
        <Button variant="primary" onClick={printPage}>
          <Printer /> Print
        </Button>
      </div>

      <article
        aria-label={`Fee receipt ${r.receiptNo}`}
        className="relative mx-auto w-full max-w-2xl rounded-[var(--radius-card)] border border-border bg-surface-1 p-6 print:max-w-none print:rounded-none print:border-0 print:p-0"
      >
        {cancelled ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-6xl font-bold tracking-widest text-danger/25 [transform:rotate(-18deg)]"
          >
            CANCELLED
          </span>
        ) : null}

        <header className="flex flex-col items-center gap-0.5 border-b border-border pb-4 text-center">
          <SchoolLogo className="mb-1" />
          <h1 className="text-xl font-semibold">{r.school.name}</h1>
          {r.school.address ? <p className="text-sm text-muted">{r.school.address}</p> : null}
          {r.school.phone ? <p className="text-sm text-muted">Phone {r.school.phone}</p> : null}
          <p className="mt-2 text-sm font-medium uppercase tracking-wider">Fee receipt</p>
        </header>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 py-4 text-sm sm:grid-cols-[auto_1fr_auto_1fr]">
          <dt className="text-muted">Receipt no.</dt>
          <dd className="font-mono font-medium">{r.receiptNo}</dd>
          <dt className="text-muted">Date</dt>
          <dd>{r.paidAt ? formatIst(r.paidAt) : formatDate(r.receivedOn)}</dd>
          {r.student ? (
            <>
              <dt className="text-muted">Student</dt>
              <dd className="font-medium">{r.student.name}</dd>
              <dt className="text-muted">Admission no.</dt>
              <dd>{r.student.admissionNo}</dd>
              <dt className="text-muted">Class</dt>
              <dd>{r.student.classLabel ?? '—'}</dd>
            </>
          ) : (
            <>
              <dt className="text-muted">Received from</dt>
              <dd className="font-medium">{r.form?.receivedFrom ?? '—'}</dd>
            </>
          )}
          <dt className="text-muted">Academic year</dt>
          <dd>{r.yearLabel}</dd>
          <dt className="text-muted">Paid by</dt>
          <dd>
            {PAYMENT_MODE_LABEL[r.mode]}
            {r.gateway
              ? ` via ${GATEWAY_LABEL[r.gateway]}${r.gatewayMethod ? ` (${r.gatewayMethod.toUpperCase()})` : ''}`
              : ''}
            {r.bankName ? `, ${r.bankName}` : ''}
            {r.reference ? ` (${r.reference})` : ''}
          </dd>
          {r.instrumentDate ? (
            <>
              <dt className="text-muted">Cheque date</dt>
              <dd>{formatDate(r.instrumentDate)}</dd>
            </>
          ) : null}
        </dl>

        <table className="w-full border-y border-border text-left text-sm">
          <caption className="sr-only">What this receipt paid</caption>
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="h-9 font-medium">Towards</th>
              <th className="h-9 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {r.form ? (
              <tr>
                <td className="h-9">{r.form.forText}</td>
                <td className="text-right tabular">{formatPaise(r.amountPaise)}</td>
              </tr>
            ) : null}
            {r.allocations.map((a) => (
              <tr key={`${a.dueId}-${a.kind}`} className="border-b border-border/60 last:border-0">
                <td className="h-9">
                  {a.installment} {a.kind === 'fine' ? 'late fine' : 'dues'}
                </td>
                <td className="text-right tabular">{formatPaise(a.amountPaise)}</td>
              </tr>
            ))}
            {r.creditPaise ? (
              <tr>
                <td className="h-9">Advance (credit for later dues)</td>
                <td className="text-right tabular">{formatPaise(r.creditPaise)}</td>
              </tr>
            ) : null}
            {cancelled && !r.allocations.length ? (
              <tr>
                <td className="h-9 text-muted" colSpan={2}>
                  Cancelled{r.cancelReason ? `: “${r.cancelReason}”` : ''}
                </td>
              </tr>
            ) : null}
          </tbody>
          <tfoot>
            <tr className="border-t border-border">
              <th className="h-10 text-left">Total received</th>
              <td className="text-right text-lg font-semibold tabular">
                {formatPaise(r.amountPaise)}
              </td>
            </tr>
            {r.feePaise ? (
              <>
                <tr>
                  <td className="h-8 text-muted">Online convenience fee (not towards fees)</td>
                  <td className="text-right tabular text-muted">{formatPaise(r.feePaise)}</td>
                </tr>
                <tr>
                  <td className="h-8 text-muted">Paid online in all</td>
                  <td className="text-right tabular text-muted">
                    {formatPaise(r.amountPaise + r.feePaise)}
                  </td>
                </tr>
              </>
            ) : null}
          </tfoot>
        </table>

        <p className="pt-3 text-sm">{r.amountInWords}</p>
        {r.refund ? (
          <p className="pt-1 text-sm text-muted">
            {r.refund.status === 'processed'
              ? `${formatPaise(r.refund.amountPaise)} refunded to the payer.`
              : r.refund.status === 'failed'
                ? `Refund of ${formatPaise(r.refund.amountPaise)} is held up; the school is on it.`
                : `${formatPaise(r.refund.amountPaise)} is being refunded to the payer (usually 5–7 working days).`}
          </p>
        ) : null}
        <div className="flex flex-wrap items-end justify-between gap-4 pt-6 text-sm">
          <p className="text-muted">
            {r.form ? null : (
              <>
                Balance for {r.yearLabel} now:{' '}
                <span className="font-medium text-text tabular">
                  {r.balancePaise >= 0
                    ? formatPaise(r.balancePaise)
                    : `${formatPaise(-r.balancePaise)} credit`}
                </span>
              </>
            )}
            {r.collectedBy ? <span className="block">Received by {r.collectedBy}</span> : null}
          </p>
          <p className="border-t border-border pt-1 text-center text-muted">Signature</p>
        </div>
      </article>
    </div>
  );
}
