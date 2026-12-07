import { FileText, ImageIcon, Undo2 } from 'lucide-react';
import { useState } from 'react';
import {
  HOMEWORK_MARKS,
  HOMEWORK_MARK_LABEL,
  type HandIn,
  type Homework,
  type HomeworkMark,
} from '@usms/shared';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  ErrorState,
  Field,
  Input,
  Skeleton,
  cn,
  toast,
} from '@usms/ui';
import { formatSize } from '../../lib/files';
import { formatDate } from '../../lib/format';
import { useHomeworkHandIns, useReviewHandIn } from './api';

export const MARK_TONE: Record<HomeworkMark, 'success' | 'brand' | 'warning'> = {
  well_done: 'success',
  good: 'brand',
  needs_work: 'warning',
};

/** Staff: who in the section has handed in one homework; review or send back (slice 3). */
export function HandInsDialog({
  homework,
  onClose,
}: {
  homework: Homework | null;
  onClose: () => void;
}) {
  const q = useHomeworkHandIns(homework?.id ?? null);
  const c = q.data?.counts;
  const canReview = q.data?.homework.canManage ?? false;

  return (
    <Dialog open={!!homework} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-2xl"
        title={homework ? `Hand-ins: ${homework.title}` : 'Hand-ins'}
        description={
          c
            ? [
                `${c.handedIn} handed in`,
                c.reviewed ? `${c.reviewed} checked` : null,
                c.late ? `${c.late} late` : null,
                c.sentBack ? `${c.sentBack} sent back` : null,
                `${c.notYet} not yet`,
              ]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
      >
        {q.isError ? (
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        ) : !q.data || !homework ? (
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
                  <StatusBadge handIn={s.handIn} />
                </div>
                {s.handIn ? (
                  <div className="ml-11 flex flex-col gap-2">
                    {s.handIn.returned ? (
                      <p className="text-sm text-muted">
                        Sent back {formatDate(s.handIn.returned.returnedAt.slice(0, 10))}: “
                        {s.handIn.returned.note}”
                      </p>
                    ) : (
                      <Work handIn={s.handIn} />
                    )}
                    {canReview && s.handIn.status !== 'draft' ? (
                      <Review
                        homeworkId={homework.id}
                        studentId={s.studentId}
                        name={s.name}
                        handIn={s.handIn}
                        closed={!!q.data.homework.closedAt}
                      />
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

function StatusBadge({ handIn }: { handIn: HandIn | null }) {
  if (!handIn) return <Badge tone="outline">Not yet</Badge>;
  if (handIn.status === 'draft') return <Badge tone="outline">Sent back</Badge>;
  return (
    <>
      <span className="text-xs text-muted">{formatDate(handIn.handedInAt!.slice(0, 10))}</span>
      {handIn.late ? <Badge tone="warning">Late</Badge> : null}
      {handIn.review ? (
        <Badge tone={MARK_TONE[handIn.review.mark]}>
          {HOMEWORK_MARK_LABEL[handIn.review.mark]}
        </Badge>
      ) : (
        <Badge tone="success">Handed in</Badge>
      )}
    </>
  );
}

function Work({ handIn }: { handIn: HandIn }) {
  return (
    <>
      {handIn.text ? <p className="whitespace-pre-line text-sm">{handIn.text}</p> : null}
      {handIn.files.length ? (
        <ul className="flex flex-wrap gap-2">
          {handIn.files.map((f) => (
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
    </>
  );
}

function Review({
  homeworkId,
  studentId,
  name,
  handIn,
  closed,
}: {
  homeworkId: string;
  studentId: string;
  name: string;
  handIn: HandIn;
  closed: boolean;
}) {
  const act = useReviewHandIn(homeworkId);
  const [remark, setRemark] = useState(handIn.review?.remark ?? '');
  const [back, setBack] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mark = (m: HomeworkMark) =>
    act.mutate(
      { kind: 'review', studentId, mark: m, remark: remark.trim() || null },
      {
        onSuccess: () => {
          setError(null);
          toast.success(`${HOMEWORK_MARK_LABEL[m]} · ${name}`, {
            description: 'Their parents are told in the app.',
          });
        },
        onError: (e) => setError(e.message),
      },
    );

  const sendBack = () =>
    act.mutate(
      { kind: 'send-back', studentId, note: back ?? '' },
      {
        onSuccess: () => {
          setBack(null);
          setError(null);
          toast.success(`Sent back · ${name}`, {
            description: 'Their parents are told in the app.',
          });
        },
        onError: (e) => setError(e.message),
      },
    );

  if (back !== null)
    return (
      <div className="flex flex-col gap-2 rounded-[10px] border border-border p-3">
        <Field label="What should they redo?">
          {(p) => (
            <Input
              {...p}
              autoFocus
              maxLength={300}
              value={back}
              onChange={(e) => setBack(e.target.value)}
            />
          )}
        </Field>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button size="sm" variant="primary" loading={act.isPending} onClick={sendBack}>
            Send back
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setBack(null)}>
            Cancel
          </Button>
        </div>
      </div>
    );

  return (
    <div className="flex flex-col gap-2">
      <Input
        aria-label={`Remark for ${name}`}
        placeholder="Remark for the parents (optional)"
        maxLength={500}
        value={remark}
        onChange={(e) => setRemark(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        {HOMEWORK_MARKS.map((m) => (
          <Button
            key={m}
            size="sm"
            variant={handIn.review?.mark === m ? 'soft' : 'outline'}
            aria-pressed={handIn.review?.mark === m}
            disabled={act.isPending}
            className={cn(handIn.review?.mark === m && 'font-semibold')}
            onClick={() => mark(m)}
          >
            {HOMEWORK_MARK_LABEL[m]}
          </Button>
        ))}
        {!closed ? (
          <Button size="sm" variant="ghost" onClick={() => setBack('')}>
            <Undo2 /> Send back
          </Button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
