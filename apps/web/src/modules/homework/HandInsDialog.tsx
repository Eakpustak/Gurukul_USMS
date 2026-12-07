import { FileText, ImageIcon } from 'lucide-react';
import type { Homework } from '@usms/shared';
import { Badge, Dialog, DialogContent, ErrorState, Skeleton } from '@usms/ui';
import { formatSize } from '../../lib/files';
import { formatDate } from '../../lib/format';
import { useHomeworkHandIns } from './api';

/** Staff: who in the section has handed in one homework, with their work. */
export function HandInsDialog({
  homework,
  onClose,
}: {
  homework: Homework | null;
  onClose: () => void;
}) {
  const q = useHomeworkHandIns(homework?.id ?? null);
  const c = q.data?.counts;

  return (
    <Dialog open={!!homework} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-2xl"
        title={homework ? `Hand-ins: ${homework.title}` : 'Hand-ins'}
        description={
          c
            ? `${c.handedIn} handed in${c.late ? ` (${c.late} late)` : ''} · ${c.notYet} not yet`
            : undefined
        }
      >
        {q.isError ? (
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Skeleton className="h-60" aria-busy />
        ) : !q.data.students.length ? (
          <p className="text-sm text-muted">No students in this section.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {q.data.students.map((s) => (
              <li key={s.studentId} className="flex flex-col gap-2 py-3">
                <div className="flex items-center gap-3">
                  <span className="w-8 shrink-0 text-right text-sm text-muted tabular-nums">
                    {s.rollNo ?? '–'}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                  {s.handIn ? (
                    <>
                      <span className="text-xs text-muted">
                        {formatDate(s.handIn.handedInAt!.slice(0, 10))}
                      </span>
                      <Badge tone={s.handIn.late ? 'warning' : 'success'}>
                        {s.handIn.late ? 'Late' : 'Handed in'}
                      </Badge>
                    </>
                  ) : (
                    <Badge tone="outline">Not yet</Badge>
                  )}
                </div>
                {s.handIn ? (
                  <div className="ml-11 flex flex-col gap-2">
                    {s.handIn.text ? (
                      <p className="whitespace-pre-line text-sm">{s.handIn.text}</p>
                    ) : null}
                    {s.handIn.files.length ? (
                      <ul className="flex flex-wrap gap-2">
                        {s.handIn.files.map((f) => (
                          <li key={f.id}>
                            <a
                              href={f.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs hover:bg-surface-2"
                            >
                              {f.mime === 'application/pdf' ? (
                                <FileText className="size-3.5" aria-hidden />
                              ) : (
                                <ImageIcon className="size-3.5" aria-hidden />
                              )}
                              {f.fileName} · {formatSize(f.size)}
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
