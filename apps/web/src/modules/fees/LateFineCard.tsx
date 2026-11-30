import { Link } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import {
  CONCESSION_KIND_LABEL,
  CONCESSION_KINDS,
  FEES_FLAGS,
  FEES_PERMISSIONS,
  LATE_FINE_KIND_LABEL,
  LATE_FINE_KINDS,
  formatPaise,
  paiseToInput,
  parseRupees,
  type ConcessionKind,
  type LateFineKind,
  type LateFineRule,
} from '@usms/shared';
import { Badge, Button, Card, Field, Input, inputClass, Skeleton, toast } from '@usms/ui';
import { ApiError } from '../../lib/api';
import { useCan, useFlag } from '../../lib/bootstrap';
import { useFeeSettings, useSaveFeeSettings } from './api';

const MODULES_PAGE: string = '/modules';

const per: Record<LateFineKind, string> = {
  per_day: 'a day',
  once: 'once',
  per_month: 'a month (or part)',
};

/** Plain words for a rule, e.g. "₹10 a day after 5 days' grace, at most ₹500 an installment". */
export function ruleText(r: LateFineRule) {
  return [
    `${formatPaise(r.amountPaise)} ${per[r.kind]}`,
    r.graceDays
      ? `after ${r.graceDays} day${r.graceDays === 1 ? '' : 's'}' grace`
      : 'from the day after the due date',
    r.capPaise !== null && r.kind !== 'once'
      ? `at most ${formatPaise(r.capPaise)} an installment`
      : null,
  ]
    .filter(Boolean)
    .join(', ');
}

/** Installments page: the school's late fine rule (fees slice 7). */
export default function LateFineCard() {
  const q = useFeeSettings();
  const on = useFlag(FEES_FLAGS.lateFine);
  const canEdit = useCan(FEES_PERMISSIONS.concessionApprove);
  const canFlags = useCan('system:flag:manage');
  const save = useSaveFeeSettings();
  const rule = q.data?.lateFine ?? null;

  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState<LateFineKind>('per_day');
  const [amount, setAmount] = useState('');
  const [grace, setGrace] = useState('0');
  const [cap, setCap] = useState('');
  const [exempt, setExempt] = useState<ConcessionKind[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!editing) return;
    setKind(rule?.kind ?? 'per_day');
    setAmount(rule ? paiseToInput(rule.amountPaise) : '');
    setGrace(String(rule?.graceDays ?? 0));
    setCap(rule?.capPaise ? paiseToInput(rule.capPaise) : '');
    setExempt(rule?.exemptKinds ?? []);
    setErrors({});
  }, [editing, rule]);

  if (q.isLoading) return <Skeleton className="h-28" />;
  if (!q.data) return null;
  const s = q.data;

  const put = (lateFine: LateFineRule | null, done: string) =>
    save.mutate(
      {
        concessionApproval: s.concessionApproval,
        concessionStacking: s.concessionStacking,
        lateFine,
      },
      {
        onSuccess: () => {
          toast.success(done);
          setEditing(false);
        },
        onError: (err) => {
          const list = (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
            path?: string;
            message: string;
          }>;
          const fe = Object.fromEntries(
            list.map((e) => [
              String(e.path ?? '').replace(/^\/?(body\.)?(lateFine\.)?/, ''),
              e.message,
            ]),
          );
          setErrors(Object.keys(fe).length ? fe : { form: err.message });
        },
      },
    );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const amountPaise = parseRupees(amount);
    const graceDays = Number(grace);
    const capPaise = cap.trim() ? parseRupees(cap) : null;
    const local: Record<string, string> = {};
    if (!amountPaise) local.amountPaise = 'Enter rupees, like 10 or 50';
    if (!Number.isInteger(graceDays) || graceDays < 0 || graceDays > 90)
      local.graceDays = 'Days from 0 to 90';
    if (cap.trim() && !capPaise) local.capPaise = 'Enter rupees, or leave empty for no cap';
    if (Object.keys(local).length) return setErrors(local);
    put(
      { kind, amountPaise: amountPaise!, graceDays, capPaise, exemptKinds: exempt },
      'Late fine rule saved',
    );
  };

  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            Late fine <Badge tone={on ? 'success' : 'outline'}>{on ? 'On' : 'Off'}</Badge>
          </h2>
          <p className="text-sm text-muted">
            {rule ? `${ruleText(rule)}.` : 'No rule set.'}{' '}
            {rule?.exemptKinds.length
              ? `Never charged to: ${rule.exemptKinds.map((k) => CONCESSION_KIND_LABEL[k]).join(', ')}.`
              : ''}
          </p>
          <p className="text-sm text-muted">
            It runs from the due date (or the day the dues were raised, if later) and is charged
            when the installment is paid off. The principal can waive it with a reason.
          </p>
          {!on ? (
            <p className="mt-1 text-sm text-muted">
              Fines are off.{' '}
              {canFlags ? (
                <>
                  Turn on <code className="font-mono text-xs">{FEES_FLAGS.lateFine}</code> in{' '}
                  <Link to={MODULES_PAGE} className="underline">
                    Modules
                  </Link>
                  .
                </>
              ) : (
                'An administrator turns them on in Modules.'
              )}
            </p>
          ) : null}
        </div>
        {canEdit && !editing ? (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              {rule ? 'Change rule' : 'Set a rule'}
            </Button>
            {rule ? (
              <Button
                size="sm"
                variant="ghost"
                loading={save.isPending}
                onClick={() => put(null, 'Late fine rule removed')}
              >
                Remove
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {editing ? (
        <form
          onSubmit={submit}
          noValidate
          className="flex flex-col gap-4 border-t border-border pt-4"
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Charge" error={errors.kind}>
              {(p) => (
                <select
                  {...p}
                  value={kind}
                  onChange={(e) => setKind(e.target.value as LateFineKind)}
                  className={inputClass}
                >
                  {LATE_FINE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {LATE_FINE_KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Amount (₹)" error={errors.amountPaise}>
              {(p) => (
                <Input
                  {...p}
                  inputMode="decimal"
                  className="text-right tabular"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              )}
            </Field>
            <Field label="Grace days" error={errors.graceDays} hint="No fine within these days">
              {(p) => (
                <Input
                  {...p}
                  inputMode="numeric"
                  className="text-right tabular"
                  value={grace}
                  onChange={(e) => setGrace(e.target.value)}
                />
              )}
            </Field>
            <Field
              label="Most per installment (₹)"
              error={errors.capPaise}
              hint={kind === 'once' ? 'Not needed for a one-time fine' : 'Empty = no cap'}
            >
              {(p) => (
                <Input
                  {...p}
                  inputMode="decimal"
                  className="text-right tabular"
                  value={cap}
                  disabled={kind === 'once'}
                  onChange={(e) => setCap(e.target.value)}
                />
              )}
            </Field>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">
              Never charged to students with an approved concession of these kinds
            </legend>
            <div className="flex flex-wrap gap-3">
              {CONCESSION_KINDS.map((k) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-accent)]"
                    checked={exempt.includes(k)}
                    onChange={(e) =>
                      setExempt((x) => (e.target.checked ? [...x, k] : x.filter((y) => y !== k)))
                    }
                  />
                  {CONCESSION_KIND_LABEL[k]}
                </label>
              ))}
            </div>
          </fieldset>
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              Save rule
            </Button>
          </div>
        </form>
      ) : null}
    </Card>
  );
}
