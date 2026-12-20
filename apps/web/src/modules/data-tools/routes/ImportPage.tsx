import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { createContext, useContext, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  DATA_TOOLS_PERMISSIONS,
  IMPORT_LIMITS,
  IMPORT_COLUMNS,
  type ImportEntity,
  type ImportJob,
  type ImportRowOutcome,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  cn,
  Dialog,
  DialogContent,
  ErrorState,
  Skeleton,
  toast,
  TableScroll,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import { formatIst, timeAgo } from '../../../lib/format';
import { downloadFile } from '../../../lib/documents';
import { toBase64, useCancel, useCommit, useImport, useImports, useUpload } from '../api';

/** Everything that differs between importing students and staff. */
const COPY: Record<
  ImportEntity,
  {
    list: string;
    listLabel: string;
    page: string;
    title: string;
    intro: string;
    one: string;
    many: string;
    templateHint: string;
    existing: string;
    skipHint: string;
    rejectHint: string;
    codeLabel: string;
    /** After a commit, e.g. "added to the register". */
    done?: string;
  }
> = {
  students: {
    list: '/students',
    listLabel: 'Students',
    page: '/students/import',
    title: 'Import students',
    intro: 'Bring a class list in from Excel.',
    one: 'student',
    many: 'students',
    templateHint:
      "The Excel template has drop-downs, keeps mobiles and IDs as text, and lists the classes you've set up for this year.",
    existing: 'Students already in the register (same admission no.)',
    skipHint: 'Use this to add new students from a full class list.',
    rejectHint: 'Use this when every row should be a new admission.',
    codeLabel: 'Adm. no.',
  },
  staff: {
    list: '/staff',
    listLabel: 'Staff',
    page: '/staff/import',
    title: 'Import staff',
    intro: 'Bring your staff list in from Excel.',
    one: 'staff member',
    many: 'staff',
    templateHint: 'The Excel template has drop-downs and keeps employee codes and mobiles as text.',
    existing: 'Staff already on record (same employee code)',
    skipHint: 'Use this to add new people from a full staff list.',
    rejectHint: 'Use this when every row should be a new person.',
    codeLabel: 'Employee code',
  },
  fee_opening_balances: {
    list: '/fees/opening-balances',
    listLabel: 'Opening balances',
    page: '/fees/opening-balances/import',
    title: 'Import opening balances',
    intro:
      "Bring in each student's balance from your old register: what they still owe, or money paid ahead (a minus amount). The principal approves the batch before anything changes.",
    one: 'balance',
    many: 'balances',
    templateHint:
      'One row per student for this academic year: admission no. and amount in rupees (negative = credit).',
    existing:
      'Students who already have an opening balance this year (or one waiting for approval)',
    skipHint: 'Use this to add the students who are new in this file.',
    rejectHint: 'Use this when every student in the file should be new.',
    codeLabel: 'Adm. no.',
    done: 'sent to the principal for approval',
  },
  library_books: {
    list: '/library-books',
    listLabel: 'Library books',
    page: '/library-books/import',
    title: 'Import library books',
    intro:
      'Bring your old accession register in from Excel: one row per copy. Rows with the same ISBN, or the same title and author, become copies of one book.',
    one: 'copy',
    many: 'copies',
    templateHint:
      'Accession no. as in the book (blank = next free number), title, author, ISBN, price in rupees and shelf.',
    existing: 'Copies whose accession no. is already in the catalogue',
    skipHint: 'Use this to add only the copies that are new in this file.',
    rejectHint: 'Use this when every accession no. in the file should be new.',
    codeLabel: 'Acc. no.',
  },
};
const EntityCtx = createContext<ImportEntity>('students');
const useCopy = () => {
  const entity = useContext(EntityCtx);
  return { entity, ...COPY[entity] };
};
const plural = (n: number, c: { one: string; many: string }) => (n === 1 ? c.one : c.many);

const STATUS_LABEL: Record<ImportJob['status'], string> = {
  validated: 'Checked',
  committing: 'Saving',
  committed: 'Imported',
  cancelled: 'Discarded',
  expired: 'Expired',
  failed: 'Failed',
};
const STATUS_TONE: Record<
  ImportJob['status'],
  'success' | 'warning' | 'danger' | 'neutral' | 'brand'
> = {
  validated: 'brand',
  committing: 'neutral',
  committed: 'success',
  cancelled: 'neutral',
  expired: 'neutral',
  failed: 'danger',
};

export default function StudentImportPage() {
  return <ImportScreen entity="students" />;
}

export function ImportScreen({ entity }: { entity: ImportEntity }) {
  return (
    <EntityCtx.Provider value={entity}>
      <ImportBody />
    </EntityCtx.Provider>
  );
}

function ImportBody() {
  const c = useCopy();
  const search = useSearch({ strict: false }) as { job?: string };
  const navigate = useNavigate();
  const jobId = search.job;
  const open = (id?: string) =>
    void navigate({ to: c.page, search: (id ? { job: id } : {}) as never, replace: !id });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex max-w-2xl flex-col gap-3">
        <Link
          to={c.list}
          className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text touch:min-h-11"
        >
          <ArrowLeft className="size-4" /> {c.listLabel}
        </Link>
        <h1 className="text-[2rem] font-semibold">{c.title}</h1>
        <p className="text-muted">
          {c.intro} We check every row first and show you exactly what will happen. Nothing is saved
          until you confirm.
        </p>
      </header>
      {jobId ? <JobView id={jobId} onDone={() => open()} /> : <Start onChecked={open} />}
      <History current={jobId} onOpen={open} />
    </div>
  );
}

