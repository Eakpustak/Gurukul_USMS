import { FileDown, ReceiptText } from 'lucide-react';
import { formatPaise } from '@usms/shared';
import { Button, Card, EmptyState, ErrorState, Skeleton, toast } from '@usms/ui';
import { openPdf } from '../../../lib/documents';
import { useMyPayslips } from '../api';

const monthLong = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** A staff member's own payslips, once each month is approved (payroll slice 3). */
export default function MyPayslipsPage() {
  const mine = useMyPayslips();
  const d = mine.data;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4 md:p-6">
      <header>
        <h1 className="text-xl font-semibold">My payslips</h1>
        <p className="text-sm text-muted">
          Each month’s payslip appears once the principal approves it.
        </p>
      </header>
      {mine.isError ? (
        <ErrorState detail={mine.error.message} onRetry={() => void mine.refetch()} />
      ) : !d ? (
        <Skeleton className="h-40" aria-busy />
      ) : !d.staff ? (
        <EmptyState icon={<ReceiptText aria-hidden />} title="Not linked to a staff record">
          Ask the office to link your login to your staff record.
        </EmptyState>
      ) : !d.data.length ? (
        <EmptyState icon={<ReceiptText aria-hidden />} title="No payslips yet">
          They appear here once a month’s payroll is approved.
        </EmptyState>
      ) : (
        <Card className="divide-y divide-border p-0">
          {d.data.map((p) => (
            <div key={p.runId} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-40 flex-1">
                <div className="font-medium">{monthLong(p.month)}</div>
                <div className="text-xs text-muted tabular-nums">
                  Earned {formatPaise(p.earnedPaise)} · deductions {formatPaise(p.deductionsPaise)}
                </div>
              </div>
              <div className="font-semibold tabular-nums">{formatPaise(p.netPaise)}</div>
              <Button
                size="sm"
                variant="outline"
                aria-label={`Payslip for ${monthLong(p.month)}`}
                onClick={() =>
                  void openPdf(`/payroll/my/payslips/${p.runId}.pdf`).catch((e: Error) =>
                    toast.error(e.message),
                  )
                }
              >
                <FileDown aria-hidden /> Payslip
              </Button>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
