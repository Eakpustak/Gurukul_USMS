import {
  Banknote,
  CheckCircle2,
  FileDown,
  HandCoins,
  Landmark,
  Pencil,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { useState } from 'react';
import {
  formatPaise,
  parseRupees,
  todayIst,
  type PayMode,
  type PayRunLine,
  type PayRunView,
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
  DateInput,
  Select,
  TableScroll,
} from '@usms/ui';
import { downloadFile, openPdf } from '../../../lib/documents';
import { usePayrollActions, useRun } from '../api';
import { fieldErrors } from '../errors';
import { PayrollTabs } from './PayrollTabs';
import { Shell } from './Shell';

const days = (halves: number) => (halves % 2 ? `${(halves - 1) / 2}½` : String(halves / 2));
const monthLong = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
const tone = { draft: 'warning', approved: 'success', paid: 'neutral' } as const;
const word = { draft: 'Draft', approved: 'Approved', paid: 'Paid' } as const;
const modeWord = { bank: 'Bank', cash: 'Cash', cheque: 'Cheque' } as const;

/** A month's payroll: prepare, TDS, approve, payslips (payroll slice 3). */
export default function RunPage() {
  const [month, setMonth] = useState(todayIst().slice(0, 7));
  const run = useRun(month);
  const { prepareRun, approveRun } = usePayrollActions();
  const [editing, setEditing] = useState<PayRunLine | null>(null);
  const [reopening, setReopening] = useState(false);
  const [paying, setPaying] = useState(false);
  const d = run.data;
  const r = d?.run ?? null;
  const fail = (e: Error) => toast.error(e.message);
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Payroll"
        actions={
          <label className="flex items-center gap-2 text-sm">
            Month
            <Input
              type="month"
              className="w-40 touch:w-52"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
            />
          </label>
        }
      >
        {r
          ? `${monthLong(month)} · ${r.totals.staff} staff · earned ${formatPaise(r.totals.earnedPaise)} · net pay ${formatPaise(r.totals.netPaise)}`
          : 'Each month’s pay, from salaries and leave without pay.'}
      </PageHeader>
      <PayrollTabs />
      {run.isError ? (
        <ErrorState detail={run.error.message} onRetry={() => void run.refetch()} />
      ) : !d ? (
        <Skeleton className="h-64" aria-busy />
      ) : !r ? (
        <EmptyState
          icon={<Banknote aria-hidden />}
          title={`${monthLong(month)} isn’t prepared yet`}
        >
          {d.canPrepare ? (
            <Button
              variant="primary"
              loading={prepareRun.isPending}
              onClick={() =>
                prepareRun.mutate(month, {
                  onSuccess: () => toast.success('Month prepared'),
                  onError: fail,
                })
              }
            >
              Prepare {monthLong(month)}
            </Button>
          ) : (
            'The accountant prepares the month; then you approve it here.'
          )}
        </EmptyState>
      ) : (
        <>
          <Card className="flex flex-wrap items-center gap-3 p-4">
            <Badge tone={tone[r.status]}>{word[r.status]}</Badge>
            <span className="text-sm text-muted">
              {r.status === 'draft'
                ? `Prepared by ${r.preparedBy ?? '—'}; the principal approves it, then it’s locked.`
                : `Approved by ${r.approvedBy ?? '—'} on ${new Date(r.approvedAt!).toLocaleDateString('en-IN')}.`}
              {r.reopenReason && r.status === 'draft' ? ` Reopened: ${r.reopenReason}` : ''}
            </span>
            <div className="ml-auto flex flex-wrap gap-2">
              {r.status === 'draft' && d.canPrepare ? (
                <Button
                  variant="outline"
                  loading={prepareRun.isPending}
                  onClick={() =>
                    prepareRun.mutate(month, {
                      onSuccess: () => toast.success('Worked out again'),
                      onError: fail,
                    })
                  }
                >
                  <RefreshCw aria-hidden /> Work out again
                </Button>
              ) : null}
              {r.status === 'draft' && d.canApprove ? (
                <Button
                  variant="primary"
                  loading={approveRun.isPending}
                  onClick={() =>
                    approveRun.mutate(r.id, {
                      onSuccess: () => toast.success('Approved: staff can see their payslips'),
                      onError: fail,
                    })
                  }
                >
                  <CheckCircle2 aria-hidden /> Approve
                </Button>
              ) : null}
              {r.status === 'approved' && d.canApprove ? (
                <Button variant="outline" onClick={() => setReopening(true)}>
                  <RotateCcw aria-hidden /> Reopen
                </Button>
              ) : null}
              {r.status !== 'draft' ? (
                <Button
                  variant="outline"
                  onClick={() => void openPdf(`/payroll/runs/${r.id}/payslips.pdf`).catch(fail)}
                >
                  <FileDown aria-hidden /> All payslips
                </Button>
              ) : null}
              {r.status === 'approved' && d.canPay ? (
                <>
                  <Button
                    variant="outline"
                    onClick={() =>
                      void downloadFile(
                        `/payroll/runs/${r.id}/bank.csv`,
                        `salary-${month}-bank.csv`,
                      ).catch(fail)
                    }
                  >
                    <Landmark aria-hidden /> Bank file
                  </Button>
                  <Button variant="primary" onClick={() => setPaying(true)}>
                    <HandCoins aria-hidden /> Mark paid
                  </Button>
                </>
              ) : null}
            </div>
          </Card>
          {r.missing.length ? (
            <p role="status" className="text-sm text-warning">
              Not on this month yet: {r.missing.map((x) => x.name).join(', ')}. Work it out again to
              add them.
            </p>
          ) : null}
          {r.noSalary.length ? (
            <p className="text-sm text-muted">
              No salary, so not paid by this run: {r.noSalary.map((x) => x.name).join(', ')}.
            </p>
          ) : null}
          <Lines d={d} onEdit={setEditing} />
          <Totals d={d} />
        </>
      )}
      {editing ? <LineDialog line={editing} onClose={() => setEditing(null)} /> : null}
      {reopening && r ? <ReopenDialog id={r.id} onClose={() => setReopening(false)} /> : null}
      {paying && d?.run ? <PayDialog d={d} onClose={() => setPaying(false)} /> : null}
    </div>
  );
}

