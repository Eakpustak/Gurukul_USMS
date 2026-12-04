import { Link } from '@tanstack/react-router';
import { ChevronRight, ClipboardList, Gauge, Pencil, Plus, Trophy } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  EXAM_KINDS,
  EXAM_KIND_LABEL,
  ExamInputSchema,
  type Exam,
  type ExamKind,
} from '@usms/shared';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  Switch,
  cn,
  inputClass,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { formatDate } from '../../../lib/format';
import { useDeleteExam, useExamSettings, useExams, useSaveExam, useSaveExamSettings } from '../api';
import { fieldErrors } from '../errors';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const SHEET: string = '/exams/$id';
const GRADING: string = '/exams/grading';
const RESULTS: string = '/exams/results';

export const examDays = (e: Pick<Exam, 'startsOn' | 'endsOn'>) =>
  e.startsOn === e.endsOn
    ? formatDate(e.startsOn)
    : `${formatDate(e.startsOn)} – ${formatDate(e.endsOn)}`;

export default function ExamsPage() {
  const [yearId, setYearId] = useState<string | undefined>();
  const q = useExams(yearId);
  const [editing, setEditing] = useState<Exam | 'new' | null>(null);
  const s = q.data;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Exams</h1>
          <p className="text-muted">
            The year&apos;s exams, each class&apos;s date sheet, its marks and results.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {s && s.years.length > 1 ? (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted">Academic year</span>
              <select
                value={s.year?.id ?? ''}
                onChange={(e) => setYearId(e.target.value)}
                className={cn(inputClass, 'h-9 min-w-36')}
              >
                {s.years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label}
                    {y.isCurrent ? ' (current)' : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {s?.canManage ? <HalfMarks /> : null}
          <Button asChild variant="outline">
            <Link to={GRADING}>
              <Gauge /> Grading
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to={RESULTS}>
              <Trophy /> Results
            </Link>
          </Button>
          {s?.canManage && s.year ? (
            <Button variant="primary" onClick={() => setEditing('new')}>
              <Plus /> Add exam
            </Button>
          ) : null}
        </div>
      </header>

      {q.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-[4.5rem] w-full rounded-[10px]" />
          ))}
        </div>
      ) : q.isError ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : !s?.year ? (
        <EmptyState icon={<ClipboardList />} title="No academic year yet">
          Add the academic year in Settings first.
        </EmptyState>
      ) : !s.data.length ? (
        <EmptyState icon={<ClipboardList />} title={`No exams in ${s.year.label} yet`}>
          {s.canManage
            ? 'Add the first one: a unit test, a term exam or the final exam.'
            : 'The office adds exams and date sheets here.'}
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          {s.data.map((e) => (
            <li
              key={e.id}
              className="flex items-stretch gap-1 rounded-[10px] border border-border bg-surface-1 shadow-card"
            >
              <Link
                to={SHEET}
                params={{ id: e.id } as never}
                className="flex min-h-[4.5rem] min-w-0 flex-1 flex-col justify-center gap-1 rounded-[10px] px-4 py-3 transition-colors duration-[120ms] hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{e.name}</span>
                  <Badge tone="brand">{EXAM_KIND_LABEL[e.kind]}</Badge>
                </span>
                <span className="flex flex-wrap gap-x-3 text-[0.929rem] text-muted">
                  <span>{examDays(e)}</span>
                  <span>
                    {e.papers
                      ? `${e.papers} ${e.papers === 1 ? 'paper' : 'papers'} · ${e.classes} ${e.classes === 1 ? 'class' : 'classes'}`
                      : 'No date sheet yet'}
                  </span>
                </span>
              </Link>
              <div className="flex items-center gap-1 pr-2">
                {s.canManage ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Change ${e.name}`}
                    onClick={() => setEditing(e)}
                  >
                    <Pencil />
                  </Button>
                ) : null}
                <ChevronRight className="size-4 text-muted" aria-hidden />
              </div>
            </li>
          ))}
        </ul>
      )}

      {s?.year ? (
        <ExamEditor
          open={editing !== null}
          exam={editing === 'new' ? null : editing}
          yearId={s.year.id}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

interface Form {
  name: string;
  kind: ExamKind;
  startsOn: string;
  endsOn: string;
}
const fromExam = (e: Exam | null): Form => ({
  name: e?.name ?? '',
  kind: e?.kind ?? 'term',
  startsOn: e?.startsOn ?? '',
  endsOn: e?.endsOn ?? '',
});

/** Add or change an exam (managers). */
function ExamEditor({
  open,
  exam,
  yearId,
  onClose,
}: {
  open: boolean;
  exam: Exam | null;
  yearId: string;
  onClose: () => void;
}) {
  const save = useSaveExam();
  const del = useDeleteExam();
  const [f, setF] = useState<Form>(() => fromExam(exam));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setF(fromExam(exam));
    setErrors({});
    setFormError(null);
    setConfirmDelete(false);
  }, [open, exam]);

  const set =
    <K extends keyof Form>(k: K) =>
    (v: Form[K]) =>
      setF((x) => ({ ...x, [k]: v }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = { yearId, ...f };
    // Same rules as the API, so mistakes show before sending.
    const check = ExamInputSchema.safeParse(body);
    if (!check.success) {
      setErrors(Object.fromEntries(check.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    const onError = (err: Error) => {
      const fe = fieldErrors(err);
      setErrors(fe);
      setFormError(Object.keys(fe).length ? null : err.message);
    };
    const onSuccess = (saved: Exam) => {
      toast.success(exam ? 'Exam updated' : 'Exam added', { description: saved.name });
      onClose();
    };
    if (exam) {
      const { yearId: _y, ...patch } = body;
      save.mutate({ id: exam.id, body: patch }, { onSuccess, onError });
    } else save.mutate({ body }, { onSuccess, onError });
  };

  const remove = () => {
    if (!exam) return;
    del.mutate(exam.id, {
      onSuccess: () => {
        toast.success('Exam removed', { description: exam.name });
        onClose();
      },
      onError: (err) => setFormError(err.message),
    });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-lg"
        title={exam ? 'Change exam' : 'Add an exam'}
        description="Its first and last day; each class's papers go on its date sheet."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Name" hint="For example Unit Test 1, Half-yearly" error={errors.name}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={60}
                value={f.name}
                onChange={(e) => set('name')(e.target.value)}
              />
            )}
          </Field>
          <Field label="Kind" error={errors.kind}>
            {(p) => (
              <select
                {...p}
                className={inputClass}
                value={f.kind}
                onChange={(e) => set('kind')(e.target.value as ExamKind)}
              >
                {EXAM_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {EXAM_KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First day" error={errors.startsOn}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={f.startsOn}
                  onChange={(e) => set('startsOn')(e.target.value)}
                />
              )}
            </Field>
            <Field label="Last day" error={errors.endsOn}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={f.startsOn || undefined}
                  value={f.endsOn}
                  onChange={(e) => set('endsOn')(e.target.value)}
                />
              )}
            </Field>
          </div>
          {formError ? (
            <p role="alert" className="text-sm text-danger">
              {formError}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {exam ? (
              confirmDelete ? (
                <Button
                  type="button"
                  variant="destructive"
                  loading={del.isPending}
                  onClick={remove}
                >
                  Remove with its date sheets
                </Button>
              ) : (
                <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)}>
                  Remove exam
                </Button>
              )
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={save.isPending}>
                {exam ? 'Save' : 'Add exam'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The school's half-marks rule (exams.md §13): managers only. */
function HalfMarks() {
  const q = useExamSettings();
  const save = useSaveExamSettings();
  if (!q.data) return null;
  return (
    <label className="flex h-9 items-center gap-2 text-sm">
      <Switch
        checked={q.data.halfMarks}
        disabled={save.isPending}
        onCheckedChange={(halfMarks) =>
          save.mutate(
            { halfMarks },
            {
              onSuccess: () => toast.success(halfMarks ? 'Half marks allowed' : 'Whole marks only'),
              onError: (err) => toast.error(err.message),
            },
          )
        }
        aria-describedby="half-marks-hint"
      />
      <span>
        Half marks
        <span id="half-marks-hint" className="sr-only">
          Allow marks like 32.5 on every mark sheet
        </span>
      </span>
    </label>
  );
}
