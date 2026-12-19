import { FileSignature, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import {
  CONSENT_STATE_LABEL,
  todayIst,
  type ConsentState,
  type StudentConsents,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  ErrorState,
  Field,
  Input,
  Skeleton,
  inputClass,
  toast,
} from '@usms/ui';
import type { StudentPanelProps } from '../../app/module-kit';
import { ApiError } from '../../lib/api';
import { formatDate, formatIst } from '../../lib/format';
import { useRecordPaper, useStudentConsents } from './api';
import { ConsentAnswers } from './ConsentAnswers';

export const CONSENT_TONE: Record<ConsentState, 'success' | 'danger' | 'warning' | 'neutral'> = {
  given: 'success',
  refused: 'danger',
  withdrawn: 'warning',
  none: 'neutral',
};

/** Student profile: what the parents agreed to, with the history; the office adds paper forms. */
export default function ConsentsPanel({ studentId }: StudentPanelProps) {
  const q = useStudentConsents(studentId);
  const [adding, setAdding] = useState(false);
  if (q.isLoading) return <Skeleton className="h-32" />;
  if (q.error)
    return (
      <ErrorState
        detail={q.error.message}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  const d = q.data!;
  if (!d.notice && !d.history.length) return null;
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <ShieldCheck aria-hidden className="size-4 text-muted" /> Consents
        </h2>
        {d.canRecord ? (
          <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
            <FileSignature aria-hidden /> Record a signed form
          </Button>
        ) : null}
      </div>
      <div className="flex flex-col gap-4 px-5 py-4 text-sm">
        <ul className="flex flex-col gap-2">
          {d.lines.map((l) => (
            <li key={l.key} className="flex items-center justify-between gap-3">
              <span>{l.title}</span>
              <span className="flex items-center gap-2">
                {l.state !== 'none' && !l.current ? (
                  <span className="text-xs text-muted">for an earlier notice</span>
                ) : null}
                <Badge tone={CONSENT_TONE[l.state]}>{CONSENT_STATE_LABEL[l.state]}</Badge>
              </span>
            </li>
          ))}
        </ul>
        {d.history.length ? (
          <details>
            <summary className="cursor-pointer text-muted hover:text-text">History</summary>
            <ol className="mt-2 flex flex-col gap-2">
              {d.history.map((h) => (
                <li key={h.id}>
                  <span className="font-medium">{h.given ? 'Yes' : 'No'}</span> to {h.purpose}
                  <span className="block text-xs text-muted">
                    {h.guardianName} ({h.relation}) ·{' '}
                    {h.channel === 'paper'
                      ? `form signed ${formatDate(h.signedOn!)}, entered by ${h.recordedByName ?? 'the office'} ${formatIst(h.at)}`
                      : `parent app, ${formatIst(h.at)}`}{' '}
                    · notice version {h.noticeVersion}
                  </span>
                </li>
              ))}
            </ol>
          </details>
        ) : null}
      </div>
      {adding && d.notice ? <PaperDialog d={d} onClose={() => setAdding(false)} /> : null}
    </Card>
  );
}

function PaperDialog({ d, onClose }: { d: StudentConsents; onClose: () => void }) {
  const save = useRecordPaper(d.studentId);
  const notice = d.notice!;
  const [guardianId, setGuardianId] = useState(d.guardians[0]?.id ?? '');
  const [signedOn, setSignedOn] = useState(todayIst());
  const [value, setValue] = useState<Record<string, boolean | undefined>>({});
  const answered = notice.purposes.filter((p) => value[p.key] !== undefined);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="sm:max-w-xl"
        title="Record a signed form"
        description={`Enter only what ${d.firstName}’s parent ticked on paper, for notice version ${notice.version}. Keep the form.`}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={save.isPending}
              disabled={!answered.length || !guardianId || !signedOn}
              onClick={() =>
                save.mutate(
                  {
                    noticeId: notice.id,
                    guardianId,
                    signedOn,
                    answers: answered.map((p) => ({ key: p.key, given: !!value[p.key] })),
                  },
                  {
                    onSuccess: () => {
                      toast.success('Form recorded');
                      onClose();
                    },
                  },
                )
              }
            >
              Record
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Signed by">
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={guardianId}
                  onChange={(e) => setGuardianId(e.target.value)}
                >
                  {d.guardians.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.relation})
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Date on the form">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  max={todayIst()}
                  value={signedOn}
                  onChange={(e) => setSignedOn(e.target.value)}
                />
              )}
            </Field>
          </div>
          <ConsentAnswers
            purposes={notice.purposes}
            value={value}
            onChange={(k, given) => setValue((v) => ({ ...v, [k]: given }))}
          />
          {save.error ? (
            <p role="alert" className="text-sm text-danger">
              {save.error.message}
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
