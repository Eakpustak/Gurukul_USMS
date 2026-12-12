import { Link } from '@tanstack/react-router';
import { Award, Plus, Printer, Search } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  CERTIFICATE_STATUS_LABEL,
  CERTIFICATE_TYPES,
  CERTIFICATE_TYPE_LABEL,
  CONDUCTS,
  CONDUCT_LABEL,
  TC_PROMOTIONS,
  TC_PROMOTION_LABEL,
  financialYearOf,
  formatPaise,
  todayIst,
  type Certificate,
  type CertificateDues,
  type CertificateStatus,
  type CertificateType,
  type Conduct,
  type TcPromotion,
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
import { formatDate, formatIst, timeAgo } from '../../../lib/format';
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
          years={list.data.years}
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
  years,
  canApprove,
  onClose,
  onDone,
}: {
  open: boolean;
  years: Array<{ id: string; label: string; isCurrent: boolean }>;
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
  const [tc, setTc] = useState<TcForm>(() => emptyTc());
  const [duesReason, setDuesReason] = useState('');
  // Fee certificate period: "fy:2026" or "year:<id>" (§13 (20)).
  const thisFy = financialYearOf(todayIst());
  const [period, setPeriod] = useState(`fy:${thisFy}`);
  const [tuition, setTuition] = useState<Set<string> | null>(null);
  const periodQuery = period.startsWith('fy:')
    ? { fy: Number(period.slice(3)) }
    : { periodYearId: period.slice(5) };
  const preview = usePreview(
    student?.id,
    type,
    type === 'tc' ? { leftOn: tc.leftOn || undefined } : type === 'fee' ? periodQuery : {},
  );
  const feeHeads = preview.data?.content.fee?.heads ?? [];
  // Until the office changes them, the heads the app suggests as tuition.
  const tuitionIds = tuition ?? new Set(feeHeads.filter((h) => h.tuition).map((h) => h.headId));
  const act = useCertificateAction();
  const auto = preview.data?.content.tc?.auto ?? null;
  const owed = preview.data?.dues?.owedPaise ?? 0;

  useEffect(() => {
    if (!open) {
      setStudent(null);
      setText('');
      setPurpose('');
      setConduct('');
      setRemark('');
      setErrors({});
      setTc(emptyTc());
      setDuesReason('');
      setPeriod(`fy:${financialYearOf(todayIst())}`);
      setTuition(null);
    }
  }, [open]);
  const setT = (k: keyof TcForm) => (e: { target: { value: string } }) =>
    setTc((f) => ({ ...f, [k]: e.target.value }));

  const submit = (issueNow: boolean) => (e?: FormEvent) => {
    e?.preventDefault();
    const next: Record<string, string> = {};
    if (!student) next.studentId = 'Choose the student';
    if (type === 'bonafide' && purpose.trim().length < 3) next.purpose = 'Enter what it is for';
    if ((type === 'character' || type === 'tc') && !conduct) next.conduct = 'Choose the conduct';
    if (type === 'tc') {
      if (!tc.leftOn) next.leftOn = 'Enter the leaving date';
      if (tc.reason.trim().length < 3) next['tc.reason'] = 'Enter the reason for leaving';
      if (tc.lastExam.trim().length < 2) next['tc.lastExam'] = 'Enter the last exam and its result';
      if (issueNow && owed > 0 && duesReason.trim().length < 3)
        next.duesReason = 'Give a reason to issue it with fees owed';
    }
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
          ...(type === 'tc' ? { leftOn: tc.leftOn, tc: tcBody(tc, auto) } : {}),
          ...(type === 'fee'
            ? {
                fee: period.startsWith('fy:')
                  ? { fy: Number(period.slice(3)), tuitionHeadIds: [...tuitionIds] }
                  : { yearId: period.slice(5), tuitionHeadIds: [...tuitionIds] },
              }
            : {}),
          ...(issueNow && owed > 0 ? { duesReason } : {}),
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

          {type === 'fee' ? (
            <FeeFields
              period={period}
              setPeriod={(v) => {
                setPeriod(v);
                setTuition(null);
              }}
              thisFy={thisFy}
              years={years}
              heads={feeHeads}
              tuition={tuitionIds}
              toggle={(id) => {
                const next = new Set(tuitionIds);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                setTuition(next);
              }}
            />
          ) : type === 'bonafide' ? (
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

          {type === 'tc' ? (
            <TcFields
              tc={tc}
              set={setT}
              setPromotion={(v) => setTc((f) => ({ ...f, promotion: v }))}
              errors={errors}
              askDays={!!preview.data && auto?.workingDays === null}
              askPaidUpTo={!!preview.data && auto?.duesPaidUpTo === null}
            />
          ) : null}

          {type === 'tc' && preview.data?.dues ? <DuesNote dues={preview.data.dues} /> : null}
          {type === 'tc' && canApprove && owed > 0 ? (
            <Field
              label="Reason to issue it now with fees owed (principal)"
              hint="Only needed for Issue now. Kept with the TC and in the audit log."
              error={errors.duesReason}
            >
              {(p) => (
                <Input
                  {...p}
                  maxLength={200}
                  value={duesReason}
                  onChange={(e) => setDuesReason(e.target.value)}
                />
              )}
            </Field>
          ) : null}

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
                    ...preview.data.content,
                    purpose: purpose.trim() || null,
                    conduct: conduct || null,
                    remark: remark.trim() || null,
                  }).map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                  {type === 'tc' && auto ? (
                    <p className="text-muted">
                      From the record: first admitted {auto.firstAdmission.date}
                      {auto.firstAdmission.classLabel
                        ? ` in ${auto.firstAdmission.classLabel}`
                        : ''}
                      {auto.subjects.length ? ` · subjects ${auto.subjects.join(', ')}` : ''}
                      {auto.workingDays !== null
                        ? ` · present ${auto.daysPresent} of ${auto.workingDays} days`
                        : ''}
                      {auto.duesPaidUpTo ? ` · fees paid up to ${auto.duesPaidUpTo}` : ''}.
                    </p>
                  ) : null}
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

interface TcForm {
  leftOn: string;
  reason: string;
  nationality: string;
  lastExam: string;
  failed: string;
  promotion: TcPromotion;
  promotedTo: string;
  concession: string;
  ncc: string;
  games: string;
  applicationDate: string;
  workingDays: string;
  daysPresent: string;
  duesPaidUpTo: string;
}
const emptyTc = (): TcForm => ({
  leftOn: todayIst(),
  reason: '',
  nationality: 'Indian',
  lastExam: '',
  failed: 'No',
  promotion: 'na',
  promotedTo: '',
  concession: 'None',
  ncc: '',
  games: '',
  applicationDate: todayIst(),
  workingDays: '',
  daysPresent: '',
  duesPaidUpTo: '',
});
const num = (v: string) => (v.trim() === '' ? null : Number(v));
/** The office's TC fields as sent; days and "paid up to" only when the app has none. */
const tcBody = (
  f: TcForm,
  auto: { workingDays: number | null; duesPaidUpTo: string | null } | null,
) => ({
  reason: f.reason,
  nationality: f.nationality || 'Indian',
  lastExam: f.lastExam,
  failed: f.failed || 'No',
  promotion: f.promotion,
  promotedTo: f.promotion === 'yes' ? f.promotedTo.trim() || null : null,
  concession: f.concession || 'None',
  ncc: f.ncc.trim() || null,
  games: f.games.trim() || null,
  applicationDate: f.applicationDate,
  workingDays: auto?.workingDays === null ? num(f.workingDays) : null,
  daysPresent: auto?.workingDays === null ? num(f.daysPresent) : null,
  duesPaidUpTo: auto?.duesPaidUpTo === null ? f.duesPaidUpTo.trim() || null : null,
});

function TcFields({
  tc,
  set,
  setPromotion,
  errors,
  askDays,
  askPaidUpTo,
}: {
  tc: TcForm;
  set: (k: keyof TcForm) => (e: { target: { value: string } }) => void;
  setPromotion: (v: TcPromotion) => void;
  errors: Record<string, string>;
  askDays: boolean;
  askPaidUpTo: boolean;
}) {
  const text = (k: keyof TcForm, label: string, hint?: string, max = 120) => (
    <Field label={label} hint={hint} error={errors[`tc.${k}`] ?? errors[k]}>
      {(p) => <Input {...p} maxLength={max} value={tc[k]} onChange={set(k)} />}
    </Field>
  );
  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-1.5 text-sm font-medium">Transfer certificate</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Leaving date"
          hint="The student is marked Left on this date"
          error={errors.leftOn}
        >
          {(p) => (
            <Input {...p} type="date" max={todayIst()} value={tc.leftOn} onChange={set('leftOn')} />
          )}
        </Field>
        <Field label="Parent applied on" error={errors['tc.applicationDate']}>
          {(p) => (
            <Input
              {...p}
              type="date"
              max={todayIst()}
              value={tc.applicationDate}
              onChange={set('applicationDate')}
            />
          )}
        </Field>
      </div>
      {text('reason', 'Reason for leaving', 'E.g. Parents moving to another city')}
      {text('lastExam', 'Last exam taken, with result', 'E.g. Annual exam 2025-26: passed')}
      <div className="grid gap-4 sm:grid-cols-2">
        {text('failed', 'Failed in the same class?', 'No, Once or Twice', 60)}
        <Field label="Qualified for promotion?">
          {(p) => (
            <select
              {...p}
              className={inputClass}
              value={tc.promotion}
              onChange={(e) => setPromotion(e.target.value as TcPromotion)}
            >
              {TC_PROMOTIONS.map((x) => (
                <option key={x} value={x}>
                  {TC_PROMOTION_LABEL[x]}
                </option>
              ))}
            </select>
          )}
        </Field>
        {tc.promotion === 'yes' ? text('promotedTo', 'Promoted to', 'E.g. Class 8', 40) : null}
        {text('nationality', 'Nationality', undefined, 40)}
        {text('concession', 'Fee concession', 'None, or what it was', 80)}
        {text('ncc', 'NCC / Scout / Guide (optional)', undefined, 80)}
        {text('games', 'Games, activities (optional)')}
      </div>
      {askDays ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Working days (optional)" hint="Attendance isn’t kept in the app this year">
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                value={tc.workingDays}
                onChange={set('workingDays')}
              />
            )}
          </Field>
          <Field label="Days present (optional)">
            {(p) => (
              <Input
                {...p}
                inputMode="decimal"
                value={tc.daysPresent}
                onChange={set('daysPresent')}
              />
            )}
          </Field>
        </div>
      ) : null}
      {askPaidUpTo
        ? text('duesPaidUpTo', 'Fees paid up to (optional)', 'E.g. March 2027', 60)
        : null}
    </fieldset>
  );
}

