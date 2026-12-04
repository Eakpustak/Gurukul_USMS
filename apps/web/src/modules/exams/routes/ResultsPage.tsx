import { Link } from '@tanstack/react-router';
import { ArrowLeft, ChevronRight, Pencil, Plus, Trash2, Trophy, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { RESULT_MAX_PARTS, ResultPutSchema, type Result, type ResultList } from '@usms/shared';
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
import { useDeleteResult, useResults, useSaveResult } from '../api';
import { fieldErrors } from '../errors';

const LIST: string = '/exams';
const SHEET: string = '/exams/results/$resultId';

/** "Best 2 of UT 1, UT 2, UT 3 · 20 %" */
export const partText = (p: Result['parts'][number]) =>
  `${p.bestOf ? `Best ${p.bestOf} of ` : p.exams.length > 1 ? 'Average of ' : ''}${p.exams
    .map((e) => e.name)
    .join(', ')} · ${p.weight} %`;

/** Results (exams slice 5, rules in exams.md §13 (7)): exams of the year, weighted to 100 %. */
export default function ResultsPage() {
  const [yearId, setYearId] = useState<string | undefined>();
  const q = useResults(yearId);
  const [editing, setEditing] = useState<Result | 'new' | null>(null);
  const d = q.data;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link to={LIST}>
            <ArrowLeft /> Exams
          </Link>
        </Button>
      </div>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Results</h1>
          <p className="text-muted">
            A result is one exam, or several weighted to 100 % (e.g. Unit Test 1 10 % + Half-yearly
            90 %). It is worked out from the marks with the Grading rules.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {d && d.years.length > 1 ? (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted">Academic year</span>
              <select
                value={d.year?.id ?? ''}
                onChange={(e) => setYearId(e.target.value)}
                className={cn(inputClass, 'h-9 min-w-36')}
              >
                {d.years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label}
                    {y.isCurrent ? ' (current)' : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {d?.canManage && d.year && d.exams.length ? (
            <Button variant="primary" onClick={() => setEditing('new')}>
              <Plus /> Add result
            </Button>
          ) : null}
        </div>
      </header>

      {q.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 2 }, (_, i) => (
            <Skeleton key={i} className="h-[4.5rem] w-full rounded-[10px]" />
          ))}
        </div>
      ) : q.isError ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : !q.data.year ? (
        <EmptyState icon={<Trophy />} title="No academic year yet">
          Add the academic year in Settings first.
        </EmptyState>
      ) : !q.data.data.length ? (
        <EmptyState icon={<Trophy />} title={`No results in ${q.data.year.label} yet`}>
          {!q.data.exams.length
            ? 'Add exams first; a result is made from them.'
            : q.data.canManage
              ? 'Add one: pick an exam, or several with their weights.'
              : 'The office sets up results here.'}
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          {q.data.data.map((r) => (
            <ResultRow key={r.id} result={r} list={q.data} onEdit={() => setEditing(r)} />
          ))}
        </ul>
      )}
      {editing && d?.year ? (
        <ResultEditor
          list={d}
          result={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function ResultRow({
  result,
  list,
  onEdit,
}: {
  result: Result;
  list: ResultList;
  onEdit: () => void;
}) {
  const del = useDeleteResult();
  const [confirm, setConfirm] = useState(false);
  return (
    <li>
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="flex flex-wrap items-center gap-2 font-semibold">
            {result.name}
            {result.publishedClasses ? (
              <Badge tone="success">
                Published · {result.publishedClasses}{' '}
                {result.publishedClasses === 1 ? 'class' : 'classes'}
              </Badge>
            ) : null}
          </h2>
          <p className="flex flex-wrap gap-1.5 text-sm text-muted">
            {result.parts.map((p, i) => (
              <Badge key={i} tone="outline">
                {partText(p)}
              </Badge>
            ))}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {list.canManage ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={onEdit}
                aria-label={`Change ${result.name}`}
              >
                <Pencil />
              </Button>
              {confirm ? (
                <Button
                  variant="destructive"
                  size="sm"
                  loading={del.isPending}
                  onClick={() =>
                    del.mutate(result.id, {
                      onSuccess: () => toast.success(`${result.name} removed`),
                      onError: (err) => {
                        setConfirm(false);
                        toast.error(err.message);
                      },
                    })
                  }
                >
                  Remove?
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirm(true)}
                  aria-label={`Remove ${result.name}`}
                >
                  <Trash2 />
                </Button>
              )}
            </>
          ) : null}
          {list.canView ? (
            <Button asChild variant="outline" size="sm">
              <Link to={SHEET} params={{ resultId: result.id } as never}>
                Open <ChevronRight />
              </Link>
            </Button>
          ) : null}
        </div>
      </Card>
    </li>
  );
}

interface PartRow {
  examIds: string[];
  weight: string;
  bestOf: string;
}

function ResultEditor({
  list,
  result,
  onClose,
}: {
  list: ResultList;
  result?: Result;
  onClose: () => void;
}) {
  const save = useSaveResult();
  const [name, setName] = useState(result?.name ?? '');
  const [parts, setParts] = useState<PartRow[]>(
    result?.parts.map((p) => ({
      examIds: p.exams.map((e) => e.id),
      weight: String(p.weight),
      bestOf: p.bestOf?.toString() ?? '',
    })) ?? [{ examIds: [], weight: '100', bestOf: '' }],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const total = parts.reduce((n, p) => n + (Number(p.weight) || 0), 0);

  const setPart = (i: number, v: Partial<PartRow>) =>
    setParts((x) => x.map((p, j) => (j === i ? { ...p, ...v } : p)));
  const toggle = (i: number, examId: string) => {
    const p = parts[i]!;
    const on = p.examIds.includes(examId);
    const examIds = on ? p.examIds.filter((x) => x !== examId) : [...p.examIds, examId];
    setPart(i, { examIds, ...(examIds.length < 2 ? { bestOf: '' } : {}) });
    // A one-exam result named after its exam saves a step.
    if (!on && !name && parts.length === 1 && examIds.length === 1)
      setName(list.exams.find((e) => e.id === examId)?.name ?? '');
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = {
      name,
      parts: parts.map((p) => ({
        examIds: p.examIds,
        weight: p.weight.trim() === '' ? Number.NaN : Number(p.weight),
        bestOf: p.bestOf.trim() === '' ? null : Number(p.bestOf),
      })),
    };
    const check = ResultPutSchema.safeParse(body);
    if (!check.success) {
      setErrors(Object.fromEntries(check.error.issues.map((i) => [i.path.join('.'), i.message])));
      return;
    }
    setErrors({});
    save.mutate(result ? { id: result.id, body } : { body: { ...body, yearId: list.year!.id } }, {
      onSuccess: (r) => {
        toast.success(result ? `${r.name} saved` : `${r.name} added`);
        onClose();
      },
      onError: (err) => {
        const fe = fieldErrors(err);
        setErrors(fe);
        if (!Object.keys(fe).length) toast.error(err.message);
      },
    });
  };

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-2xl"
        title={result ? `Change ${result.name}` : 'Add a result'}
        description="Each part is one exam, or several averaged (or the best N per subject). Weights add up to 100 %."
      >
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <Field label="Name" hint='e.g. "Term 1" or "Annual"' error={errors.name}>
            {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 flex w-full items-center justify-between text-sm font-medium">
              <span>Parts</span>
              <span className={cn('tabular-nums', total === 100 ? 'text-muted' : 'text-warning')}>
                Total {total} %
              </span>
            </legend>
            {errors.parts ? (
              <p role="alert" className="text-sm text-danger">
                {errors.parts}
              </p>
            ) : null}
            {parts.map((p, i) => {
              const usedElsewhere = new Set(parts.flatMap((x, j) => (j === i ? [] : x.examIds)));
              const rowErr = ['examIds', 'weight', 'bestOf']
                .map((k) => errors[`parts.${i}.${k}`])
                .filter(Boolean);
              return (
                <div
                  key={i}
                  className="flex flex-col gap-2 rounded-[10px] border border-border p-3"
                  role="group"
                  aria-label={`Part ${i + 1}`}
                >
                  <div className="flex flex-wrap gap-2">
                    {list.exams.map((e) => {
                      const on = p.examIds.includes(e.id);
                      const taken = usedElsewhere.has(e.id);
                      return (
                        <button
                          key={e.id}
                          type="button"
                          aria-pressed={on}
                          disabled={taken}
                          title={taken ? 'In another part' : undefined}
                          onClick={() => toggle(i, e.id)}
                          className={cn(
                            inputClass,
                            'h-8 w-auto px-3 text-sm',
                            on && 'border-brand bg-brand/10 text-brand-text',
                            taken && 'opacity-50',
                          )}
                        >
                          {e.name}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="flex flex-col gap-1 text-sm">
                      <span className="text-muted">Weight %</span>
                      <Input
                        inputMode="numeric"
                        aria-invalid={Boolean(errors[`parts.${i}.weight`]) || undefined}
                        className="h-9 w-20"
                        value={p.weight}
                        onChange={(e) => setPart(i, { weight: e.target.value })}
                      />
                    </label>
                    {p.examIds.length > 1 ? (
                      <label className="flex flex-col gap-1 text-sm">
                        <span className="text-muted">Best of (empty = average all)</span>
                        <Input
                          inputMode="numeric"
                          aria-invalid={Boolean(errors[`parts.${i}.bestOf`]) || undefined}
                          className="h-9 w-20"
                          value={p.bestOf}
                          onChange={(e) => setPart(i, { bestOf: e.target.value })}
                        />
                      </label>
                    ) : null}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="ml-auto"
                      disabled={parts.length <= 1}
                      aria-label={`Remove part ${i + 1}`}
                      onClick={() => setParts((x) => x.filter((_, j) => j !== i))}
                    >
                      <X />
                    </Button>
                  </div>
                  {rowErr.length ? (
                    <span role="alert" className="text-[0.857rem] text-danger">
                      {rowErr.join(' · ')}
                    </span>
                  ) : null}
                </div>
              );
            })}
            <div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={parts.length >= RESULT_MAX_PARTS}
                onClick={() =>
                  setParts((x) => [
                    ...x,
                    { examIds: [], weight: String(Math.max(0, 100 - total)), bestOf: '' },
                  ])
                }
              >
                <Plus /> Add part
              </Button>
            </div>
          </fieldset>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              {result ? 'Save result' : 'Add result'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
