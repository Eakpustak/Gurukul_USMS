import { useParams } from '@tanstack/react-router';
import { Printer } from 'lucide-react';
import { Button, Card, ErrorState, Skeleton, TableScroll } from '@usms/ui';
import { formatIst } from '../../../lib/format';
import { PrintLetterhead } from '../../../lib/SchoolLogo';
import { useDataCopy } from '../api';
import { printPage } from '../../../lib/documents';

/** A child's data in plain tables, to print for the parent who asked. Opening it is logged. */
export default function CopyPage() {
  const { requestId } = useParams({ strict: false }) as { requestId: string };
  const q = useDataCopy(requestId);
  if (q.isError)
    return (
      <Card>
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!q.data) return <Skeleton className="h-96" />;
  const d = q.data;
  return (
    <div className="flex flex-col gap-6">
      <PrintLetterhead />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">{d.studentName}</h1>
          <p className="text-sm text-muted">
            Admission no. {d.admissionNo} · Information held by the school on {formatIst(d.madeAt)}
          </p>
        </div>
        <Button variant="primary" className="print:hidden" onClick={printPage}>
          <Printer aria-hidden /> Print
        </Button>
      </header>
      <p className="text-sm text-muted print:hidden">
        Covers the register, attendance, fees, marks, diary, health and consents. Copies of the
        photo and documents are on the child’s profile. Homework, library, transport, hostel and
        gate records aren’t included yet; add them by hand if the parent asks.
      </p>
      {d.sections.map((s) => (
        <Card key={s.title} className="overflow-hidden">
          <h2 className="border-b border-border px-5 py-3 font-semibold">{s.title}</h2>
          <TableScroll>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted">
                  {s.columns.map((c) => (
                    <th key={c} scope="col" className="px-5 py-2 font-medium">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {s.rows.map((row, i) => (
                  <tr key={i} className="border-b border-border last:border-0">
                    {row.map((cell, j) => (
                      <td key={j} className="px-5 py-2 align-top whitespace-pre-wrap">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Card>
      ))}
    </div>
  );
}
