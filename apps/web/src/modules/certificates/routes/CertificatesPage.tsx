import { Link } from '@tanstack/react-router';
import { Award, Plus, Printer, Search } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  CERTIFICATE_STATUS_LABEL,
  CERTIFICATE_TYPES,
  CERTIFICATE_TYPE_LABEL,
  CONDUCTS,
  CONDUCT_LABEL,
  type Certificate,
  type CertificateStatus,
  type CertificateType,
  type Conduct,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  cn,
  inputClass,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { formatIst, timeAgo } from '../../../lib/format';
import {
  useCertificate,
  useCertificateAction,
  useCertificates,
  usePreview,
  useStudentSearch,
} from '../api';
import { certificateText } from '../wording';

/**
 * Certificates register (certificates.md §4): the office prepares Bonafide and Character
 * certificates, the principal issues or declines them; issued ones print with a QR to verify.
 */

type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';
const STATUS_TONE: Record<CertificateStatus, Tone> = {
  requested: 'warning',
  issued: 'success',
  declined: 'neutral',
  cancelled: 'danger',
};
type Tab = 'requested' | 'issued' | 'all';
const TABS: Array<[Tab, string]> = [
  ['requested', 'To approve'],
  ['issued', 'Issued'],
  ['all', 'All'],
];
// Module routes are registered at runtime, so they aren't in the router's typed path union.
const PRINT = (id: string): string => `/certificates/${id}/print`;

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Problems from the server, by field. */
const fieldErrors = (err: unknown) =>
  Object.fromEntries(
    (
      (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
        path?: string;
        message: string;
      }>
    ).map((e) => [e.path ?? '', e.message]),
  ) as Record<string, string>;

