import { t } from '../../lib/i18n';
import { CalendarOff, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { LEAVE_BACKDATE_DAYS, LEAVE_REASON_MAX, LEAVE_STATUS_LABEL, todayIst } from '@usms/shared';
import {
  cn,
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
import type { ChildCardProps } from '../../app/module-kit';
import { ApiError } from '../../lib/api';
import { useAskLeave, useMyLeave, useWithdrawLeave } from './api';
import { LEAVE_TONE, leaveDates } from './LeaveReview';

const SHOWN = 3;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Parent home card: ask for leave for this child, and see what was decided. */
export default function ChildLeaveCard({ studentId, firstName }: ChildCardProps) {
  const q = useMyLeave(studentId);
  const withdraw = useWithdrawLeave();
  const [open, setOpen] = useState(false);

  if (q.isError) {
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  }
  if (!q.data) return <Skeleton className="h-32" aria-busy />;
  const list = q.data.data.slice(0, SHOWN);

  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium text-muted">
          <CalendarOff className="size-4" aria-hidden /> {t('Leave')}
        </h2>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Plus /> {t('Ask for leave')}
        </Button>
      </div>
      {list.length ? (
        <ul className="flex flex-col divide-y divide-border">
          {list.map((r) => (
            <li key={r.id} className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{leaveDates(r)}</span>
                <Badge tone={LEAVE_TONE[r.status]}>{t(LEAVE_STATUS_LABEL[r.status])}</Badge>
              </div>
              {r.decisionNote ? (
                <p className="text-[0.929rem] text-muted">
                  {r.decidedBy ? `${r.decidedBy}: ` : ''}
                  {r.decisionNote}
                </p>
              ) : null}
              {r.canWithdraw ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  disabled={withdraw.isPending}
                  onClick={() =>
                    withdraw.mutate(r.id, {
                      onSuccess: () => toast.success(t('Request withdrawn')),
                      onError: (e) => toast.error(e.message),
                    })
                  }
                >
                  {t('Withdraw')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">
          {t('Ask here if {name} needs to miss school. The class teacher will reply.', {
            name: firstName,
          })}
        </p>
      )}
      <AskLeaveDialog
        open={open}
        onClose={() => setOpen(false)}
        studentId={studentId}
        firstName={firstName}
      />
    </Card>
  );
}

type Errors = Partial<Record<'fromDate' | 'toDate' | 'reason', string>>;

function AskLeaveDialog({
  open,
  onClose,
  studentId,
  firstName,
}: ChildCardProps & { open: boolean; onClose: () => void }) {
  const ask = useAskLeave();
  const today = todayIst();
  const [fromDate, setFrom] = useState(today);
  const [toDate, setTo] = useState(today);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);

  const close = () => {
    setErrors({});
    setProblem(null);
    onClose();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const local: Errors = {};
    if (toDate < fromDate) local.toDate = t('The last day must be on or after the first day');
    if (reason.trim().length < 3) local.reason = t('Say why the leave is needed');
    setErrors(local);
    setProblem(null);
    if (Object.keys(local).length) return;
    ask.mutate(
      { studentId, fromDate, toDate, reason },
      {
        onSuccess: () => {
          toast.success(t('Leave requested'), {
            description: t('The class teacher has been told.'),
          });
          setReason('');
          close();
        },
        onError: (err) => {
          const list = (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
            path?: string;
            message?: string;
          }>;
          const fe: Errors = {};
          for (const x of list) {
            const k = x.path as keyof Errors | undefined;
            if (k && x.message && !fe[k]) fe[k] = x.message;
          }
          setErrors(fe);
          if (!Object.keys(fe).length) setProblem(err.message);
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent
        title={t('Leave for {name}', { name: firstName })}
        description={t('Only the class teacher and the school office see the reason.')}
        variant="sheet"
      >
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('From')} error={errors.fromDate}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={addDays(today, -LEAVE_BACKDATE_DAYS)}
                  value={fromDate}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    if (toDate < e.target.value) setTo(e.target.value);
                  }}
                />
              )}
            </Field>
            <Field label={t('To')} error={errors.toDate}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={fromDate}
                  value={toDate}
                  onChange={(e) => setTo(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Field label={t('Reason')} error={errors.reason}>
            {(p) => (
              <textarea
                {...p}
                rows={4}
                maxLength={LEAVE_REASON_MAX}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('e.g. Fever, the doctor advised two days’ rest')}
                className={cn(inputClass, 'h-auto min-h-24 py-2 leading-relaxed')}
              />
            )}
          </Field>
          {problem ? (
            <p className="text-sm text-danger" role="alert">
              {problem}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={close}>
              {t('Cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={ask.isPending}>
              {t('Send request')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
