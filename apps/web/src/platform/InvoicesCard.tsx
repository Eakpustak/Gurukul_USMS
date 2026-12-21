import { ArrowLeft, FileText, Printer } from 'lucide-react';
import {
  GST_STATES,
  INVOICE_STATUS_LABEL,
  formatPaise,
  monthLabel,
  rupeesInWords,
  type Invoice,
} from '@usms/shared';
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton, TableScroll } from '@usms/ui';
import { ApiError } from '../lib/api';
import { useInvoices } from './api';
import { PayByCard } from './PayByCard';
import { PaymentsPanel, STATUS_TONE } from './PaymentsPanel';

/**
 * Invoices: the yearly app invoice raised on each school's count date (ADR-026 (7)), and the
 * monthly messaging usage invoice raised from the 2nd for the month before (communication.md
 * §13 (26)–(30)). The list shows what is blocking an invoice; an invoice opens as a printable page.
 */

const day = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
const fmt = (iso: string) => day.format(new Date(`${iso}T00:00:00Z`));
const state = (code: string) => GST_STATES[code as keyof typeof GST_STATES] ?? code;
const pct = (bp: number) => `${bp / 100}%`;
/** What an invoice is for, in a few words. */
const forWhat = (i: Invoice) =>
  i.kind === 'messaging'
    ? `Messages, ${monthLabel(i.countDate)}`
    : `App, ${i.students} ${i.students === 1 ? 'student' : 'students'}`;

