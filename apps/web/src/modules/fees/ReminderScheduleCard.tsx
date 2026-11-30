import { useEffect, useState, type FormEvent } from 'react';
import { FEES_PERMISSIONS } from '@usms/shared';
import { Badge, Button, Card, Field, Input, Skeleton, Switch, toast } from '@usms/ui';
import { useCan } from '../../lib/bootstrap';
import { useFeeSettings, useSaveFeeSettings } from './api';

/** Defaulters tab: the school's automatic reminder schedule (principal edits). Slice 10. */
export default function ReminderScheduleCard({ parentViewOn }: { parentViewOn: boolean }) {
  const q = useFeeSettings();
  const canEdit = useCan(FEES_PERMISSIONS.concessionApprove);
  const save = useSaveFeeSettings();
  const [editing, setEditing] = useState(false);
  const [beforeOn, setBeforeOn] = useState(false);
  const [before, setBefore] = useState('3');
  const [overdueOn, setOverdueOn] = useState(false);
  const [every, setEvery] = useState('7');
  const [error, setError] = useState<string | null>(null);
  const r = q.data?.reminders ?? null;

  useEffect(() => {
    if (!editing) return;
    setBeforeOn(Boolean(r?.beforeDays));
    setBefore(String(r?.beforeDays ?? 3));
    setOverdueOn(Boolean(r?.overdueEveryDays));
    setEvery(String(r?.overdueEveryDays ?? 7));
    setError(null);
  }, [editing, r]);

  if (q.isLoading) return <Skeleton className="h-20" />;
  if (!q.data) return null;
  const s = q.data;

  const put = (reminders: { beforeDays: number | null; overdueEveryDays: number | null } | null) =>
    save.mutate(
      {
        concessionApproval: s.concessionApproval,
        concessionStacking: s.concessionStacking,
        reminders,
      },
      {
        onSuccess: () => {
          toast.success(reminders ? 'Reminder schedule saved' : 'Automatic reminders off');
          setEditing(false);
        },
        onError: (err) => setError(err.message),
      },
    );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const b = Number(before);
    const v = Number(every);
    if (!beforeOn && !overdueOn) return put(null);
    if (beforeOn && (!Number.isInteger(b) || b < 1 || b > 30))
      return setError('Days before: 1 to 30');
    if (overdueOn && (!Number.isInteger(v) || v < 7 || v > 60))
      return setError('Every 7 to 60 days');
    put({ beforeDays: beforeOn ? b : null, overdueEveryDays: overdueOn ? v : null });
  };

  const words = r
    ? [
        r.beforeDays
          ? `${r.beforeDays} day${r.beforeDays === 1 ? '' : 's'} before each due date`
          : null,
        r.overdueEveryDays ? `every ${r.overdueEveryDays} days while overdue` : null,
      ]
        .filter(Boolean)
        .join(', and ')
    : null;

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            Automatic reminders{' '}
            <Badge tone={r && parentViewOn ? 'success' : 'outline'}>
              {r && parentViewOn ? 'On' : 'Off'}
            </Badge>
          </h2>
          <p className="text-sm text-muted">
            {words
              ? `Parents get an in-app reminder ${words} (each morning, 9 am).`
              : 'No schedule set.'}{' '}
            A child's family is reminded at most once in 7 days, by hand or automatically.
            {!parentViewOn ? ' Nothing goes out until parents can see fees in the app.' : ''}
          </p>
        </div>
        {canEdit && !editing ? (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            {r ? 'Change' : 'Set up'}
          </Button>
        ) : null}
      </div>
      {editing ? (
        <form
          onSubmit={submit}
          noValidate
          className="flex flex-col gap-4 border-t border-border pt-3"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Before a due date</span>
                <Switch
                  checked={beforeOn}
                  onCheckedChange={setBeforeOn}
                  aria-label="Remind before a due date"
                />
              </label>
              {beforeOn ? (
                <Field label="Days before">
                  {(p) => (
                    <Input
                      {...p}
                      inputMode="numeric"
                      className="text-right tabular"
                      value={before}
                      onChange={(e) => setBefore(e.target.value)}
                    />
                  )}
                </Field>
              ) : null}
            </div>
            <div className="flex flex-col gap-2">
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>While overdue</span>
                <Switch
                  checked={overdueOn}
                  onCheckedChange={setOverdueOn}
                  aria-label="Remind while overdue"
                />
              </label>
              {overdueOn ? (
                <Field label="Every (days, at least 7)">
                  {(p) => (
                    <Input
                      {...p}
                      inputMode="numeric"
                      className="text-right tabular"
                      value={every}
                      onChange={(e) => setEvery(e.target.value)}
                    />
                  )}
                </Field>
              ) : null}
            </div>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              {beforeOn || overdueOn ? 'Save schedule' : 'Turn off'}
            </Button>
          </div>
        </form>
      ) : null}
    </Card>
  );
}