/* --------------------------------------------------------------- step 1–2 */

function Start({ onChecked }: { onChecked: (id: string) => void }) {
  const c = useCopy();
  const canCreate = useCan(DATA_TOOLS_PERMISSIONS.importCreate);
  const upload = useUpload();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [onDuplicate, setOnDuplicate] = useState<'skip' | 'reject'>('skip');
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyTemplate, setBusyTemplate] = useState<string | null>(null);

  const pick = (f: File | undefined) => {
    setError(null);
    if (!f) return;
    if (!/\.(xlsx|csv)$/i.test(f.name)) return setError('Choose an .xlsx or .csv file.');
    if (f.size > IMPORT_LIMITS.maxBytes)
      return setError('The file is larger than 2 MB. Split it into smaller files.');
    setFile(f);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    pick(e.dataTransfer.files[0]);
  };
  const check = async () => {
    if (!file) return;
    setError(null);
    try {
      const job = await upload.mutateAsync({
        entity: c.entity,
        fileName: file.name,
        file: await toBase64(file),
        onDuplicate,
      });
      onChecked(job.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The file could not be checked.');
    }
  };
  const template = async (format: 'xlsx' | 'csv') => {
    setBusyTemplate(format);
    try {
      await downloadFile(
        `/data/imports/templates/${c.entity}?format=${format}`,
        `${c.entity}-template.${format}`,
        { serverName: true },
      );
    } catch (err) {
      toast.error("The template didn't download", { description: (err as Error).message });
    } finally {
      setBusyTemplate(null);
    }
  };

  if (!canCreate) return null;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_1.4fr]">
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-col gap-1">
          <h2 className="font-medium">1. Get the template</h2>
          <p className="text-sm text-muted">{c.templateHint}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            loading={busyTemplate === 'xlsx'}
            onClick={() => void template('xlsx')}
          >
            <FileSpreadsheet /> Excel template
          </Button>
          <Button
            variant="ghost"
            loading={busyTemplate === 'csv'}
            onClick={() => void template('csv')}
          >
            <Download /> CSV
          </Button>
        </div>
        <details className="rounded-[var(--radius-input)] border border-border text-sm">
          <summary className="flex h-10 items-center px-3 font-medium">Columns</summary>
          <ul className="flex flex-col gap-1.5 border-t border-border p-3">
            {IMPORT_COLUMNS[c.entity].map((col) => (
              <li key={col.key} className="flex gap-2">
                <span className={cn('w-36 shrink-0', col.required && 'font-medium')}>
                  {col.header}
                  {col.required ? <span className="text-brand-text"> *</span> : null}
                </span>
                <span className="text-muted">{col.help}</span>
              </li>
            ))}
          </ul>
        </details>
      </Card>

      <Card className="flex flex-col gap-4 p-5">
        <h2 className="font-medium">2. Upload and check</h2>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            'flex flex-col items-center gap-3 rounded-[var(--radius-card)] border border-dashed px-6 py-10 text-center transition-colors',
            dragging ? 'border-brand bg-brand/5' : 'border-border-strong',
          )}
        >
          <Upload className="size-6 text-muted" aria-hidden />
          {file ? (
            <p className="text-sm">
              <span className="font-medium">{file.name}</span>{' '}
              <span className="text-muted">({Math.max(1, Math.round(file.size / 1024))} KB)</span>
            </p>
          ) : (
            <p className="text-sm text-muted">
              Drop an .xlsx or .csv file here, up to 2 MB and 2,000 rows.
            </p>
          )}
          <input
            ref={input}
            type="file"
            accept=".xlsx,.csv"
            aria-label="Excel or CSV file"
            className="sr-only"
            onChange={(e) => pick(e.target.files?.[0])}
          />
          <Button variant="outline" size="sm" onClick={() => input.current?.click()}>
            {file ? 'Choose another file' : 'Choose file'}
          </Button>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[0.929rem] font-medium">{c.existing}</legend>
          {(
            [
              ['skip', 'Skip them', c.skipHint],
              ['reject', 'Show them as errors', c.rejectHint],
            ] as const
          ).map(([v, label, hint]) => (
            <label key={v} className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input
                type="radio"
                name="dup"
                checked={onDuplicate === v}
                onChange={() => setOnDuplicate(v)}
                className="mt-0.5 size-4 accent-[var(--brand)]"
              />
              <span>
                {label}
                <span className="block text-muted">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {error ? (
          <p
            role="alert"
            className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
          >
            {error}
          </p>
        ) : null}
        <Button
          variant="primary"
          className="self-end"
          disabled={!file}
          loading={upload.isPending}
          onClick={() => void check()}
        >
          Check file
        </Button>
      </Card>
    </div>
  );
}

/* --------------------------------------------------------------- step 3 */

type Filter = 'all' | ImportRowOutcome['status'];

function JobView({ id, onDone }: { id: string; onDone: () => void }) {
  const c = useCopy();
  const q = useImport(id);
  const canCommit = useCan(DATA_TOOLS_PERMISSIONS.importCommit);
  const commit = useCommit();
  const cancel = useCancel();
  const [filter, setFilter] = useState<Filter>('all');
  const [confirming, setConfirming] = useState(false);
  // One key per page visit: a double click or a retry can't import twice.
  const [key] = useState(() => crypto.randomUUID());

  const job = q.data;
  const rows = useMemo(
    () => (job?.rows ?? []).filter((r) => filter === 'all' || r.status === filter),
    [job, filter],
  );

  if (q.isLoading) return <Skeleton className="h-72 w-full" />;
  if (q.error || !job) {
    return (
      <ErrorState
        detail={q.error?.message ?? 'This import could not be loaded.'}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  }

  const s = job.summary;
  const live = job.status === 'validated';
  const doCommit = () =>
    commit.mutate(
      { id, idempotencyKey: key },
      {
        onSuccess: (j) => {
          setConfirming(false);
          toast.success(`${j.result?.created ?? 0} ${plural(j.result?.created ?? 0, c)} imported`, {
            description: j.result?.skipped ? `${j.result.skipped} skipped.` : undefined,
          });
        },
        onError: (err) => {
          setConfirming(false);
          toast.error('The import was not saved', { description: err.message });
        },
      },
    );

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-5">
        <div className="flex flex-col gap-1">
          <h2 className="flex items-center gap-2 font-medium">
            <FileSpreadsheet className="size-4 text-muted" aria-hidden />
            {job.fileName}
            <Badge tone={STATUS_TONE[job.status]}>{STATUS_LABEL[job.status]}</Badge>
          </h2>
          <p className="text-sm text-muted">
            {live
              ? `Checked ${timeAgo(job.createdAt)}. This check stays valid until ${formatIst(job.expiresAt)}.`
              : job.status === 'committed'
                ? `Imported ${job.committedAt ? timeAgo(job.committedAt) : ''}. Row details are cleared after import; the error report stays.`
                : 'Row details have been cleared. Upload the file again to start over.'}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onDone}>
          <RotateCcw /> New import
        </Button>
      </div>

      {job.status === 'committed' && job.result ? (
        <div className="flex flex-col items-start gap-3 border-b border-border bg-success/5 p-5">
          <p className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="size-5 text-success" aria-hidden />
            {job.result.created} {plural(job.result.created, c)} {c.done ?? 'added to the register'}
            {job.result.skipped ? `, ${job.result.skipped} skipped` : ''}.
          </p>
          <Button asChild variant="outline" size="sm">
            <Link to={c.list}>Open {c.listLabel.toLowerCase()}</Link>
          </Button>
        </div>
      ) : null}

      <dl className="grid grid-cols-2 border-b border-border sm:grid-cols-4">
        <Stat label="Rows" value={s.total} />
        <Stat
          label={job.status === 'committed' ? 'Added' : 'Will be added'}
          value={s.create}
          tone="success"
        />
        <Stat label="Skipped" value={s.skip} />
        <Stat label="Errors" value={s.error} tone={s.error ? 'danger' : undefined} />
      </dl>

      {job.ignoredColumns.length ? (
        <p className="border-b border-border px-5 py-3 text-sm text-muted">
          Ignored columns we don't recognise: {job.ignoredColumns.join(', ')}.
        </p>
      ) : null}

      {job.rows.length ? (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
            {(['all', 'error', 'create', 'skip'] as const).map((f) => (
              <Button
                key={f}
                size="sm"
                variant={filter === f ? 'soft' : 'ghost'}
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
              >
                {{ all: 'All', error: 'Errors', create: 'To add', skip: 'Skipped' }[f]}
                <span className="tabular text-muted">
                  {f === 'all'
                    ? s.total
                    : f === 'error'
                      ? s.error
                      : f === 'create'
                        ? s.create
                        : s.skip}
                </span>
              </Button>
            ))}
          </div>
          <TableScroll className="max-h-[480px]">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Rows</caption>
              <thead className="sticky top-0 bg-surface-1">
                <tr className="border-b border-border text-xs text-muted">
                  <th className="h-9 px-4 font-medium">Row</th>
                  <th className="h-9 px-4 font-medium">{c.codeLabel}</th>
                  <th className="h-9 px-4 font-medium">Name</th>
                  {c.entity === 'students' ? <th className="h-9 px-4 font-medium">Class</th> : null}
                  <th className="h-9 px-4 font-medium">Result</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.row} className="border-b border-border/70 align-top last:border-0">
                    <td className="px-4 py-2.5 tabular text-muted">{r.row}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{r.admissionNo ?? '—'}</td>
                    <td className="px-4 py-2.5">
                      {r.name ?? <span className="text-muted">—</span>}
                    </td>
                    {c.entity === 'students' ? (
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {r.placement ?? <span className="text-muted">—</span>}
                      </td>
                    ) : null}
                    <td className="px-4 py-2.5">
                      {r.status === 'create' ? (
                        <Badge tone="success">Will be added</Badge>
                      ) : r.status === 'skip' ? (
                        <span className="text-muted">{r.issues[0]?.message ?? 'Skipped'}</span>
                      ) : (
                        <ul className="flex flex-col gap-0.5">
                          {r.issues.map((i, n) => (
                            <li key={n} className="flex gap-1.5 text-danger">
                              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                              <span>
                                {i.column ? (
                                  <span className="font-medium">{i.column}: </span>
                                ) : null}
                                {i.message}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-muted">No rows here.</p>
            ) : null}
          </TableScroll>
        </>
      ) : null}

      <div className="flex flex-col-reverse gap-2 border-t border-border p-4 sm:flex-row sm:items-center">
        {s.error ? (
          <Button
            variant="ghost"
            className="sm:mr-auto"
            onClick={() =>
              void downloadFile(`/data/imports/${id}/errors.csv`, 'import-errors.csv', {
                serverName: true,
              }).catch((e: Error) =>
                toast.error("The report didn't download", { description: e.message }),
              )
            }
          >
            <Download /> Error report
          </Button>
        ) : (
          <span className="sm:mr-auto" />
        )}
        {live ? (
          <>
            <Button
              variant="ghost"
              loading={cancel.isPending}
              onClick={() => cancel.mutate(id, { onSuccess: onDone })}
            >
              Discard
            </Button>
            {canCommit ? (
              <Button
                variant="primary"
                disabled={s.create === 0}
                onClick={() => setConfirming(true)}
              >
                {s.create === 0 ? 'Nothing to import' : `Import ${s.create} ${plural(s.create, c)}`}
              </Button>
            ) : null}
          </>
        ) : null}
      </div>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent
          title={`Import ${s.create} ${plural(s.create, c)}?`}
          description={`We check the file once more against the register, then add every valid row in one go.${s.error ? ` The ${s.error} rows with errors are left out; fix them and import them in a new file.` : ''}`}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button variant="primary" loading={commit.isPending} onClick={doCommit}>
                Import now
              </Button>
            </>
          }
        />
      </Dialog>
    </Card>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: 'success' | 'danger';
}) {
  return (
    <div className="flex flex-col gap-0.5 border-border px-5 py-4 [&:not(:last-child)]:border-r">
      <dt className="text-xs text-muted">{label}</dt>
      <dd
        className={cn(
          'text-2xl font-semibold tabular',
          tone === 'success' && value > 0 && 'text-success',
          tone === 'danger' && value > 0 && 'text-danger',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/* ---------------------------------------------------------------- history */

function History({ current, onOpen }: { current?: string; onOpen: (id: string) => void }) {
  const { entity } = useCopy();
  const q = useImports();
  const jobs = (q.data?.data ?? []).filter((j) => j.entity === entity);
  if (q.isLoading) return <Skeleton className="h-32 w-full" />;
  if (!jobs.length) return null;
  return (
    <section aria-labelledby="hist" className="flex flex-col gap-2">
      <h2 id="hist" className="text-sm font-medium text-muted">
        Recent imports
      </h2>
      <Card className="divide-y divide-border overflow-hidden">
        {jobs.slice(0, 10).map((j) => (
          <button
            key={j.id}
            type="button"
            onClick={() => onOpen(j.id)}
            className={cn(
              'flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-left text-sm transition-colors hover:bg-surface-2',
              j.id === current && 'bg-surface-2',
            )}
          >
            <span className="min-w-0 flex-1 truncate font-medium">{j.fileName}</span>
            <Badge tone={STATUS_TONE[j.status]}>{STATUS_LABEL[j.status]}</Badge>
            <span className="tabular text-muted">
              {j.result
                ? `${j.result.created} added, ${j.result.skipped} skipped`
                : `${j.summary.create} ok, ${j.summary.error} errors`}
            </span>
            <time
              dateTime={j.createdAt}
              title={formatIst(j.createdAt)}
              className="w-28 text-right text-muted"
            >
              {timeAgo(j.createdAt)}
            </time>
          </button>
        ))}
      </Card>
    </section>
  );
}