export default function CertificatesPage() {
  const [tab, setTab] = useState<Tab>('requested');
  const [type, setType] = useState<CertificateType | ''>('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useCertificates({
    ...(tab !== 'all' ? { status: tab } : {}),
    ...(type ? { type } : {}),
    ...(q ? { q } : {}),
  });
  const open = list.data?.data.find((c) => c.id === openId) ?? null;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[2rem] font-semibold leading-tight">Certificates</h1>
          <p className="text-sm text-muted">
            Bonafide and Character certificates from the student’s record, issued by the principal.
          </p>
        </div>
        {list.data?.canRequest ? (
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus aria-hidden /> New certificate
          </Button>
        ) : null}
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <Field label="Type">
          {(p) => (
            <select
              {...p}
              className={cn(inputClass, 'w-52')}
              value={type}
              onChange={(e) => setType(e.target.value as CertificateType | '')}
            >
              <option value="">All types</option>
              {CERTIFICATE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {CERTIFICATE_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div className="relative min-w-56 flex-1">
          <label className="sr-only" htmlFor="cer-search">
            Search
          </label>
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
          />
          <Input
            id="cer-search"
            className="pl-9"
            placeholder="Student, admission no. or BC/…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div role="tablist" aria-label="Status" className="flex flex-wrap gap-1.5">
        {TABS.map(([k, label]) => {
          const n = list.data?.counts[k];
          return (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cn(
                'rounded-full border px-3 py-1 text-sm transition-colors',
                tab === k
                  ? 'border-brand bg-brand/10 text-text'
                  : 'border-border text-muted hover:text-text',
              )}
            >
              {label}
              {n !== undefined ? <span className="ml-1.5 tabular-nums">{n}</span> : null}
            </button>
          );
        })}
      </div>

      <Card className="overflow-hidden p-0">
        {list.isError ? (
          <ErrorState
            detail={list.error.message}
            requestId={list.error instanceof ApiError ? list.error.requestId : undefined}
            onRetry={() => void list.refetch()}
          />
        ) : !list.data ? (
          <Skeleton className="m-4 h-40" />
        ) : list.data.data.length === 0 ? (
          <EmptyState icon={<Award />} title="Nothing here">
            {q || type
              ? 'No certificate matches. Try another type or search.'
              : tab === 'requested'
                ? 'No certificate is waiting for the principal.'
                : 'Certificates appear here once prepared. Use New certificate to make one.'}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-border text-left text-xs text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">No.</th>
                  <th className="px-3 py-2.5 font-medium">Type</th>
                  <th className="px-3 py-2.5 font-medium">Student</th>
                  <th className="px-3 py-2.5 font-medium">For</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Asked</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {list.data.data.map((c) => (
                  <tr key={c.id} className="hover:bg-surface-2/50">
                    <td className="px-4 py-2.5 font-mono text-xs">{c.number ?? '—'}</td>
                    <td className="px-3 py-2.5">{CERTIFICATE_TYPE_LABEL[c.type]}</td>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        className="font-medium text-brand-text underline-offset-2 hover:underline"
                        onClick={() => setOpenId(c.id)}
                      >
                        {c.student.name}
                      </button>
                      <span className="block text-xs text-muted">{c.student.admissionNo}</span>
                    </td>
                    <td className="px-3 py-2.5 text-muted">
                      {c.purpose ?? (c.conduct ? `Conduct: ${CONDUCT_LABEL[c.conduct]}` : '—')}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={STATUS_TONE[c.status]}>
                        {CERTIFICATE_STATUS_LABEL[c.status]}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-muted">
                      <time dateTime={c.requestedAt} title={formatIst(c.requestedAt)}>
                        {timeAgo(c.requestedAt)}
                      </time>
                      {c.requestedBy ? ` · ${c.requestedBy}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {list.data ? (
        <NewCertificate
          open={adding}
          canApprove={list.data.canApprove}
          onClose={() => setAdding(false)}
          onDone={(c) => {
            setAdding(false);
            setTab(c.status === 'issued' ? 'issued' : 'requested');
            setOpenId(c.id);
          }}
        />
      ) : null}
      {open && list.data ? (
        <CertificateSheet
          certificate={open}
          canApprove={list.data.canApprove}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </div>
  );
}

interface Picked {
  id: string;
  name: string;
  admissionNo: string;
  placement: string | null;
}

function NewCertificate({
  open,
  canApprove,
  onClose,
  onDone,
}: {
  open: boolean;
  canApprove: boolean;
  onClose: () => void;
  onDone: (c: Certificate) => void;
}) {
  const [type, setType] = useState<CertificateType>('bonafide');
  const [student, setStudent] = useState<Picked | null>(null);
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const results = useStudentSearch(q);
  const [purpose, setPurpose] = useState('');
  const [conduct, setConduct] = useState<Conduct | ''>('');
  const [remark, setRemark] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const preview = usePreview(student?.id, type);
  const act = useCertificateAction();

  useEffect(() => {
    if (!open) {
      setStudent(null);
      setText('');
      setPurpose('');
      setConduct('');
      setRemark('');
      setErrors({});
    }
  }, [open]);

  const submit = (issueNow: boolean) => (e?: FormEvent) => {
    e?.preventDefault();
    const next: Record<string, string> = {};
    if (!student) next.studentId = 'Choose the student';
    if (type === 'bonafide' && purpose.trim().length < 3) next.purpose = 'Enter what it is for';
    if (type === 'character' && !conduct) next.conduct = 'Choose the conduct';
    setErrors(next);
    if (Object.keys(next).length) return;
    act.mutate(
      {
        kind: 'create',
        body: {
          studentId: student!.id,
          type,
          ...(type === 'bonafide'
            ? { purpose }
            : { conduct: conduct as Conduct, remark: remark.trim() || null }),
          issueNow,
        },
      },
      {
        onSuccess: (c) => {
          toast.success(
            c.status === 'issued'
              ? `${CERTIFICATE_TYPE_LABEL[c.type]} ${c.number} issued`
              : `${CERTIFICATE_TYPE_LABEL[c.type]} sent to the principal`,
          );
          onDone(c);
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          setErrors(Object.keys(fe).length ? fe : { form: err.message });
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-xl"
        title="New certificate"
        description={
          canApprove
            ? 'Made from the student’s record. Issue it now or keep it to approve later.'
            : 'Made from the student’s record; the principal issues it.'
        }
      >
        <form className="flex flex-col gap-4" onSubmit={submit(false)} noValidate>
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1.5 text-sm font-medium">Certificate</legend>
            {CERTIFICATE_TYPES.map((t) => (
              <label
                key={t}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-[var(--radius-input)] border px-3 py-2 text-sm',
                  type === t ? 'border-brand bg-brand/10' : 'border-border',
                )}
              >
                <input
                  type="radio"
                  name="cer-type"
                  className="accent-[var(--color-brand)]"
                  checked={type === t}
                  onChange={() => setType(t)}
                />
                {CERTIFICATE_TYPE_LABEL[t]}
              </label>
            ))}
          </fieldset>

          {student ? (
            <div className="flex items-center justify-between gap-3 rounded-[var(--radius-input)] border border-border p-3 text-sm">
              <div>
                <p className="font-medium">{student.name}</p>
                <p className="text-xs text-muted">
                  {student.admissionNo}
                  {student.placement ? ` · ${student.placement}` : ''}
                </p>
              </div>
              <Button type="button" variant="ghost" onClick={() => setStudent(null)}>
                Change
              </Button>
            </div>
          ) : (
            <Field
              label="Student"
              hint="Name or admission no. (left students too)"
              error={errors.studentId}
            >
              {(p) => (
                <div className="flex flex-col gap-2">
                  <Input
                    {...p}
                    autoFocus
                    autoComplete="off"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                  {q.length >= 2 ? (
                    <ul className="flex max-h-56 flex-col overflow-y-auto rounded-[var(--radius-input)] border border-border">
                      {results.isLoading ? (
                        <li className="p-3 text-sm text-muted">Searching…</li>
                      ) : results.data?.data.length ? (
                        results.data.data.map((s) => (
                          <li key={s.id}>
                            <button
                              type="button"
                              className="flex w-full flex-col items-start border-b border-border/70 px-3 py-2 text-left last:border-0 hover:bg-surface-2"
                              onClick={() =>
                                setStudent({
                                  id: s.id,
                                  name: s.name,
                                  admissionNo: s.admissionNo,
                                  placement: s.placement
                                    ? `${s.placement.classLabel} ${s.placement.sectionName}`
                                    : null,
                                })
                              }
                            >
                              <span className="text-sm font-medium">{s.name}</span>
                              <span className="text-xs text-muted">
                                {s.admissionNo}
                                {s.placement
                                  ? ` · ${s.placement.classLabel} ${s.placement.sectionName}`
                                  : ''}
                                {s.status !== 'active' ? ` · ${s.status}` : ''}
                              </span>
                            </button>
                          </li>
                        ))
                      ) : (
                        <li className="p-3 text-sm text-muted">No student matches “{q}”.</li>
                      )}
                    </ul>
                  ) : null}
                </div>
              )}
            </Field>
          )}

          {type === 'bonafide' ? (
            <Field
              label="What it is for"
              hint="E.g. Opening a bank account, Passport"
              error={errors.purpose}
            >
              {(p) => (
                <Input
                  {...p}
                  maxLength={120}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                />
              )}
            </Field>
          ) : (
            <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
              <Field label="Conduct" error={errors.conduct}>
                {(p) => (
                  <select
                    {...p}
                    className={inputClass}
                    value={conduct}
                    onChange={(e) => setConduct(e.target.value as Conduct | '')}
                  >
                    <option value="">Choose…</option>
                    {CONDUCTS.map((c) => (
                      <option key={c} value={c}>
                        {CONDUCT_LABEL[c]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Remark (optional)" error={errors.remark}>
                {(p) => (
                  <Input
                    {...p}
                    maxLength={200}
                    value={remark}
                    onChange={(e) => setRemark(e.target.value)}
                  />
                )}
              </Field>
            </div>
          )}

          {student ? (
            <section
              aria-label="What will print"
              className="rounded-[var(--radius-input)] bg-surface-2 p-3 text-sm"
            >
              {preview.isLoading ? (
                <Skeleton className="h-16" />
              ) : preview.error ? (
                <p className="text-danger" role="alert">
                  {preview.error.message}
                </p>
              ) : preview.data ? (
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted">
                    What will print
                  </p>
                  {certificateText(type, {
                    ...preview.data,
                    purpose: purpose.trim() || null,
                    conduct: conduct || null,
                    remark: remark.trim() || null,
                  }).map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          {errors.form ? (
            <p className="text-sm text-danger" role="alert">
              {errors.form}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            {canApprove ? (
              <>
                <Button type="submit" variant="outline" disabled={act.isPending || !!preview.error}>
                  Keep to approve
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  disabled={act.isPending || !!preview.error}
                  onClick={() => submit(true)()}
                >
                  Issue now
                </Button>
              </>
            ) : (
              <Button type="submit" variant="primary" disabled={act.isPending || !!preview.error}>
                Send to the principal
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CertificateSheet({
  certificate: c,
  canApprove,
  onClose,
}: {
  certificate: Certificate;
  canApprove: boolean;
  onClose: () => void;
}) {
  const act = useCertificateAction();
  const [asking, setAsking] = useState<'decline' | 'cancel' | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const full = useCertificateFull(c);

  const run = (kind: 'issue' | 'decline' | 'cancel') => {
    setError(null);
    act.mutate(kind === 'issue' ? { kind, id: c.id } : { kind, id: c.id, reason }, {
      onSuccess: (x) => {
        toast.success(
          kind === 'issue'
            ? `Issued ${x.number}`
            : kind === 'decline'
              ? 'Certificate declined'
              : `${x.number} cancelled`,
        );
        setAsking(null);
        setReason('');
      },
      onError: (err) => setError(fieldErrors(err).reason ?? err.message),
    });
  };

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-lg"
        title={`${CERTIFICATE_TYPE_LABEL[c.type]}${c.number ? ` ${c.number}` : ''}`}
        description={`${c.student.name} · ${c.student.admissionNo} · ${c.yearLabel}`}
      >
        <div className="flex flex-col gap-5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONE[c.status]}>{CERTIFICATE_STATUS_LABEL[c.status]}</Badge>
            <span className="text-muted">
              Asked {formatIst(c.requestedAt)}
              {c.requestedBy ? ` by ${c.requestedBy}` : ''}
            </span>
          </div>
          {c.decidedAt ? (
            <p className="text-muted">
              {c.status === 'declined' ? 'Declined' : 'Issued'} {formatIst(c.decidedAt)}
              {c.decidedBy ? ` by ${c.decidedBy}` : ''}
              {c.declineReason ? `: “${c.declineReason}”` : ''}
            </p>
          ) : null}
          {c.cancelledAt ? (
            <p className="rounded-[var(--radius-input)] bg-danger/10 p-3">
              Cancelled {formatIst(c.cancelledAt)}
              {c.cancelledBy ? ` by ${c.cancelledBy}` : ''}: “{c.cancelReason}”. Its QR code now
              shows it as cancelled.
            </p>
          ) : null}

          <section
            aria-label="Certificate text"
            className="flex flex-col gap-2 rounded-[var(--radius-input)] bg-surface-2 p-3"
          >
            <p className="text-xs font-medium uppercase tracking-wider text-muted">
              {c.status === 'requested' ? 'What will print (from the record today)' : 'As issued'}
            </p>
            {full.isLoading ? (
              <Skeleton className="h-20" />
            ) : full.content ? (
              certificateText(c.type, full.content).map((line) => <p key={line}>{line}</p>)
            ) : (
              <p className="text-danger">
                This student can’t have this certificate now (not studying here this year).
              </p>
            )}
          </section>

          {c.status === 'issued' || c.status === 'cancelled' ? (
            <Link
              to={PRINT(c.id)}
              className="flex w-fit items-center gap-1.5 font-medium text-brand-text underline underline-offset-2"
            >
              <Printer aria-hidden className="size-4" /> Open to print
            </Link>
          ) : null}

          {canApprove && (c.status === 'requested' || c.status === 'issued') ? (
            asking ? (
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(asking);
                }}
              >
                <Field
                  label={asking === 'decline' ? 'Why decline it?' : 'Why cancel it?'}
                  hint={
                    asking === 'cancel'
                      ? 'The number is kept; it will not be used again.'
                      : undefined
                  }
                  error={error ?? undefined}
                >
                  {(p) => (
                    <Input
                      {...p}
                      autoFocus
                      maxLength={200}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  )}
                </Field>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" onClick={() => setAsking(null)}>
                    Back
                  </Button>
                  <Button type="submit" variant="destructive" disabled={act.isPending}>
                    {asking === 'decline' ? 'Decline' : 'Cancel certificate'}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex flex-col gap-2">
                {error ? (
                  <p className="text-danger" role="alert">
                    {error}
                  </p>
                ) : null}
                <div className="flex flex-wrap justify-end gap-2">
                  {c.status === 'requested' ? (
                    <>
                      <Button variant="ghost" onClick={() => setAsking('decline')}>
                        Decline
                      </Button>
                      <Button
                        variant="primary"
                        disabled={act.isPending || !full.content}
                        onClick={() => run('issue')}
                      >
                        Issue
                      </Button>
                    </>
                  ) : (
                    <Button variant="ghost" onClick={() => setAsking('cancel')}>
                      Cancel certificate
                    </Button>
                  )}
                </div>
              </div>
            )
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The list leaves out what prints; fetch it for the sheet. */
function useCertificateFull(c: Certificate) {
  const one = useCertificate(c.id);
  return { isLoading: one.isLoading, content: one.data?.content ?? null };
}