function Lines({ d, onEdit }: { d: PayRunView; onEdit: (l: PayRunLine) => void }) {
  const r = d.run!;
  const canEdit = r.status === 'draft' && d.canPrepare;
  return (
    <Card className="overflow-hidden p-0">
      <TableScroll>
        <table className="table-cards w-full text-sm">
          <thead className="text-left text-muted">
            <tr className="border-b border-border">
              <th className="px-4 py-2 font-medium">Staff</th>
              <th className="px-4 py-2 text-right font-medium">Without pay</th>
              <th className="px-4 py-2 text-right font-medium">Earned</th>
              <th className="px-4 py-2 text-right font-medium">PF · ESI · PT</th>
              <th className="px-4 py-2 text-right font-medium">TDS</th>
              <th className="px-4 py-2 text-right font-medium">Deductions</th>
              <th className="px-4 py-2 text-right font-medium">Net pay</th>
              {r.status !== 'draft' ? <th className="px-4 py-2 font-medium">Paid</th> : null}
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {d.lines.map((l) => (
              <tr key={l.id} className="border-b border-border/70 last:border-0">
                <td className="px-4 py-2">
                  <div className="font-medium">{l.staff.name}</div>
                  <div className="text-xs text-muted">
                    {[l.staff.designation, l.staff.employeeCode, l.note]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </td>
                <td data-label="Without pay" className="px-4 py-2 text-right tabular-nums">
                  {l.unpaidHalves ? (
                    <>
                      {days(l.unpaidHalves)} d
                      <div className="text-xs text-muted">−{formatPaise(l.lwpPaise)}</div>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td data-label="Earned" className="px-4 py-2 text-right tabular-nums">
                  {formatPaise(l.earnedPaise)}
                </td>
                <td
                  data-label="PF · ESI · PT"
                  className="px-4 py-2 text-right text-xs tabular-nums"
                >
                  {[l.pfPaise, l.esiPaise, l.ptPaise]
                    .map((v) => (v ? formatPaise(v) : '—'))
                    .join(' · ')}
                  {l.ptTyped ? <div className="text-muted">PT typed</div> : null}
                </td>
                <td data-label="TDS" className="px-4 py-2 text-right tabular-nums">
                  {l.tdsPaise ? formatPaise(l.tdsPaise) : '—'}
                </td>
                <td data-label="Deductions" className="px-4 py-2 text-right tabular-nums">
                  {formatPaise(l.deductionsPaise)}
                </td>
                <td data-label="Net pay" className="px-4 py-2 text-right font-medium tabular-nums">
                  {formatPaise(l.netPaise)}
                </td>
                {r.status !== 'draft' ? (
                  <td data-label="Paid" className="px-4 py-2 text-xs">
                    {l.paid ? (
                      <>
                        {modeWord[l.paid.mode]}
                        {l.paid.ref ? ` · ${l.paid.ref}` : ''}
                        <div className="text-muted">
                          {new Date(`${l.paid.paidOn}T00:00:00Z`).toLocaleDateString('en-IN', {
                            timeZone: 'UTC',
                          })}
                        </div>
                      </>
                    ) : (
                      <Badge tone="warning">Not yet</Badge>
                    )}
                  </td>
                ) : null}
                <td className="px-4 py-2 text-right whitespace-nowrap">
                  {canEdit ? (
                    <Button size="sm" variant="ghost" onClick={() => onEdit(l)}>
                      <Pencil aria-hidden /> TDS
                    </Button>
                  ) : r.status !== 'draft' ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Payslip of ${l.staff.name}`}
                      onClick={() =>
                        void openPdf(
                          `/payroll/runs/${r.id}/payslips.pdf?staffId=${l.staff.id}`,
                        ).catch((e: Error) => toast.error(e.message))
                      }
                    >
                      <FileDown aria-hidden /> Payslip
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </Card>
  );
}

function Totals({ d }: { d: PayRunView }) {
  const t = d.run!.totals;
  const items: Array<[string, number]> = [
    ['Monthly gross', t.grossPaise],
    ['Cut for days without pay', t.lwpPaise],
    ['PF', t.pfPaise],
    ['ESI', t.esiPaise],
    ['Professional Tax', t.ptPaise],
    ['TDS', t.tdsPaise],
    ['Net pay', t.netPaise],
    ['School’s PF + ESI on top', t.employerPaise],
  ];
  return (
    <Card className="p-4">
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {items.map(([k, v]) => (
          <div key={k}>
            <dt className="text-muted">{k}</dt>
            <dd className={k === 'Net pay' ? 'font-semibold tabular-nums' : 'tabular-nums'}>
              {formatPaise(v)}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function LineDialog({ line, onClose }: { line: PayRunLine; onClose: () => void }) {
  const { updateRunLine } = usePayrollActions();
  const [tds, setTds] = useState(line.tdsPaise ? String(line.tdsPaise / 100) : '');
  const [pt, setPt] = useState(line.ptTyped ? String(line.ptPaise / 100) : '');
  const [note, setNote] = useState(line.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const errs = fieldErrors(updateRunLine.error);
  const save = () => {
    const tdsPaise = tds.trim() ? parseRupees(tds) : 0;
    const ptPaise = pt.trim() ? parseRupees(pt) : null;
    if (tdsPaise == null || (pt.trim() && ptPaise == null)) {
      setError('Enter amounts in ₹');
      return;
    }
    setError(null);
    updateRunLine.mutate(
      { id: line.id, body: { tdsPaise, ptPaise, note: note.trim() || null } },
      { onSuccess: onClose },
    );
  };
  return (
    <Shell
      title={`${line.staff.name}: this month`}
      description={`Earned ${formatPaise(line.earnedPaise)}.`}
      onClose={onClose}
      onSubmit={save}
      busy={updateRunLine.isPending}
      submit="Save"
      error={
        error ??
        (updateRunLine.error && !Object.keys(errs).length ? updateRunLine.error.message : null)
      }
    >
      <Field label="Income tax (TDS), ₹" error={errs.tdsPaise}>
        {(p) => (
          <Input {...p} inputMode="decimal" value={tds} onChange={(e) => setTds(e.target.value)} />
        )}
      </Field>
      <Field
        label="Professional Tax this month, ₹"
        hint="Empty = from your slabs. Type it for a month that differs, e.g. February."
      >
        {(p) => (
          <Input {...p} inputMode="decimal" value={pt} onChange={(e) => setPt(e.target.value)} />
        )}
      </Field>
      <Field label="Note (on this month only)">
        {(p) => (
          <Input {...p} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        )}
      </Field>
    </Shell>
  );
}

function ReopenDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { reopenRun } = usePayrollActions();
  const [reason, setReason] = useState('');
  const errs = fieldErrors(reopenRun.error);
  return (
    <Shell
      title="Reopen this month?"
      description="It goes back to draft for the accountant to correct, then you approve it again."
      onClose={onClose}
      onSubmit={() => reopenRun.mutate({ id, reason: reason.trim() }, { onSuccess: onClose })}
      busy={reopenRun.isPending}
      submit="Reopen"
      error={reopenRun.error && !Object.keys(errs).length ? reopenRun.error.message : null}
    >
      <Field label="Why" error={errs.reason}>
        {(p) => (
          <Input
            {...p}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </Field>
    </Shell>
  );
}

/** Marks unpaid people paid: bank (with UTR), cheque (number) or cash, on one date. */
function PayDialog({ d, onClose }: { d: PayRunView; onClose: () => void }) {
  const { payRun } = usePayrollActions();
  const unpaid = d.lines.filter((l) => !l.paid);
  const [paidOn, setPaidOn] = useState(todayIst());
  const [rows, setRows] = useState(() =>
    Object.fromEntries(
      unpaid.map((l) => [
        l.id,
        { on: true, mode: (l.bankLast4 ? 'bank' : 'cash') as PayMode, ref: '' },
      ]),
    ),
  );
  const errs = fieldErrors(payRun.error);
  const chosen = unpaid.filter((l) => rows[l.id]!.on);
  const set = (id: string, v: Partial<(typeof rows)[string]>) =>
    setRows({ ...rows, [id]: { ...rows[id]!, ...v } });
  return (
    <Shell
      wide
      title="Mark paid"
      description="Tick who was paid, how, and the transfer reference or cheque number."
      onClose={onClose}
      onSubmit={() =>
        payRun.mutate(
          {
            id: d.run!.id,
            body: {
              paidOn,
              lines: chosen.map((l) => ({
                lineId: l.id,
                mode: rows[l.id]!.mode,
                ref: rows[l.id]!.mode === 'cash' ? null : rows[l.id]!.ref.trim() || null,
              })),
            },
          },
          {
            onSuccess: () => {
              toast.success(`${chosen.length} marked paid`);
              onClose();
            },
          },
        )
      }
      busy={payRun.isPending}
      submit={`Mark ${chosen.length} paid`}
      error={payRun.error && !Object.keys(errs).length ? payRun.error.message : null}
    >
      <Field label="Paid on" error={errs.paidOn}>
        {(p) => (
          <DateInput {...p} max={todayIst()} value={paidOn} onChange={(iso) => setPaidOn(iso)} />
        )}
      </Field>
      <div className="flex max-h-80 flex-col divide-y divide-border overflow-y-auto">
        {unpaid.map((l) => {
          const x = rows[l.id]!;
          const at = chosen.indexOf(l);
          return (
            <div key={l.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <label className="flex min-w-40 flex-1 items-center gap-2">
                <input
                  type="checkbox"
                  checked={x.on}
                  onChange={(e) => set(l.id, { on: e.target.checked })}
                />
                <span>
                  {l.staff.name}
                  <span className="block text-xs text-muted tabular-nums">
                    {formatPaise(l.netPaise)}
                    {l.bankLast4 ? ` · •••• ${l.bankLast4}` : ' · no bank details'}
                  </span>
                </span>
              </label>
              <Select
                aria-label={`How ${l.staff.name} was paid`}
                value={x.mode}
                disabled={!x.on}
                onChange={(e) => set(l.id, { mode: e.target.value as PayMode })}
              >
                <option value="bank">Bank transfer</option>
                <option value="cheque">Cheque</option>
                <option value="cash">Cash</option>
              </Select>
              {x.mode !== 'cash' ? (
                <Input
                  aria-label={x.mode === 'bank' ? 'Transfer reference (UTR)' : 'Cheque number'}
                  placeholder={x.mode === 'bank' ? 'UTR' : 'Cheque no.'}
                  className="w-36"
                  maxLength={40}
                  disabled={!x.on}
                  value={x.ref}
                  onChange={(e) => set(l.id, { ref: e.target.value })}
                />
              ) : null}
              {at >= 0 && errs[`lines.${at}.ref`] ? (
                <span className="w-full text-xs text-danger">{errs[`lines.${at}.ref`]}</span>
              ) : null}
            </div>
          );
        })}
      </div>
    </Shell>
  );
}
