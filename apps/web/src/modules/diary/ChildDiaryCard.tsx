import { t } from '../../lib/i18n';
import { BookOpenText, CircleCheck, NotebookPen } from 'lucide-react';
import { useState } from 'react';
import { DIARY_LINE_KIND_LABEL } from '@usms/shared';
import { Badge, Button, Card, ErrorState, Skeleton, cn, toast } from '@usms/ui';
import type { ChildCardProps } from '../../app/module-kit';
import { useChildDiary, useDiarySeen } from './api';
import { dayLabel } from './dates';

/** Parent home card: the class diary of the child's section, newest day first (last 7 days). */
export default function ChildDiaryCard({ studentId, firstName, embedded }: ChildCardProps) {
  const q = useChildDiary(studentId);
  const seen = useDiarySeen(studentId);
  const [all, setAll] = useState(false);

  if (q.isError)
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!q.data) return <Skeleton className="h-40" aria-busy />;
  const { today, data, notes } = q.data;
  const days = all ? data : data.slice(0, 1);
  // The newest note only, like the newest day: the rest wait behind the same button (UX-020).
  const shownNotes = all ? notes : notes.slice(0, 1);
  const more = data.length > 1 || notes.length > 1;

  const Shell = embedded ? 'div' : Card;
  return (
    <Shell className={cn('flex flex-col gap-3', !embedded && 'p-5')}>
      {embedded ? null : (
        <h2 className="flex items-center gap-2 text-sm font-medium text-muted">
          <BookOpenText className="size-4" aria-hidden /> {t('Class diary')}
        </h2>
      )}
      {notes.length ? (
        <section
          className="flex flex-col gap-2 rounded-[10px] border border-border p-3"
          aria-label={t('Notes about {name}', { name: firstName })}
        >
          <h3 className="text-sm font-medium">{t('Notes about {name}', { name: firstName })}</h3>
          <ul className="flex flex-col gap-2">
            {shownNotes.map((n) => (
              <li key={n.id} className="flex flex-col gap-0.5">
                <span className="text-xs text-muted">
                  {[dayLabel(n.date, today), n.subjectName].filter(Boolean).join(' · ')}
                </span>
                <span className="whitespace-pre-line">{n.text}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {days.length ? (
        <div className="flex flex-col gap-4">
          {days.map((d) => (
            <section
              key={d.id}
              className="flex flex-col gap-2"
              aria-label={dayLabel(d.date, today)}
            >
              <h3 className="font-medium">{dayLabel(d.date, today)}</h3>
              <ul className="flex flex-col gap-2">
                {d.lines.map((l) => (
                  <li key={l.id} className="flex flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      {l.subjectName ?? t(DIARY_LINE_KIND_LABEL[l.kind])}
                      {l.subjectName && l.kind !== 'classwork' ? (
                        <Badge tone="neutral">{t(DIARY_LINE_KIND_LABEL[l.kind])}</Badge>
                      ) : null}
                      {l.edited ? <Badge tone="info">{t('Edited')}</Badge> : null}
                    </span>
                    <span className="whitespace-pre-line">{l.text}</span>
                  </li>
                ))}
              </ul>
              {/* Beside the Homework tab it would show the same homework twice. */}
              {!embedded && d.homework.length ? (
                <div className="flex flex-col gap-1 rounded-[10px] bg-surface-2 p-3 text-sm">
                  <span className="flex items-center gap-2 text-xs text-muted">
                    <NotebookPen className="size-3.5" aria-hidden /> {t('Homework set')}
                  </span>
                  {d.homework.map((h, i) => (
                    <span key={i}>
                      <span className="text-muted">{h.subjectName}:</span> {h.title}
                    </span>
                  ))}
                </div>
              ) : null}
              {d.ackRequested ? (
                d.seen?.current ? (
                  <span className="flex items-center gap-1.5 text-sm text-success">
                    <CircleCheck className="size-4" aria-hidden />{' '}
                    {t('You’ve confirmed you saw this')}
                  </span>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      loading={seen.isPending && seen.variables === d.id}
                      onClick={() =>
                        seen.mutate(d.id, {
                          onError: (e) =>
                            toast.error(t('Couldn’t confirm'), { description: e.message }),
                        })
                      }
                    >
                      <CircleCheck /> {t('Seen')}
                    </Button>
                    <span className="text-xs text-muted">
                      {d.seen
                        ? t('Changed since you confirmed. Tap Seen again.')
                        : t('The class teacher asks you to confirm you’ve read this.')}
                    </span>
                  </div>
                )
              ) : null}
            </section>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted">
          {t('No diary for {name}’s class this week yet.', { name: firstName })}
        </p>
      )}
      {more ? (
        <button
          type="button"
          aria-expanded={all}
          className="inline-flex min-h-11 items-center self-start text-[0.929rem] text-brand-text hover:underline"
          onClick={() => setAll((x) => !x)}
        >
          {all
            ? t('Show only the latest')
            : data.length > 1
              ? t('Show the last {n} days', { n: data.length })
              : t('Show all {n} notes', { n: notes.length })}
        </button>
      ) : null}
    </Shell>
  );
}
