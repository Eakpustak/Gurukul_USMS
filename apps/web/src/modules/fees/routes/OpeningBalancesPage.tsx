import { Link } from '@tanstack/react-router';
import { FileSpreadsheet } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  DATA_TOOLS_PERMISSIONS,
  OPENING_BATCH_STATUS_LABEL,
  formatPaise,
  type OpeningBatch,
  type OpeningBatchStatus,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Skeleton,
  toast,
  DateInput,
  TableScroll,
} from '@usms/ui';
import { useAuth } from '../../../lib/auth';
import { useCan } from '../../../lib/bootstrap';
import { formatDate, formatIst } from '../../../lib/format';
import { useCancelOpening, useDecideOpening, useOpeningBatches, useSetOpeningDue } from '../api';

const IMPORT: string = '/fees/opening-balances/import';
const ROWS_SHOWN = 12;
const TONE: Record<OpeningBatchStatus, 'warning' | 'success' | 'danger' | 'outline'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'outline',
};

/**
 * Fees → Opening balances (slice 16): balances brought in from the school's old register
 * through Data tools. Each import is a batch the principal approves; owed amounts become an
 * "Opening balance" due (never fined), negative amounts become credit.
 */
export default function OpeningBalancesPage() {
  const q = useOpeningBatches();
  const canUpload = useCan(DATA_TOOLS_PERMISSIONS.importCreate);
  const l = q.data;
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Opening balances</h1>
          <p className="text-muted">
            Starting mid-year? Bring in what each student still owes from your old register, or
            money paid ahead. Once per student and year; the principal approves each batch.
          </p>
        </div>
        {l?.canImport && canUpload ? (
          <Button asChild size="sm">
            <Link to={IMPORT}>
              <FileSpreadsheet /> Import from Excel
            </Link>
          </Button>
        ) : null}
      </header>
      {q.isError ? (
        <Card className="p-5">
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        </Card>
      ) : !l ? (
        <Skeleton className="h-48" />
      ) : l.data.length === 0 ? (
        <Card>
          <EmptyState icon={<FileSpreadsheet aria-hidden />} title="No opening balances yet">
            Import a file with admission no. and amount for each student.
          </EmptyState>
        </Card>
      ) : (
        l.data.map((b) => (
          <Batch key={b.id} b={b} canImport={l.canImport} canApprove={l.canApprove} />
        ))
      )}
    </div>
  );
}

function Batch({
  b,
  canImport,
  canApprove,
}: {
  b: OpeningBatch;
  canImport: boolean;
  canApprove: boolean;
}) {
  const me = useAuth().user?.id;
  const mine = b.requestedById === me;
  const [dueOn, setDueOn] = useState(b.dueOn);
  const [all, setAll] = useState(false);
  const setDue = useSetOpeningDue();
  const decide = useDecideOpening();
  const cancel = useCancelOpening();
  useEffect(() => setDueOn(b.dueOn), [b.dueOn]);
  const pending = b.status === 'pending';
  const rows = all ? b.rows : b.rows.slice(0, ROWS_SHOWN);

  const act = (decision: 'approve' | 'reject') =>
    decide.mutate(
      { id: b.id, body: { decision } },
      {
        onSuccess: (r) =>
          toast.success(
            decision === 'approve'
              ? `Applied for ${r.rows.filter((x) => x.status === 'applied').length} students`
              : 'Declined',
          ),
        onError: (err) => toast.error('Not saved', { description: err.message }),
      },
    );

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            {b.rows.length} student{b.rows.length === 1 ? '' : 's'} · {b.year.label}
            <Badge tone={TONE[b.status]}>{OPENING_BATCH_STATUS_LABEL[b.status]}</Badge>
          </h2>
          <p className="text-sm text-muted">
            {formatPaise(b.owedPaise)} owed, due {formatDate(b.dueOn)} ·{' '}
            {formatPaise(b.creditPaise)} credit · imported by {b.requestedBy ?? 'someone'},{' '}
            {formatIst(b.createdAt)}
            {b.decidedBy ? ` · ${b.decidedBy}${b.decisionNote ? `: “${b.decisionNote}”` : ''}` : ''}
          </p>
        </div>
        {pending ? (
          <div className="flex flex-wrap items-end gap-2">
            {canImport ? (
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-muted">Owed amounts due on</span>
                <span className="flex gap-2">
                  <DateInput value={dueOn} onChange={(iso) => setDueOn(iso)} className="h-9 w-40" />
                  {dueOn !== b.dueOn ? (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={setDue.isPending}
                      onClick={() =>
                        setDue.mutate(
                          { id: b.id, dueOn },
                          {
                            onSuccess: () => toast.success('Due date saved'),
                            onError: (err) =>
                              toast.error('Not saved', { description: err.message }),
                          },
                        )
                      }
                    >
                      Save
                    </Button>
                  ) : null}
                </span>
              </label>
            ) : null}
            {canApprove && !mine ? (
              <>
                <Button size="sm" loading={decide.isPending} onClick={() => act('approve')}>
                  Approve and apply
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={decide.isPending}
                  onClick={() => act('reject')}
                >
                  Decline
                </Button>
              </>
            ) : null}
            {mine || canApprove ? (
              <Button
                size="sm"
                variant="ghost"
                loading={cancel.isPending}
                onClick={() =>
                  cancel.mutate(b.id, {
                    onSuccess: () => toast.success('Withdrawn'),
                    onError: (err) => toast.error('Not withdrawn', { description: err.message }),
                  })
                }
              >
                Withdraw
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <TableScroll>
        <table className="table-cards w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="h-9 pr-4 font-medium">Student</th>
              <th className="h-9 pr-4 text-right font-medium">Owes</th>
              <th className="h-9 pr-4 text-right font-medium">Credit</th>
              <th className="h-9 font-medium">Note</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.studentId} className="border-b border-border/70 last:border-0">
                <td className="h-10 pr-4">
                  <span className="font-medium">{r.name}</span>
                  <span className="ml-2 text-xs text-muted">
                    {r.admissionNo}
                    {r.classLabel ? ` · ${r.classLabel}` : ''}
                  </span>
                  {r.status === 'skipped' ? (
                    <Badge tone="outline" className="ml-2">
                      Skipped: already had one
                    </Badge>
                  ) : null}
                </td>
                <td data-label="Owes" className="pr-4 text-right tabular">
                  {r.amountPaise > 0 ? formatPaise(r.amountPaise) : '—'}
                </td>
                <td data-label="Credit" className="pr-4 text-right tabular">
                  {r.amountPaise < 0 ? formatPaise(-r.amountPaise) : '—'}
                </td>
                <td data-label="Note" className="text-muted">
                  {r.note ?? ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      {b.rows.length > ROWS_SHOWN ? (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show all ${b.rows.length}`}
        </Button>
      ) : null}
    </Card>
  );
}
