import { NotebookPen } from 'lucide-react';
import { useState } from 'react';
import { Badge, Card, ErrorState, Skeleton, cn } from '@usms/ui';
import type { ChildCardProps } from '../../app/module-kit';
import { useChildHomework } from './api';
import { dueLabel } from './dates';

const SHOWN = 5;

/** Parent home card: the child's homework, due soonest first, then the last 14 days. */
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
          {items.map((h) => {
            const past = h.dueOn < today;
            const expanded = open === h.id;
            return (
              <li key={h.id} className="py-2 first:pt-0 last:pb-0">
                <button
                  type="button"
                  className="flex w-full items-baseline gap-3 text-left"
                  aria-expanded={h.details ? expanded : undefined}
                  onClick={() => h.details && setOpen(expanded ? null : h.id)}
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn('block', past && 'text-muted')}>{h.title}</span>
                    <span className="text-xs text-muted">{h.subjectName}</span>
                  </span>
                  {past ? (
                    <span className="shrink-0 text-xs text-muted">
                      Was due {dueLabel(h.dueOn, today)}
                    </span>
                  ) : (
                    <Badge tone={h.dueOn === today ? 'warning' : 'neutral'}>
                      Due{' '}
                      {h.dueOn === today
                        ? 'today'
                        : dueLabel(h.dueOn, today).replace('Tomorrow', 'tomorrow')}
                    </Badge>
                  )}
                </button>
                {expanded && h.details ? (
                  <p className="mt-2 whitespace-pre-line text-sm text-muted">{h.details}</p>
                ) : null}
              </li>
            );
          })}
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
    </Card>
  );
}