/** Fee certificate: the period and which heads are tuition (§13 (20), (21)). */
function FeeFields({
  period,
  setPeriod,
  thisFy,
  years,
  heads,
  tuition,
  toggle,
}: {
  period: string;
  setPeriod: (v: string) => void;
  thisFy: number;
  years: Array<{ id: string; label: string; isCurrent: boolean }>;
  heads: Array<{ headId: string; name: string; paise: number }>;
  tuition: Set<string>;
  toggle: (headId: string) => void;
}) {
  const fyLabel = (y: number) => `Financial year ${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-1.5 text-sm font-medium">Fee certificate</legend>
      <Field
        label="Period"
        hint="The financial year (April to March) is what the income tax claim needs"
      >
        {(p) => (
          <select
            {...p}
            className={inputClass}
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          >
            {[thisFy, thisFy - 1, thisFy - 2].map((y) => (
              <option key={y} value={`fy:${y}`}>
                {fyLabel(y)}
              </option>
            ))}
            {years.map((y) => (
              <option key={y.id} value={`year:${y.id}`}>
                Academic year {y.label}
                {y.isCurrent ? ' (this year)' : ''}
              </option>
            ))}
          </select>
        )}
      </Field>
      {heads.length ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-medium">Which fees are tuition fees?</p>
          <p className="text-xs text-muted">
            Their total is stated separately, for the parent’s tax claim.
          </p>
          <ul className="flex flex-col gap-1">
            {heads.map((h) => (
              <li key={h.headId}>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="accent-[var(--color-brand)]"
                    checked={tuition.has(h.headId)}
                    onChange={() => toggle(h.headId)}
                  />
                  {h.name}
                  <span className="text-muted tabular-nums">{formatPaise(h.paise)}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </fieldset>
  );
}

/** Fees owed by the leaving date (§13 (13)): a TC waits for them or the principal's reason. */
function DuesNote({ dues }: { dues: CertificateDues }) {
  if (!dues.owedPaise)
    return (
      <p className="rounded-[var(--radius-input)] bg-success/10 p-3 text-sm">
        No fees owed by the leaving date.
      </p>
    );
  return (
    <div className="rounded-[var(--radius-input)] bg-warning/10 p-3 text-sm" role="status">
      <p className="font-medium">
        {formatPaise(dues.owedPaise)} in fees is owed by the leaving date.
      </p>
      <ul className="mt-1 text-muted">
        {dues.items.map((i) => (
          <li key={`${i.name}-${i.dueOn}`}>
            {i.name} (due {i.dueOn}): {formatPaise(i.outstandingPaise)}
            {i.finePaise ? ` + late fine ${formatPaise(i.finePaise)}` : ''}
          </li>
        ))}
      </ul>
      <p className="mt-1">
        The principal can issue the TC only once this is paid, or with a reason.
      </p>
    </div>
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
  const [asking, setAsking] = useState<'issue' | 'decline' | 'cancel' | 'copy' | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const full = useCertificateFull(c);

  const owed = full.dues?.owedPaise ?? 0;
  const run = (kind: 'issue' | 'decline' | 'cancel' | 'copy') => {
    setError(null);
    act.mutate(
      kind === 'issue'
        ? { kind, id: c.id, duesReason: owed > 0 ? reason : null }
        : { kind, id: c.id, reason },
      {
        onSuccess: (x) => {
          toast.success(
            kind === 'issue'
              ? `Issued ${x.number}${x.type === 'tc' ? '; the student is marked Left' : ''}`
              : kind === 'decline'
                ? 'Certificate declined'
                : kind === 'copy'
                  ? `Duplicate copy ${x.copies.at(-1)?.copyNo ?? ''} recorded`
                  : `${x.number} cancelled`,
          );
          setAsking(null);
          setReason('');
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          setError(fe.reason ?? fe.duesReason ?? err.message);
        },
      },
    );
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
          {c.type === 'tc' && c.leftOn ? (
            <p className="text-muted">
              Leaving date {formatDate(c.leftOn)}
              {c.status === 'requested' ? '; the student is marked Left when it is issued.' : '.'}
            </p>
          ) : null}
          {c.status === 'requested' && full.dues ? <DuesNote dues={full.dues} /> : null}
          {c.issuedWithDues ? (
            <p className="rounded-[var(--radius-input)] bg-warning/10 p-3">
              Issued with {formatPaise(c.issuedWithDues.paise)} in fees owed: “
              {c.issuedWithDues.reason}”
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
          {c.copies.length ? (
            <section aria-label="Duplicate copies" className="flex flex-col gap-1.5">
              <p className="text-xs font-medium uppercase tracking-wider text-muted">
                Duplicate copies
              </p>
              <ul className="flex flex-col gap-1">
                {c.copies.map((x) => (
                  <li key={x.copyNo} className="flex flex-wrap items-center gap-x-2">
                    <span>
                      Copy {x.copyNo}, {formatIst(x.issuedAt)}
                      {x.issuedBy ? ` by ${x.issuedBy}` : ''}: “{x.reason}”
                    </span>
                    <Link
                      to={PRINT(c.id)}
                      search={{ copy: x.copyNo } as never}
                      className="font-medium text-brand-text underline underline-offset-2"
                    >
                      Print
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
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
                  label={
                    asking === 'decline'
                      ? 'Why decline it?'
                      : asking === 'cancel'
                        ? 'Why cancel it?'
                        : asking === 'copy'
                          ? 'Why is a copy needed?'
                          : `Why issue it with ${formatPaise(owed)} in fees owed?`
                  }
                  hint={
                    asking === 'cancel'
                      ? 'The number is kept; it will not be used again.'
                      : asking === 'copy'
                        ? 'It prints marked DUPLICATE with the same number and today’s date.'
                        : asking === 'issue'
                          ? 'Kept with the TC and in the audit log.'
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
                  <Button
                    type="submit"
                    variant={
                      asking === 'decline' || asking === 'cancel' ? 'destructive' : 'primary'
                    }
                    disabled={act.isPending}
                  >
                    {asking === 'decline'
                      ? 'Decline'
                      : asking === 'cancel'
                        ? 'Cancel certificate'
                        : asking === 'copy'
                          ? 'Record the copy'
                          : 'Issue with fees owed'}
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
                        onClick={() => (owed > 0 ? setAsking('issue') : run('issue'))}
                      >
                        Issue
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button variant="ghost" onClick={() => setAsking('cancel')}>
                        Cancel certificate
                      </Button>
                      <Button variant="outline" onClick={() => setAsking('copy')}>
                        Duplicate copy
                      </Button>
                    </>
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
  return {
    isLoading: one.isLoading,
    content: one.data?.content ?? null,
    dues: one.data?.dues ?? null,
  };
}
