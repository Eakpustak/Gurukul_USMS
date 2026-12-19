import { t } from '../../lib/i18n';
import { Ticket } from 'lucide-react';
import { EXAMS_FLAGS } from '@usms/shared';
import { Button, Card, ErrorState, Skeleton, toast } from '@usms/ui';
import type { ChildCardProps } from '../../app/module-kit';
import { useFlag } from '../../lib/bootstrap';
import { formatDate } from '../../lib/format';
import { openPdf } from '../../lib/documents';
import { childTicketUrl, useChildHallTickets } from './api';

/** Parent home card (exams slice 9): hall tickets for the child's exams not over yet. */
export default function ChildHallTicketsCard({ studentId, firstName }: ChildCardProps) {
  // Shown only once the school shares hall tickets with parents.
  if (!useFlag(EXAMS_FLAGS.parentHallTickets)) return null;
  return <Tickets studentId={studentId} firstName={firstName} />;
}

function Tickets({ studentId, firstName }: ChildCardProps) {
  const q = useChildHallTickets(studentId);
  if (q.isError)
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!q.data) return <Skeleton className="h-24" aria-busy />;
  // Nothing coming up: no card, rather than an empty one on the home screen.
  if (!q.data.data.length) return null;

  return (
    <Card className="flex flex-col gap-3 p-5" aria-labelledby={`tickets-${studentId}`}>
      <div>
        <h2 id={`tickets-${studentId}`} className="text-lg font-semibold">
          {t('Hall tickets')}
        </h2>
        <p className="text-sm text-muted">
          {t('Print {name}’s ticket for each exam', { name: firstName })}
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {q.data.data.map((x) => (
          <li
            key={x.examId}
            className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border p-3"
          >
            <span className="flex flex-col">
              <span className="font-medium">{x.name}</span>
              <span className="text-sm text-muted">
                {x.firstPaperOn === x.lastPaperOn
                  ? formatDate(x.firstPaperOn)
                  : t('{from} to {to}', {
                      from: formatDate(x.firstPaperOn),
                      to: formatDate(x.lastPaperOn),
                    })}
              </span>
            </span>
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() =>
                void openPdf(childTicketUrl(studentId, x.examId)).catch((e: Error) =>
                  toast.error(t('Hall ticket not opened'), { description: e.message }),
                )
              }
            >
              <Ticket /> {t('Hall ticket (PDF)')}
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
