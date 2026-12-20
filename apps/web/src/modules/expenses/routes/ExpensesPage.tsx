import { Ban, Check, FileDown, Paperclip, Plus, ReceiptIndianRupee, X } from 'lucide-react';
import { useState } from 'react';
import {
  formatPaise,
  parseRupees,
  todayIst,
  type Expense,
  type ExpenseMode,
  type ExpenseStatus,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  toast,
  PageHeader,
  Select,
  DateInput,
  TableScroll,
} from '@usms/ui';
import { resizePhoto, toBase64 } from '../../../lib/files';
import { downloadFile } from '../../../lib/documents';
import { useExpenseActions, useExpenseSetup, useExpenses } from '../api';
import { fieldErrors } from '../errors';
import { ExpensesTabs } from './ExpensesTabs';
import { Shell } from './Shell';

const tone = {
  pending: 'warning',
  counted: 'success',
  declined: 'danger',
  cancelled: 'neutral',
} as const;
const word = {
  pending: 'Waiting for approval',
  counted: 'Counted',
  declined: 'Declined',
  cancelled: 'Cancelled',
} as const;
const modeWord = { cash: 'Cash', bank: 'Bank', upi: 'UPI', cheque: 'Cheque' } as const;
const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/** A month's expenses with totals; record, approve, decline, cancel (expenses slice 1). */
export default function ExpensesPage() {
  const [month, setMonth] = useState(todayIst().slice(0, 7));
  const [status, setStatus] = useState<ExpenseStatus | ''>(() =>
    new URLSearchParams(window.location.search).get('status') === 'pending' ? 'pending' : '',
  );
  const list = useExpenses(month, status || undefined);
  const [recording, setRecording] = useState(false);
  const [asking, setAsking] = useState<{ e: Expense; kind: 'decline' | 'cancel' } | null>(null);
  const { approve } = useExpenseActions();
  const d = list.data;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Expenses"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="month"
              aria-label="Month"
              className="w-40 touch:w-52"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
            />
            <Select
              aria-label="Show"
              className="w-52"
              value={status}
              onChange={(e) => setStatus(e.target.value as ExpenseStatus | '')}
            >
              <option value="">All</option>
              <option value="pending">Waiting for approval</option>
              <option value="counted">Counted</option>
              <option value="declined">Declined</option>
              <option value="cancelled">Cancelled</option>
            </Select>
            <Button
              variant="outline"
              onClick={() =>
                void downloadFile(
                  `/expenses/export.csv?month=${month}`,
                  `expenses-${month}.csv`,
                ).catch((e: Error) => toast.error(e.message))
              }
            >
              <FileDown aria-hidden /> CSV
            </Button>
            {d?.canRecord ? (
              <Button variant="primary" onClick={() => setRecording(true)}>
                <Plus aria-hidden /> Expense
              </Button>
            ) : null}
          </div>
        }
      >
        {d
          ? `Counted ${formatPaise(d.totals.countedPaise)} this month${d.totals.pending ? ` · ${d.totals.pending} waiting for approval (${formatPaise(d.totals.pendingPaise)})` : ''}. Above ${formatPaise(d.approvalLimitPaise)} the principal approves.`
          : 'What the school spends.'}
      </PageHeader>
      <ExpensesTabs />
      {list.isError ? (
        <ErrorState detail={list.error.message} onRetry={() => void list.refetch()} />
      ) : !d ? (
        <Skeleton className="h-64" aria-busy />
      ) : (
        <>
          {d.totals.byCategory.length ? (
            <Card className="p-4">
              <h2 className="mb-2 text-sm font-medium text-muted">Counted by category</h2>
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                {d.totals.byCategory.map((c) => (
                  <div key={c.name}>
                    <dt className="text-muted">{c.name}</dt>
                    <dd className="tabular-nums">{formatPaise(c.countedPaise)}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          ) : null}
          {!d.data.length ? (
            <EmptyState icon={<ReceiptIndianRupee aria-hidden />} title="No expenses here">
              {d.canRecord
                ? 'Click + Expense to record one with its bill.'
                : 'Nothing recorded yet.'}
            </EmptyState>
          ) : (
            <Card className="overflow-hidden p-0">
              <TableScroll>
                <table className="table-cards w-full text-sm">
                  <thead className="text-left text-muted">
                    <tr className="border-b border-border">
                      <th className="px-4 py-2 font-medium">No.</th>
                      <th className="px-4 py-2 font-medium">Date</th>
                      <th className="px-4 py-2 font-medium">Paid to</th>
                      <th className="px-4 py-2 font-medium">Category</th>
                      <th className="px-4 py-2 text-right font-medium">Amount</th>
                      <th className="px-4 py-2 font-medium">Status</th>
                      <th className="px-4 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {d.data.map((e) => (
                      <tr key={e.id} className="border-b border-border/70 last:border-0">
                        <td data-label="No." className="px-4 py-2 tabular-nums">
                          {e.voucherNo}
                        </td>
                        <td data-label="Date" className="px-4 py-2 whitespace-nowrap">
                          {fmtDate(e.spentOn)}
                        </td>
                        <td data-label="Paid to" className="px-4 py-2">
                          <div className="font-medium">{e.payee}</div>
                          <div className="text-xs text-muted">
                            {[
                              modeWord[e.mode] + (e.ref ? ` ${e.ref}` : ''),
                              e.description,
                              e.recordedBy,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </td>
                        <td data-label="Category" className="px-4 py-2">
                          {e.category.name}
                        </td>
                        <td
                          data-label="Amount"
                          className="px-4 py-2 text-right font-medium tabular-nums"
                        >
                          {formatPaise(e.amountPaise)}
                        </td>
                        <td data-label="Status" className="px-4 py-2">
                          <Badge tone={tone[e.status]}>{word[e.status]}</Badge>
                          {e.decisionNote || e.cancelReason ? (
                            <div className="mt-1 text-xs text-muted">
                              {e.cancelReason ?? e.decisionNote}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-2 text-right whitespace-nowrap">
                          {e.billUrl ? (
                            <a
                              className="mr-1 inline-flex touch:min-h-11 touch:min-w-11 items-center gap-1 text-brand-text hover:underline"
                              href={e.billUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <Paperclip aria-hidden className="size-4" /> Bill
                            </a>
                          ) : null}
                          {e.status === 'pending' && d.canApprove ? (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  approve.mutate(e.id, {
                                    onSuccess: () => toast.success('Approved'),
                                    onError: (x) => toast.error(x.message),
                                  })
                                }
                              >
                                <Check aria-hidden /> Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setAsking({ e, kind: 'decline' })}
                              >
                                <X aria-hidden /> Decline
                              </Button>
                            </>
                          ) : null}
                          {(e.status === 'pending' || e.status === 'counted') && d.canRecord ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setAsking({ e, kind: 'cancel' })}
                            >
                              <Ban aria-hidden /> Cancel
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </Card>
          )}
        </>
      )}
      {recording ? <RecordDialog onClose={() => setRecording(false)} /> : null}
      {asking ? <ReasonDialog {...asking} onClose={() => setAsking(null)} /> : null}
    </div>
  );
}

function RecordDialog({ onClose }: { onClose: () => void }) {
  const setup = useExpenseSetup();
  const { record } = useExpenseActions();
  const cats = setup.data?.categories.filter((c) => c.active) ?? [];
  const [f, setF] = useState({
    spentOn: todayIst(),
    categoryId: '',
    payee: '',
    amount: '',
    mode: 'cash' as ExpenseMode,
    ref: '',
    description: '',
  });
  const [bill, setBill] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const errs = fieldErrors(record.error);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const amountPaise = parseRupees(f.amount);
    if (amountPaise == null || amountPaise < 100) return setError('Enter the amount in ₹');
    if (!f.categoryId) return setError('Choose a category');
    setError(null);
    setBusy(true);
    try {
      const file = bill
        ? bill.type === 'application/pdf'
          ? { fileName: bill.name, file: await toBase64(bill) }
          : { fileName: bill.name, file: await toBase64(await resizePhoto(bill, 1600, 0.85)) }
        : null;
      record.mutate(
        {
          spentOn: f.spentOn,
          categoryId: f.categoryId,
          payee: f.payee.trim(),
          amountPaise,
          mode: f.mode,
          ref: f.mode === 'cash' ? null : f.ref.trim() || null,
          description: f.description.trim() || null,
          bill: file,
        },
        {
          onSuccess: (e) => {
            toast.success(
              e.status === 'pending' ? 'Recorded: waiting for the principal' : 'Recorded',
            );
            onClose();
          },
          onSettled: () => setBusy(false),
        },
      );
    } catch (e) {
      setBusy(false);
      setError((e as Error).message);
    }
  };
  return (
    <Shell
      title="Record an expense"
      onClose={onClose}
      onSubmit={() => void save()}
      busy={busy || record.isPending}
      submit="Save"
      error={error ?? (record.error && !Object.keys(errs).length ? record.error.message : null)}
    >
      {setup.data && !cats.length ? (
        <p className="text-sm text-warning">Add categories first under Categories &amp; limit.</p>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" error={errs.spentOn}>
          {(p) => (
            <DateInput
              {...p}
              max={todayIst()}
              value={f.spentOn}
              onChange={(value) => set('spentOn')({ target: { value } })}
            />
          )}
        </Field>
        <Field label="Amount, ₹" error={errs.amountPaise}>
          {(p) => <Input {...p} inputMode="decimal" value={f.amount} onChange={set('amount')} />}
        </Field>
      </div>
      <Field label="Category" error={errs.categoryId}>
        {(p) => (
          <Select {...p} value={f.categoryId} onChange={set('categoryId')}>
            <option value="">Choose…</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Paid to" error={errs.payee}>
        {(p) => <Input {...p} maxLength={120} value={f.payee} onChange={set('payee')} />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Paid by" error={errs.mode}>
          {(p) => (
            <Select {...p} value={f.mode} onChange={set('mode')}>
              <option value="cash">Cash</option>
              <option value="bank">Bank transfer</option>
              <option value="upi">UPI</option>
              <option value="cheque">Cheque</option>
            </Select>
          )}
        </Field>
        {f.mode !== 'cash' ? (
          <Field label={f.mode === 'cheque' ? 'Cheque number' : 'Reference'} error={errs.ref}>
            {(p) => <Input {...p} maxLength={40} value={f.ref} onChange={set('ref')} />}
          </Field>
        ) : null}
      </div>
      <Field label="What for (optional)" error={errs.description}>
        {(p) => (
          <Input {...p} maxLength={300} value={f.description} onChange={set('description')} />
        )}
      </Field>
      <Field label="Bill (photo or PDF, optional)">
        {(p) => (
          <Input
            {...p}
            type="file"
            accept="image/jpeg,image/png,application/pdf"
            onChange={(e) => setBill(e.target.files?.[0] ?? null)}
          />
        )}
      </Field>
    </Shell>
  );
}

function ReasonDialog({
  e,
  kind,
  onClose,
}: {
  e: Expense;
  kind: 'decline' | 'cancel';
  onClose: () => void;
}) {
  const { decline, cancel } = useExpenseActions();
  const m = kind === 'decline' ? decline : cancel;
  const [text, setText] = useState('');
  const errs = fieldErrors(m.error);
  return (
    <Shell
      title={kind === 'decline' ? 'Decline this expense?' : 'Cancel this expense?'}
      description={`${e.payee} · ${formatPaise(e.amountPaise)}. It stays on the list, marked ${kind === 'decline' ? 'declined' : 'cancelled'}.`}
      onClose={onClose}
      onSubmit={() =>
        kind === 'decline'
          ? decline.mutate({ id: e.id, note: text.trim() }, { onSuccess: onClose })
          : cancel.mutate({ id: e.id, reason: text.trim() }, { onSuccess: onClose })
      }
      busy={m.isPending}
      submit={kind === 'decline' ? 'Decline' : 'Cancel expense'}
      error={m.error && !Object.keys(errs).length ? m.error.message : null}
    >
      <Field label="Why" error={errs.note ?? errs.reason}>
        {(p) => (
          <Input {...p} maxLength={300} value={text} onChange={(x) => setText(x.target.value)} />
        )}
      </Field>
    </Shell>
  );
}
