import { Link } from '@tanstack/react-router';
import { AlertTriangle, Check, FileText, Plus, Trash2, Undo2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  BLOOD_GROUPS,
  CATEGORIES,
  CATEGORY_LABEL,
  CORRECTION_FIELD_LABEL,
  CORRECTION_GUARDIAN_FIELDS,
  CORRECTION_STATUS_LABEL,
  CORRECTION_STUDENT_FIELDS,
  GENDER_LABEL,
  GENDERS,
  RELATION_LABEL,
  type Correction,
  type CorrectionChangeInput,
  type CorrectionGuardianField,
  type CorrectionStudentField,
  type StudentDetail,
} from '@usms/shared';
import {
  cn,
  Badge,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  inputClass,
  toast,
} from '@usms/ui';
import { formatDate, timeAgo } from '../../lib/format';
import { useCreateCorrection, useDecideCorrection, useWithdrawCorrection } from './api';

/* ------------------------------------------------------------ formatting */

/** Shows a stored value the way people read it (dates, labels, mobiles). */
export function showValue(field: string, v: string | null) {
  if (v === null || v === '') return '—';
  if (field === 'dob') return formatDate(v);
  if (field === 'gender') return GENDER_LABEL[v as keyof typeof GENDER_LABEL] ?? v;
  if (field === 'category') return CATEGORY_LABEL[v as keyof typeof CATEGORY_LABEL] ?? v;
  if (field === 'phone' && /^\d{10}$/.test(v)) return `${v.slice(0, 5)} ${v.slice(5)}`;
  return v;
}

const STATUS_TONE = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  withdrawn: 'neutral',
} as const;

/* ------------------------------------------------------- request dialog */

type Row = { key: string; to: string };

/** "student:dob" or "guardian:<id>:phone". */
function parseKey(key: string) {
  const [target, a, b] = key.split(':');
  return target === 'guardian'
    ? { target: 'guardian' as const, guardianId: a!, field: b as CorrectionGuardianField }
    : { target: 'student' as const, field: a as CorrectionStudentField };
}

function currentOf(s: StudentDetail, key: string): string | null {
  const k = parseKey(key);
  if (k.target === 'student') {
    const v = (s as unknown as Record<string, unknown>)[k.field];
    return v == null ? null : String(v);
  }
  const g = s.guardians.find((x) => x.id === k.guardianId);
  const v = g ? (g as unknown as Record<string, unknown>)[k.field] : null;
  return v == null ? null : String(v);
}

