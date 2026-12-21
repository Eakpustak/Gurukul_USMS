import { t } from '../../lib/i18n';
import { ChevronDown, FileText } from 'lucide-react';
import {
  EXAMS_FLAGS,
  RESULT_OUTCOME_LABEL,
  type ChildResults,
  type ResultOutcome,
} from '@usms/shared';
import { Badge, Button, Card, ErrorState, Skeleton, toast } from '@usms/ui';
import type { ChildCardProps } from '../../app/module-kit';
import { useFlag } from '../../lib/bootstrap';
import { formatDate } from '../../lib/format';
import { openPdf } from '../../lib/documents';
import { useChildResults } from './api';

const OUTCOME_TONE: Record<ResultOutcome, 'success' | 'warning' | 'danger' | 'neutral'> = {
  pass: 'success',
  compartment: 'warning',
  fail: 'danger',
  pending: 'neutral',
};
const pct = (n: number) => `${n.toFixed(2).replace(/\.?0+$/, '')} %`;

/** Parent home card (exams slice 6): the child's published results. Mobile first (360 px). */
export default function ChildResultsCard({ studentId, firstName }: ChildCardProps) {
  // Shown only once the school shares results with parents.
  if (!useFlag(EXAMS_FLAGS.parentResults)) return null;
  return <ResultsCard studentId={studentId} firstName={firstName} />;
}

function ResultsCard({ studentId, firstName }: ChildCardProps) {
  const q = useChildResults(studentId);
  if (q.isError)
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!q.data) return <Skeleton className="h-32" aria-busy />;
  const d = q.data;

  return (
    <Card className="flex flex-col gap-3 p-5" aria-labelledby={`results-${studentId}`}>
      <div>
        <h2 id={`results-${studentId}`} className="text-lg font-semibold">
          {t('Results')}
          {d.year ? ` · ${d.year.label}` : ''}
        </h2>
        <p className="text-sm text-muted">{t('{name}’s exam results', { name: firstName })}</p>
      </div>
      {!d.results.length ? (
        <p className="text-sm text-muted">
          {t('No results yet. You’ll be told here when the school publishes them.')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {d.results.map((r) => (
            <li key={r.id}>
              <ResultItem result={r} studentId={studentId} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ResultItem({
  result: r,
  studentId,
}: {
  result: ChildResults['results'][number];
  studentId: string;
}) {
  return (
    <details className="group rounded-[10px] border border-border">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-3 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-col">
          <span className="font-medium">{r.name}</span>
          <span className="text-xs text-muted">
            {r.classLabel} · {t('out on {date}', { date: formatDate(r.publishedAt.slice(0, 10)) })}
          </span>
        </span>
        <span className="flex items-center gap-2">
          {r.percent !== null ? (
            <span className="shrink-0 whitespace-nowrap text-right tabular-nums">
              <span className="block font-semibold">{pct(r.percent)}</span>
              {r.grade ? <span className="block text-xs text-muted">{r.grade}</span> : null}
            </span>
          ) : null}
          {r.outcome ? (
            <Badge tone={OUTCOME_TONE[r.outcome]}>{t(RESULT_OUTCOME_LABEL[r.outcome])}</Badge>
          ) : null}
          <ChevronDown
            className="size-4 text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden
          />
        </span>
      </summary>
      <table className="w-full border-t border-border text-sm">
        <caption className="sr-only">{t('{name}: subjects', { name: r.name })}</caption>
        <tbody>
          {r.subjects.map((s, i) => {
            const c = r.cells[i]!;
            const shown =
              c.percent === null
                ? (c.code ?? '—')
                : r.singleExam
                  ? c.code === 'AB'
                    ? 'AB'
                    : `${c.marks} / ${c.maxMarks}`
                  : pct(c.percent);
            return (
              <tr key={s.id} className="border-t border-border first:border-t-0">
                <th scope="row" className="px-3 py-2 text-left font-normal">
                  {s.name}
                </th>
                <td
                  className={`px-3 py-2 text-right tabular-nums ${c.failed ? 'font-medium text-danger' : ''}`}
                >
                  {shown}
                  {c.failed ? <span className="sr-only"> {t('(below pass)')}</span> : null}
                </td>
                <td className="w-12 px-3 py-2 text-right text-muted">{c.grade ?? ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {r.outcome === 'compartment' ? (
        <p className="border-t border-border p-3 text-sm text-muted">
          {r.failedSubjects === 1
            ? t('Compartment in 1 subject: the school will share the next steps.')
            : t('Compartment in {n} subjects: the school will share the next steps.', {
                n: r.failedSubjects,
              })}
        </p>
      ) : null}
      <div className="border-t border-border p-3">
        <Button
          size="sm"
          variant="outline"
          className="w-full sm:w-auto"
          onClick={() =>
            void openPdf(`/exams/children/${studentId}/results/${r.id}/report-card.pdf`).catch(
              (e: Error) => toast.error(t('Report card not opened'), { description: e.message }),
            )
          }
        >
          <FileText aria-hidden /> {t('Report card (PDF)')}
        </Button>
      </div>
    </details>
  );
}