export function InvoicesCard({ onOpen }: { onOpen: (inv: Invoice) => void }) {
  const q = useInvoices();
  return (
    <Card className="p-0">
      <h2 className="border-b border-border px-4 py-3 font-medium">Invoices</h2>
      {q.isPending ? (
        <Skeleton className="m-4 h-24" />
      ) : q.isError ? (
        <ErrorState
          detail={q.error instanceof ApiError ? q.error.message : "Can't reach the server."}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <>
          {q.data.blocked.length ? (
            <ul className="flex flex-col gap-1 border-b border-border bg-warning/10 px-4 py-3 text-sm">
              {q.data.blocked.map((b) => (
                <li key={`${b.schoolId}-${b.kind}`}>
                  <span className="font-medium">{b.schoolName}</span>
                  {b.kind === 'messaging' ? "'s messages" : ''} can't be invoiced: {b.reason}
                </li>
              ))}
            </ul>
          ) : null}
          {q.data.data.length === 0 ? (
            <EmptyState icon={<FileText />} title="No invoices yet">
              Each school on a plan gets one invoice a year, raised on its count date, and one a
              month for messages billed on EakPustak's account.
            </EmptyState>
          ) : (
            <TableScroll>
              <table className="table-cards w-full min-w-[720px] text-sm">
                <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Invoice</th>
                    <th className="px-3 py-2.5 font-medium">School</th>
                    <th className="px-3 py-2.5 font-medium">Date</th>
                    <th className="px-3 py-2.5 font-medium">For</th>
                    <th className="px-3 py-2.5 text-right font-medium">Total</th>
                    <th className="px-3 py-2.5 font-medium">Due</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {q.data.data.map((i) => (
                    <tr key={i.id} className="border-b border-border last:border-0">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className="font-mono font-medium text-brand-text underline-offset-2 hover:underline"
                          onClick={() => onOpen(i)}
                        >
                          {i.number}
                        </button>
                      </td>
                      <td data-label="School" className="px-3 py-3">
                        {i.schoolName}
                      </td>
                      <td data-label="Date" className="px-3 py-3">
                        {fmt(i.issuedOn)}
                      </td>
                      <td data-label="For" className="px-3 py-3 text-muted">
                        {forWhat(i)}
                      </td>
                      <td data-label="Total" className="px-3 py-3 text-right tabular-nums">
                        {formatPaise(i.totalPaise)}
                      </td>
                      <td data-label="Due" className="px-3 py-3 text-muted">
                        {fmt(i.payBy)}
                        {i.payBy !== i.dueOn ? (
                          <span className="block text-xs">extended from {fmt(i.dueOn)}</span>
                        ) : null}
                      </td>
                      <td data-label="Status" className="px-4 py-3">
                        <Badge tone={STATUS_TONE[i.balance.status]}>
                          {INVOICE_STATUS_LABEL[i.balance.status]}
                        </Badge>
                        {i.overdue ? (
                          <Badge tone="danger" className="ml-1.5">
                            Overdue
                          </Badge>
                        ) : null}
                        {i.balance.status === 'part' ? (
                          <span className="ml-2 text-xs tabular-nums text-muted">
                            {formatPaise(i.balance.balancePaise)} owed
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </>
      )}
    </Card>
  );
}

/** The printable GST tax invoice (A4). */
export function InvoicePage({ invoice: i, onBack }: { invoice: Invoice; onBack: () => void }) {
  const intra = i.igstPaise === 0 && i.cgstPaise + i.sgstPaise > 0;
  const words = rupeesInWords(i.totalPaise / 100);
  const tax = (label: string, paise: number) => (
    <tr>
      <td className="py-1 text-muted">{label}</td>
      <td className="py-1 text-right tabular-nums">{formatPaise(paise)}</td>
    </tr>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <button
          type="button"
          onClick={onBack}
          className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text touch:min-h-11"
        >
          <ArrowLeft className="size-4" aria-hidden /> Billing
        </button>
        <Button variant="primary" onClick={() => window.print()}>
          <Printer aria-hidden /> Print
        </Button>
      </div>

      <article
        aria-label={`Tax invoice ${i.number}`}
        className="mx-auto flex w-full max-w-3xl flex-col gap-5 rounded-[var(--radius-card)] border border-border bg-surface-1 p-6 text-sm print:max-w-none print:rounded-none print:border-0 print:p-0"
      >
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
          <div>
            <p className="text-lg font-semibold">{i.supplier.legalName}</p>
            <p className="max-w-sm text-muted">{i.supplier.address}</p>
            <p>
              GSTIN <span className="font-mono">{i.supplier.gstin}</span> ·{' '}
              {state(i.supplier.stateCode)} ({i.supplier.stateCode})
            </p>
            {i.supplier.email ? <p className="text-muted">{i.supplier.email}</p> : null}
          </div>
          <div className="text-right">
            <p className="text-base font-semibold uppercase tracking-wider">Tax invoice</p>
            <dl className="mt-1 grid grid-cols-[auto_auto] justify-end gap-x-3 gap-y-0.5">
              <dt className="text-muted">Invoice no.</dt>
              <dd className="font-mono font-medium">{i.number}</dd>
              <dt className="text-muted">Date</dt>
              <dd>{fmt(i.issuedOn)}</dd>
              <dt className="text-muted">Due by</dt>
              <dd>{fmt(i.dueOn)}</dd>
            </dl>
          </div>
        </header>

        <section className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted">Bill to</p>
            <p className="font-medium">{i.billTo.name}</p>
            <p className="text-muted">{i.billTo.address}</p>
            {i.billTo.gstin ? (
              <p>
                GSTIN <span className="font-mono">{i.billTo.gstin}</span>
              </p>
            ) : (
              <p className="text-muted">Not GST-registered</p>
            )}
          </div>
          <dl className="grid h-fit grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            <dt className="text-muted">Place of supply</dt>
            <dd>
              {state(i.billTo.stateCode)} ({i.billTo.stateCode})
            </dd>
            {i.kind === 'messaging' ? (
              <>
                <dt className="text-muted">Messages sent in</dt>
                <dd>{monthLabel(i.countDate)}</dd>
              </>
            ) : (
              <>
                <dt className="text-muted">Students counted</dt>
                <dd>
                  {i.students} on {fmt(i.countDate)}
                </dd>
              </>
            )}
            <dt className="text-muted">SAC</dt>
            <dd className="font-mono">{i.sac}</dd>
          </dl>
        </section>

        <table className="w-full border-y border-border text-left">
          <caption className="sr-only">What this invoice charges</caption>
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="h-9 font-medium">Description</th>
              <th className="h-9 text-right font-medium">
                {i.kind === 'messaging' ? 'Quantity' : 'Students'}
              </th>
              <th className="h-9 text-right font-medium">
                {i.kind === 'messaging' ? 'Rate' : 'Rate per student'}
              </th>
              <th className="h-9 text-right font-medium">Taxable value</th>
            </tr>
          </thead>
          <tbody>
            {i.lines.map((l, n) => (
              <tr key={n} className="border-b border-border/60 last:border-0">
                <td className="h-9">
                  {l.name}
                  {l.kind === 'package' || l.kind === 'addon' ? (
                    <span className="text-muted">
                      {' '}
                      · {l.kind === 'package' ? 'package' : 'add-on'}, academic year
                    </span>
                  ) : null}
                </td>
                <td className="text-right tabular-nums">{l.quantity ?? i.students}</td>
                <td className="text-right tabular-nums">{formatPaise(l.unitPaise)}</td>
                <td className="text-right tabular-nums">{formatPaise(l.amountPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex flex-wrap items-end justify-between gap-6">
          <p className="max-w-sm">
            <span className="text-muted">Amount in words: </span>
            Rupees {words} only
          </p>
          <table className="w-64">
            <tbody>
              {tax('Taxable value', i.taxablePaise)}
              {intra ? (
                <>
                  {tax(`CGST ${pct(i.gstRateBp / 2)}`, i.cgstPaise)}
                  {tax(`SGST ${pct(i.gstRateBp / 2)}`, i.sgstPaise)}
                </>
              ) : (
                tax(`IGST ${pct(i.gstRateBp)}`, i.igstPaise)
              )}
              {i.roundOffPaise ? tax('Round off', i.roundOffPaise) : null}
              <tr className="border-t border-border font-semibold">
                <td className="py-2">Total</td>
                <td className="py-2 text-right tabular-nums">{formatPaise(i.totalPaise)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <footer className="flex flex-wrap items-end justify-between gap-4 border-t border-border pt-4">
          <p className="max-w-sm text-xs text-muted">
            Tax is not payable on reverse charge. Please pay by {fmt(i.dueOn)} and quote the invoice
            number.
          </p>
          <div className="text-right">
            <p>For {i.supplier.legalName}</p>
            <div className="h-12" />
            <p className="border-t border-border pt-1 text-xs text-muted">Authorised signatory</p>
          </div>
        </footer>
        {i.totalPaise === 0 ? <Badge tone="neutral">No charge</Badge> : null}
      </article>
      {i.totalPaise > 0 ? (
        <>
          <PayByCard invoice={i} />
          <PaymentsPanel invoice={i} />
        </>
      ) : null}
    </div>
  );
}