function ValueInput({
  field,
  value,
  onChange,
  label,
}: {
  field: string;
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  const common = {
    'aria-label': label,
    value,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  };
  const select = (opts: Array<[string, string]>, blank?: string) => (
    <select {...common} className={cn(inputClass, 'h-10')}>
      {blank !== undefined ? <option value="">{blank}</option> : null}
      {opts.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
  if (field === 'gender') return select(GENDERS.map((g) => [g, GENDER_LABEL[g]]));
  if (field === 'bloodGroup')
    return select(
      BLOOD_GROUPS.map((b) => [b, b]),
      'Not known',
    );
  if (field === 'category')
    return select(
      CATEGORIES.map((c) => [c, CATEGORY_LABEL[c]]),
      'Not given',
    );
  if (field === 'dob') return <Input {...common} type="date" />;
  if (field === 'phone')
    return <Input {...common} type="tel" inputMode="tel" placeholder="98765 43210" />;
  if (field === 'email') return <Input {...common} type="email" />;
  if (['aadhaarLast4', 'apaarId', 'udisePen'].includes(field)) {
    return (
      <Input
        {...common}
        inputMode="numeric"
        maxLength={field === 'aadhaarLast4' ? 4 : 12}
        placeholder={field === 'aadhaarLast4' ? 'Last 4 digits only' : undefined}
      />
    );
  }
  return <Input {...common} placeholder="Leave empty to clear" />;
}

export function RequestCorrectionDialog({
  s,
  open,
  onClose,
}: {
  s: StudentDetail;
  open: boolean;
  onClose: () => void;
}) {
  const create = useCreateCorrection();
  const [rows, setRows] = useState<Row[]>([{ key: '', to: '' }]);
  const [guardianId, setGuardianId] = useState('');
  const [evidenceId, setEvidenceId] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const docs = s.documents ?? [];

  const reset = () => {
    setRows([{ key: '', to: '' }]);
    setGuardianId('');
    setEvidenceId('');
    setReason('');
    setError(null);
  };
  const close = () => {
    reset();
    onClose();
  };
  const set = (i: number, patch: Partial<Row>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const chosen = new Set(rows.map((r) => r.key));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const changes: CorrectionChangeInput[] = rows
      .filter((r) => r.key)
      .map((r) => ({ ...parseKey(r.key), to: r.to }));
    if (!changes.length) {
      setError('Choose what needs correcting.');
      return;
    }
    create.mutate(
      {
        id: s.id,
        body: {
          changes,
          reason,
          requestedByGuardianId: guardianId || null,
          evidenceDocumentId: evidenceId || null,
        },
      },
      {
        onSuccess: () => {
          toast.success('Request sent', { description: 'Nothing changes until it is approved.' });
          close();
        },
        onError: (err) => setError(err.message),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent
        title={`Request a correction for ${s.name}`}
        description="The office checks it before anything changes. Add proof if you have it."
        className="max-w-2xl"
      >
        <form onSubmit={submit} className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-[0.929rem] font-medium">What's wrong</legend>
            {rows.map((r, i) => {
              const field = r.key ? parseKey(r.key).field : '';
              const now = r.key ? currentOf(s, r.key) : null;
              const fieldLabel = field ? CORRECTION_FIELD_LABEL[field] : 'value';
              return (
                <div
                  key={i}
                  className="grid gap-2 rounded-[var(--radius-input)] border border-border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start"
                >
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs text-muted" aria-hidden>
                      Detail
                    </span>
                    <select
                      aria-label="Detail to correct"
                      value={r.key}
                      onChange={(e) =>
                        set(i, { key: e.target.value, to: currentOf(s, e.target.value) ?? '' })
                      }
                      className={cn(inputClass, 'h-10')}
                    >
                      <option value="">Choose a detail…</option>
                      <optgroup label="Student">
                        {CORRECTION_STUDENT_FIELDS.map((f) => (
                          <option
                            key={f}
                            value={`student:${f}`}
                            disabled={chosen.has(`student:${f}`) && r.key !== `student:${f}`}
                          >
                            {CORRECTION_FIELD_LABEL[f]}
                          </option>
                        ))}
                      </optgroup>
                      {s.guardians.map((g) => (
                        <optgroup key={g.id} label={`${g.name} (${RELATION_LABEL[g.relation]})`}>
                          {CORRECTION_GUARDIAN_FIELDS.map((f) => {
                            const k = `guardian:${g.id}:${f}`;
                            return (
                              <option key={k} value={k} disabled={chosen.has(k) && r.key !== k}>
                                {CORRECTION_FIELD_LABEL[f]}
                              </option>
                            );
                          })}
                        </optgroup>
                      ))}
                    </select>
                    <span className="text-xs text-muted">
                      {r.key ? (
                        <>
                          Now: <span className="text-text">{showValue(field, now)}</span>
                        </>
                      ) : (
                        ' '
                      )}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1.5 self-start">
                    <span className="text-xs text-muted" aria-hidden>
                      Should be
                    </span>
                    {r.key ? (
                      <ValueInput
                        field={field}
                        value={r.to}
                        label={`Correct ${fieldLabel}`}
                        onChange={(v) => set(i, { to: v })}
                      />
                    ) : (
                      <Input aria-label="Correct value" disabled placeholder="Correct value" />
                    )}
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Remove this change"
                    disabled={rows.length === 1}
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}
                    className="justify-self-end sm:mt-5 sm:self-start"
                  >
                    <Trash2 />
                  </Button>
                </div>
              );
            })}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-fit"
              disabled={rows.length >= 10}
              onClick={() => setRows([...rows, { key: '', to: '' }])}
            >
              <Plus /> Another detail
            </Button>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Who asked?">
              {(p) => (
                <select
                  {...p}
                  value={guardianId}
                  onChange={(e) => setGuardianId(e.target.value)}
                  className={cn(inputClass, 'h-10')}
                >
                  <option value="">Noticed by school staff</option>
                  {s.guardians.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({RELATION_LABEL[g.relation]})
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {docs.length ? (
              <Field label="Proof" hint="From the student's documents">
                {(p) => (
                  <select
                    {...p}
                    value={evidenceId}
                    onChange={(e) => setEvidenceId(e.target.value)}
                    className={cn(inputClass, 'h-10')}
                  >
                    <option value="">None</option>
                    {docs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title ?? d.fileName}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            ) : null}
          </div>

          <Field label="Why" hint='e.g. "Birth certificate shows 12 Mar 2014"'>
            {(p) => (
              <textarea
                {...p}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                maxLength={300}
                required
                className={cn(inputClass, 'min-h-16 py-2')}
              />
            )}
          </Field>

          {error ? (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={create.isPending}>
              Send request
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------------------------------------------------- request card */

const profile = (id: string): string => `/students/${id}`;

export function CorrectionItem({
  c,
  showStudent = true,
}: {
  c: Correction;
  showStudent?: boolean;
}) {
  const decide = useDecideCorrection();
  const withdraw = useWithdrawCorrection();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const stale = c.status === 'pending' && c.changes.some((x) => x.current !== x.from);

  const approve = () =>
    decide.mutate(
      { id: c.id, body: { decision: 'approve' } },
      {
        onSuccess: () =>
          toast.success('Approved', { description: `${c.student.name}'s record is updated.` }),
        onError: (e) => toast.error("That wasn't approved", { description: e.message }),
      },
    );
  const reject = (e: FormEvent) => {
    e.preventDefault();
    decide.mutate(
      { id: c.id, body: { decision: 'reject', note } },
      {
        onSuccess: () => {
          setRejecting(false);
          toast.success('Rejected');
        },
        onError: (err) => toast.error("That didn't save", { description: err.message }),
      },
    );
  };

  return (
    <article className="flex flex-col gap-3 px-5 py-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          {showStudent ? (
            <Link to={profile(c.student.id)} className="font-medium hover:underline">
              {c.student.name}
              <span className="ml-2 text-sm font-normal text-muted">
                {c.student.admissionNo}
                {c.student.placement ? ` · ${c.student.placement}` : ''}
              </span>
            </Link>
          ) : null}
          <p className="text-sm text-muted">
            {c.requestedBy?.name ?? 'Someone'} asked {timeAgo(c.createdAt)}
            {c.onBehalfOf ? ` for ${c.onBehalfOf.name} (${c.onBehalfOf.relation})` : ''}
          </p>
        </div>
        <Badge tone={STATUS_TONE[c.status]}>{CORRECTION_STATUS_LABEL[c.status]}</Badge>
      </header>

      <div className="overflow-x-auto rounded-[var(--radius-input)] border border-border">
        <table className="w-full text-sm">
          <caption className="sr-only">Requested changes</caption>
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted">
              <th className="h-8 px-3 font-medium">Detail</th>
              <th className="h-8 px-3 font-medium">Was</th>
              <th className="h-8 px-3 font-medium">Should be</th>
            </tr>
          </thead>
          <tbody>
            {c.changes.map((x) => (
              <tr
                key={`${x.guardianId ?? 's'}:${x.field}`}
                className="border-b border-border/70 last:border-0 align-top"
              >
                <td className="px-3 py-2">
                  {x.label}
                  {x.target === 'guardian' ? (
                    <span className="block text-xs text-muted">{x.whose}</span>
                  ) : null}
                </td>
                <td className="px-3 py-2 text-muted">
                  {showValue(x.field, x.from)}
                  {c.status === 'pending' && x.current !== x.from ? (
                    <span className="mt-0.5 flex items-center gap-1 text-xs text-warning">
                      <AlertTriangle className="size-3" aria-hidden /> Now{' '}
                      {showValue(x.field, x.current)}
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-2 font-medium">{showValue(x.field, x.to)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-sm">
        <span className="text-muted">Why: </span>
        {c.reason}
      </p>
      {c.evidence ? (
        <a
          href={c.evidence.url}
          target="_blank"
          rel="noreferrer"
          className="flex w-fit items-center gap-1.5 text-sm text-brand-text hover:underline"
        >
          <FileText className="size-4" aria-hidden /> Proof: {c.evidence.title}
        </a>
      ) : null}
      {c.decidedAt && c.status !== 'pending' ? (
        <p className="text-sm text-muted">
          {CORRECTION_STATUS_LABEL[c.status]} by {c.decidedBy?.name ?? 'someone'} on{' '}
          {formatDate(c.decidedAt.slice(0, 10))}
          {c.decisionNote ? ` — "${c.decisionNote}"` : ''}
        </p>
      ) : null}

      {stale ? (
        <p className="flex items-start gap-1.5 text-sm text-warning" role="note">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          The record changed after this request was made, so it can't be approved. Reject it and ask
          for a new one if it's still needed.
        </p>
      ) : null}

      {c.canDecide || c.canWithdraw ? (
        <div className="flex flex-wrap justify-end gap-2">
          {c.canWithdraw && !c.canDecide ? (
            <Button
              size="sm"
              variant="ghost"
              loading={withdraw.isPending}
              onClick={() =>
                withdraw.mutate(c.id, {
                  onSuccess: () => toast.success('Request withdrawn'),
                  onError: (e) => toast.error("That didn't save", { description: e.message }),
                })
              }
            >
              <Undo2 /> Withdraw
            </Button>
          ) : null}
          {c.canDecide ? (
            <>
              <Button size="sm" variant="outline" onClick={() => setRejecting(true)}>
                <X /> Reject
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={stale}
                loading={decide.isPending && !rejecting}
                onClick={approve}
              >
                <Check /> Approve and update
              </Button>
            </>
          ) : null}
        </div>
      ) : null}

      <Dialog open={rejecting} onOpenChange={setRejecting}>
        <DialogContent
          title="Reject this request?"
          description="The record stays as it is. The person who asked sees your reason."
        >
          <form onSubmit={reject} className="flex flex-col gap-4">
            <Field label="Reason">
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Birth certificate shows the current date"
                  required
                  minLength={3}
                  maxLength={300}
                />
              )}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setRejecting(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" loading={decide.isPending}>
                Reject
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </article>
  );
}
