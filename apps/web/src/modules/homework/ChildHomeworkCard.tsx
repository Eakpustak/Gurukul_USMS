import { ChevronRight, NotebookPen } from 'lucide-react';
import { useState } from 'react';
import { HOMEWORK_MARK_LABEL, type ChildHomework } from '@usms/shared';
import { Badge, Card, ErrorState, Skeleton, cn } from '@usms/ui';
import type { ChildCardProps } from '../../app/module-kit';
import { useChildHomework } from './api';
import { dueLabel } from './dates';
import { HandInDialog } from './HandInDialog';
import { MARK_TONE } from './HandInsDialog';

const SHOWN = 5;

type Item = ChildHomework['data'][number];

function Status({ h, today }: { h: Item; today: string }) {
  if (h.handIn?.status === 'reviewed' && h.handIn.mark)
    return <Badge tone={MARK_TONE[h.handIn.mark]}>{HOMEWORK_MARK_LABEL[h.handIn.mark]}</Badge>;
  if (h.handIn?.returned) return <Badge tone="warning">Redo</Badge>;
  if (h.handIn?.status === 'handed_in')
    return (
      <Badge tone={h.handIn.late ? 'warning' : 'success'}>
        {h.handIn.late ? 'Late' : 'Handed in'}
      </Badge>
    );
  if (h.dueOn < today)
    return <span className="shrink-0 text-xs text-muted">Was due {dueLabel(h.dueOn, today)}</span>;
  return (
    <Badge tone={h.dueOn === today ? 'warning' : 'neutral'}>
      Due {h.dueOn === today ? 'today' : dueLabel(h.dueOn, today).replace('Tomorrow', 'tomorrow')}
    </Badge>
  );
}

/**
 * Parent home card: the child's homework, due soonest first, then the last 14 days. Tapping one
 * opens it to read the details and hand it in (slice 2).
 */
export default function ChildHomeworkCard({ studentId, firstName }: ChildCardProps) {
  const q = useChildHomework(studentId);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  if (q.isError) {
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  }
  if (!q.data) return <Skeleton className="h-40" aria-busy />;
  const { today, data } = q.data;
  const items = all ? data : data.slice(0, SHOWN);

  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="flex items-center gap-2 text-sm font-medium text-muted">
        <NotebookPen className="size-4" aria-hidden /> Homework
      </h2>
      {items.length ? (
        <ul className="flex flex-col divide-y divide-border">
          {items.map((h) => (
            <li key={h.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 py-2 text-left"
                onClick={() => setOpen(h.id)}
              >
                <span className="min-w-0 flex-1">
                  <span className={cn('block truncate', h.dueOn < today && 'text-muted')}>
                    {h.title}
                  </span>
                  <span className="text-xs text-muted">
                    {h.subjectName}
                    {h.handIn?.returned
                      ? ' · sent back to redo'
                      : h.handIn?.status === 'draft'
                        ? ' · not handed in yet'
                        : h.closed && !h.handIn
                          ? ' · closed'
                          : ''}
                  </span>
                </span>
                <Status h={h} today={today} />
                <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No homework for {firstName} in the last two weeks.</p>
      )}
      {data.length > SHOWN ? (
        <button
          type="button"
          className="self-start text-[0.929rem] text-brand-text hover:underline"
          onClick={() => setAll((x) => !x)}
        >
          {all ? 'Show less' : `Show all ${data.length}`}
        </button>
      ) : null}
      <HandInDialog
        studentId={studentId}
        firstName={firstName}
        homeworkId={open}
        onClose={() => setOpen(null)}
      />
    </Card>
  );
}
