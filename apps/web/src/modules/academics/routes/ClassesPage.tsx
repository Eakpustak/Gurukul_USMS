import { Link } from '@tanstack/react-router';
import {
  BookOpen,
  CalendarRange,
  CopyPlus,
  Pencil,
  Plus,
  School,
  Search,
  Trash2,
  Wand2,
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ACADEMICS_PERMISSIONS,
  PRE_PRIMARY,
  STAGE_LABEL,
  STAGE_ORDER,
  STREAM_LABEL,
  STREAMS,
  classLabel,
  defaultSortOrder,
  sectionLetters,
  type SchoolClass,
  type Section,
  type Stream,
} from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  cn,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  inputClass,
  Skeleton,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import { useAcademicYears } from '../../../lib/queries';
import {
  useAddSection,
  useRollover,
  useSetClassSubjects,
  useSubjects,
  useClasses,
  useCreateClass,
  useDeleteClass,
  useDeleteSection,
  useQuickSetup,
  useUpdateClass,
  useUpdateSection,
} from '../api';

/** Indian school stages by ladder position (sortOrder: Nursery 0 … Class 12 = 14). */
const STAGES: Array<{ label: string; test: (o: number) => boolean }> = [
  { label: 'Pre-primary', test: (o) => o <= 2 },
  { label: 'Primary · Classes 1–5', test: (o) => o >= 3 && o <= 7 },
  { label: 'Middle · Classes 6–8', test: (o) => o >= 8 && o <= 10 },
  { label: 'Secondary · Classes 9–10', test: (o) => o >= 11 && o <= 12 },
  { label: 'Senior secondary · Classes 11–12', test: (o) => o >= 13 && o <= 14 },
  { label: 'Other', test: (o) => o > 14 },
];

// Module routes are registered at runtime, so they aren't in the router's typed path union.
const SUBJECTS_PAGE: string = '/subjects';

const fieldErrors = (err: unknown): Record<string, string> => {
  if (!(err instanceof ApiError)) return {};
  const list = (err.problem.errors ?? []) as Array<{ path?: string; message: string }>;
  return Object.fromEntries(
    list.map((e) => [
      String(e.path ?? '')
        .replace(/^\/?(body\.)?/, '')
        .split(/[./]/)[0],
      e.message,
    ]),
  );
};

type Editing =
  | { kind: 'class'; cls: SchoolClass | null }
  | { kind: 'section'; cls: SchoolClass; section: Section | null }
  | { kind: 'delete-class'; cls: SchoolClass }
  | { kind: 'subjects'; cls: SchoolClass }
  | null;

export default function ClassesPage() {
  const q = useClasses();
  const canManage = useCan(ACADEMICS_PERMISSIONS.classManage);
  const [query, setQuery] = useState('');
  const [setupOpen, setSetupOpen] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);

  const classes = useMemo(() => q.data?.data ?? [], [q.data]);
  const sectionCount = classes.reduce((n, c) => n + c.sections.length, 0);
  const filtered = useMemo(() => {
    const t = query.trim().toLowerCase();
    if (!t) return classes;
    return classes.filter(
      (c) =>
        c.label.toLowerCase().includes(t) ||
        c.sections.some((s) => `${c.label}-${s.name}`.toLowerCase().includes(t)),
    );
  }, [classes, query]);
  const groups = STAGES.map((s) => ({
    label: s.label,
    items: filtered.filter((c) => s.test(c.sortOrder)),
  })).filter((g) => g.items.length);

  const year = q.data?.year;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="flex items-center gap-3 text-[2rem] font-semibold">
            Classes &amp; sections
            {year ? <Badge tone="outline">{year.label}</Badge> : null}
          </h1>
          <p className="text-muted">
            {classes.length
              ? `${classes.length} classes, ${sectionCount} sections this year.`
              : 'The class ladder for the current academic year.'}
          </p>
        </div>
        {canManage && year && classes.length ? (
          <div className="flex flex-wrap gap-2">
            <CopyForward />
            <Button variant="outline" onClick={() => setSetupOpen((v) => !v)}>
              <Wand2 /> Quick setup
            </Button>
            <Button variant="primary" onClick={() => setEditing({ kind: 'class', cls: null })}>
              <Plus /> Add class
            </Button>
          </div>
        ) : null}
      </header>

      {q.isLoading ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : q.error ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : !year ? (
        <Card>
          <EmptyState
            icon={<CalendarRange />}
            title="Set the academic year first"
            action={
              <Button asChild variant="primary">
                <Link to="/settings">Open settings</Link>
              </Button>
            }
          >
            Classes belong to an academic year. Add the current year in Settings, then come back.
          </EmptyState>
        </Card>
      ) : (
        <>
          {canManage && (setupOpen || classes.length === 0) ? (
            <QuickSetup
              yearLabel={year.label}
              existing={classes}
              onDone={() => setSetupOpen(false)}
              onCancel={classes.length ? () => setSetupOpen(false) : undefined}
            />
          ) : null}

          {classes.length === 0 && !canManage ? (
            <Card>
              <EmptyState icon={<School />} title="No classes yet">
                Your admin hasn't set up classes for {year.label} yet.
              </EmptyState>
            </Card>
          ) : null}

          {classes.length ? (
            <>
              <label className="relative max-w-sm">
                <span className="sr-only">Find a class or section</span>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                  aria-hidden
                />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Find a class or section, e.g. 8-B"
                  className={cn(inputClass, 'pl-9')}
                />
              </label>

              {groups.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted">Nothing matches “{query}”.</p>
              ) : (
                groups.map((g) => (
                  <section key={g.label} aria-label={g.label} className="flex flex-col gap-2">
                    <h2 className="text-sm font-medium text-muted">{g.label}</h2>
                    <Card className="divide-y divide-border overflow-hidden">
                      {g.items.map((c) => (
                        <ClassRow
                          key={c.id}
                          cls={c}
                          canManage={canManage}
                          onEdit={() => setEditing({ kind: 'class', cls: c })}
                          onDelete={() => setEditing({ kind: 'delete-class', cls: c })}
                          onSection={(section) => setEditing({ kind: 'section', cls: c, section })}
                          onSubjects={() => setEditing({ kind: 'subjects', cls: c })}
                        />
                      ))}
                    </Card>
                  </section>
                ))
              )}
            </>
          ) : null}
        </>
      )}

      <ClassDialog
        open={editing?.kind === 'class'}
        cls={editing?.kind === 'class' ? editing.cls : null}
        onClose={() => setEditing(null)}
      />
      <SectionDialog
        open={editing?.kind === 'section'}
        cls={editing?.kind === 'section' ? editing.cls : null}
        section={editing?.kind === 'section' ? editing.section : null}
        onClose={() => setEditing(null)}
      />
      <ClassSubjectsDialog
        cls={editing?.kind === 'subjects' ? editing.cls : null}
        canManage={canManage}
        onClose={() => setEditing(null)}
      />
      <DeleteClassDialog
        cls={editing?.kind === 'delete-class' ? editing.cls : null}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}

function ClassRow({
  cls,
  canManage,
  onEdit,
  onDelete,
  onSection,
  onSubjects,
}: {
  cls: SchoolClass;
  canManage: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onSection: (s: Section | null) => void;
  onSubjects: () => void;
}) {
  const n = cls.subjects.length;
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-4 py-3 sm:grid-cols-[11rem_1fr_auto] sm:px-5">
      <p className="font-medium">{cls.label}</p>
      <ul
        className="col-span-2 row-start-2 flex flex-wrap items-center gap-1.5 sm:col-span-1 sm:col-start-2 sm:row-start-1"
        aria-label={`${cls.label} sections`}
      >
        {cls.sections.map((s) => (
          <li key={s.id}>
            {canManage ? (
              <button
                type="button"
                onClick={() => onSection(s)}
                className="inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-[var(--radius-input)] border border-border bg-surface-2 px-2.5 text-sm transition-colors hover:border-border-strong"
                aria-label={`Edit section ${cls.label}-${s.name}`}
              >
                {s.name}
                {s.capacity ? (
                  <span className="text-xs text-muted tabular">· {s.capacity}</span>
                ) : null}
              </button>
            ) : (
              <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-[var(--radius-input)] border border-border bg-surface-2 px-2.5 text-sm">
                {s.name}
              </span>
            )}
          </li>
        ))}
        {cls.sections.length === 0 ? <li className="text-sm text-muted">No sections</li> : null}
        {canManage ? (
          <li>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onSection(null)}
              aria-label={`Add a section to ${cls.label}`}
            >
              <Plus /> Section
            </Button>
          </li>
        ) : null}
      </ul>
      <div className="col-start-2 row-start-1 flex items-center gap-1 sm:col-start-3">
        <Button
          size="sm"
          variant="ghost"
          onClick={onSubjects}
          className={cn(n === 0 && 'text-warning hover:text-warning')}
        >
          <BookOpen /> {n === 0 ? 'No subjects' : `${n} subject${n === 1 ? '' : 's'}`}
          <span className="sr-only"> for {cls.label}</span>
        </Button>
        {canManage ? (
          <>
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={onEdit}
              aria-label={`Edit ${cls.label}`}
            >
              <Pencil />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={onDelete}
              aria-label={`Delete ${cls.label}`}
              className="hover:text-danger"
            >
              <Trash2 />
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}

type StageKey = keyof typeof STAGE_ORDER;
const stageKeyOf = (order: number): StageKey =>
  order <= 2
    ? 'pre'
    : order <= 7
      ? 'primary'
      : order <= 10
        ? 'middle'
        : order <= 12
          ? 'secondary'
          : order <= 14
            ? 'senior'
            : 'other';

/* ------------------------------------------------------------ quick setup */

interface Candidate {
  key: string;
  name: string;
  stream: Stream | null;
  label: string;
}
const keyOf = (name: string, stream: string | null) => `${name.toLowerCase()}|${stream ?? ''}`;

/** Every class a school might have, grouped by stage. Schools tick only the ones they run. */
const CANDIDATE_GROUPS: Array<{ id: string; label: string; items: Candidate[] }> = (() => {
  const make = (name: string, stream: Stream | null = null): Candidate => ({
    key: keyOf(name, stream),
    name,
    stream,
    label: classLabel(name, stream),
  });
  const range = (a: number, b: number) =>
    Array.from({ length: b - a + 1 }, (_, i) => make(String(a + i)));
  const senior = ['11', '12'].flatMap((n) => [make(n), ...STREAMS.map((st) => make(n, st))]);
  return [
    { id: 'pre', label: 'Pre-primary', items: PRE_PRIMARY.map((n) => make(n)) },
    { id: 'primary', label: 'Classes 1–5', items: range(1, 5) },
    { id: 'middle', label: 'Classes 6–8', items: range(6, 8) },
    { id: 'secondary', label: 'Classes 9–10', items: range(9, 10) },
    { id: 'senior', label: 'Classes 11–12', items: senior },
  ];
})();

function QuickSetup({
  yearLabel,
  existing,
  onDone,
  onCancel,
}: {
  yearLabel: string;
  existing: SchoolClass[];
  onDone: () => void;
  onCancel?: () => void;
}) {
  const have = useMemo(() => new Set(existing.map((c) => keyOf(c.name, c.stream))), [existing]);
  // key → number of sections for each ticked class.
  const [picked, setPicked] = useState<Map<string, number>>(new Map());
  const [bulk, setBulk] = useState('1');
  const setup = useQuickSetup();

  const all = CANDIDATE_GROUPS.flatMap((g) => g.items);
  const selected = all.filter((c) => picked.has(c.key));
  const sectionTotal = selected.reduce((n, c) => n + (picked.get(c.key) ?? 0), 0);

  const update = (fn: (m: Map<string, number>) => void) =>
    setPicked((prev) => {
      const next = new Map(prev);
      fn(next);
      return next;
    });
  const toggle = (c: Candidate, on: boolean) =>
    update((m) => (on ? m.set(c.key, m.get(c.key) ?? (Number(bulk) || 1)) : m.delete(c.key)));
  const toggleGroup = (items: Candidate[]) => {
    const free = items.filter((c) => !have.has(c.key));
    // 11–12: default to the three streams, not the unstreamed class.
    const target = free.some((c) => c.stream) ? free.filter((c) => c.stream) : free;
    const allOn = target.length > 0 && target.every((c) => picked.has(c.key));
    update((m) => {
      for (const c of free) m.delete(c.key);
      if (!allOn) for (const c of target) m.set(c.key, Number(bulk) || 1);
    });
  };
  const applyBulk = () => {
    const n = Math.max(0, Math.min(26, Number(bulk) || 0));
    update((m) => {
      for (const k of m.keys()) m.set(k, n);
    });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setup.mutate(
      {
        classes: selected.map((c) => ({
          name: c.name,
          stream: c.stream,
          sections: sectionLetters(picked.get(c.key) ?? 0),
        })),
      },
      {
        onSuccess: (r) => {
          toast.success(
            `${r.created} ${r.created === 1 ? 'class' : 'classes'} added to ${yearLabel}`,
            {
              description: r.skipped
                ? `${r.skipped} already existed and were left as they were.`
                : undefined,
            },
          );
          setPicked(new Map());
          onDone();
        },
        onError: (err) => toast.error("Classes weren't added", { description: err.message }),
      },
    );
  };

  return (
    <Card>
      <form onSubmit={submit} className="flex flex-col gap-5 p-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">Set up classes for {yearLabel}</h2>
          <p className="max-w-2xl text-sm text-muted">
            Tick the classes your school runs and how many sections each has. Use{' '}
            <span className="font-medium text-text">Add class</span> for names not listed here, like
            Play Group or Bridge course. You can rename sections or change anything later.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-[0.929rem] font-medium">Select a stage</span>
            <div className="flex flex-wrap gap-1.5">
              {CANDIDATE_GROUPS.map((g) => (
                <Button
                  key={g.id}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => toggleGroup(g.items)}
                >
                  {g.label}
                </Button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="qs-bulk" className="text-[0.929rem] font-medium">
              Sections for every ticked class
            </label>
            <div className="flex items-center gap-2">
              <input
                id="qs-bulk"
                type="number"
                min={0}
                max={26}
                value={bulk}
                onChange={(e) => setBulk(e.target.value)}
                className={cn(inputClass, 'h-8 w-20')}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={applyBulk}
                disabled={!selected.length}
              >
                Apply
              </Button>
            </div>
          </div>
        </div>

        <div className="grid gap-x-8 gap-y-5 md:grid-cols-2 xl:grid-cols-3">
          {CANDIDATE_GROUPS.map((g) => (
            <fieldset key={g.id} className="flex flex-col">
              <legend className="mb-1 text-[0.929rem] font-medium text-muted">{g.label}</legend>
              {g.items.map((c) => {
                const exists = have.has(c.key);
                const on = picked.has(c.key);
                const n = picked.get(c.key) ?? 0;
                return (
                  <div
                    key={c.key}
                    className={cn(
                      'flex min-h-10 items-center gap-3 rounded-[var(--radius-input)] px-2',
                      on && 'bg-surface-2',
                    )}
                  >
                    <label className="flex flex-1 cursor-pointer items-center gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={exists}
                        onChange={(e) => toggle(c, e.target.checked)}
                        className="size-4 accent-[var(--brand)]"
                      />
                      <span className={cn(exists && 'text-muted')}>{c.label}</span>
                      {exists ? <span className="text-xs text-muted">Added</span> : null}
                    </label>
                    {on ? (
                      <label className="flex items-center gap-2 text-xs text-muted">
                        <span className="sr-only">Sections in {c.label}</span>
                        <input
                          type="number"
                          min={0}
                          max={26}
                          value={n}
                          onChange={(e) =>
                            update((m) =>
                              m.set(c.key, Math.max(0, Math.min(26, Number(e.target.value) || 0))),
                            )
                          }
                          className={cn(inputClass, 'h-8 w-16 px-2 text-center')}
                        />
                        <span className="w-12 tabular">
                          {n === 0 ? 'none' : n === 1 ? 'A' : `A–${sectionLetters(n).at(-1)}`}
                        </span>
                      </label>
                    ) : null}
                  </div>
                );
              })}
            </fieldset>
          ))}
        </div>

        <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted" aria-live="polite">
            {selected.length
              ? `Adds ${selected.length} ${selected.length === 1 ? 'class' : 'classes'} with ${sectionTotal} ${sectionTotal === 1 ? 'section' : 'sections'}.`
              : 'Tick the classes your school runs.'}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            {onCancel ? (
              <Button type="button" variant="ghost" onClick={onCancel}>
                Cancel
              </Button>
            ) : null}
            <Button
              type="submit"
              variant="primary"
              loading={setup.isPending}
              disabled={!selected.length}
            >
              {selected.length
                ? `Create ${selected.length} ${selected.length === 1 ? 'class' : 'classes'}`
                : 'Create classes'}
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}

/* ---------------------------------------------------------------- dialogs */

function ClassDialog({
  open,
  cls,
  onClose,
}: {
  open: boolean;
  cls: SchoolClass | null;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [stream, setStream] = useState<Stream | ''>('');
  const [stage, setStage] = useState<StageKey | 'auto'>('auto');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const create = useCreateClass();
  const update = useUpdateClass();

  useEffect(() => {
    if (!open) return;
    setName(cls?.name ?? '');
    setStream(cls?.stream ?? '');
    setStage('auto');
    setErrors({});
    setFormError(null);
  }, [open, cls]);

  const fail = (err: Error) => {
    const fe = fieldErrors(err);
    setErrors(fe);
    setFormError(Object.keys(fe).length ? null : err.message);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const sortOrder = stage === 'auto' ? undefined : STAGE_ORDER[stage];
    const body = { name, stream: stream || null, sortOrder };
    if (cls) {
      update.mutate(
        { id: cls.id, body },
        {
          onSuccess: (c) => {
            toast.success(`${c.label} saved`);
            onClose();
          },
          onError: fail,
        },
      );
    } else {
      create.mutate(body, {
        onSuccess: (c) => {
          toast.success(`${c.label} added`, { description: 'Add its sections next.' });
          onClose();
        },
        onError: fail,
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        title={cls ? `Edit ${cls.label}` : 'Add a class'}
        description="Use the number for Classes 1–12, or a name like LKG."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Class" error={errors.name}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                value={name}
                placeholder="e.g. 8 or UKG"
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Stage"
            hint={
              stage === 'auto'
                ? cls
                  ? 'Keeps its place in the list'
                  : `Placed in ${STAGE_LABEL[stageKeyOf(defaultSortOrder(name.trim().replace(/^class\s+/i, '') || '-'))]}`
                : 'Where it appears in the class list'
            }
          >
            {(p) => (
              <select
                {...p}
                value={stage}
                onChange={(e) => setStage(e.target.value as StageKey | 'auto')}
                className={inputClass}
              >
                <option value="auto">
                  {cls ? 'Keep current position' : 'Automatic (from the name)'}
                </option>
                {(Object.keys(STAGE_ORDER) as StageKey[]).map((k) => (
                  <option key={k} value={k}>
                    {STAGE_LABEL[k]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Stream" hint="Only for classes split by stream, usually 11 and 12">
            {(p) => (
              <select
                {...p}
                value={stream}
                onChange={(e) => setStream(e.target.value as Stream | '')}
                className={inputClass}
              >
                <option value="">No stream</option>
                {STREAMS.map((s) => (
                  <option key={s} value={s}>
                    {STREAM_LABEL[s]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {name.trim() ? (
            <p className="text-sm text-muted">
              Shown as{' '}
              <span className="font-medium text-text">
                {classLabel(name.trim().replace(/^class\s+/i, ''), stream || null)}
              </span>
            </p>
          ) : null}
          {formError ? (
            <p
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
            >
              {formError}
            </p>
          ) : null}
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={create.isPending || update.isPending}>
              {cls ? 'Save class' : 'Add class'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SectionDialog({
  open,
  cls,
  section,
  onClose,
}: {
  open: boolean;
  cls: SchoolClass | null;
  section: Section | null;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const add = useAddSection();
  const update = useUpdateSection();
  const remove = useDeleteSection();

  useEffect(() => {
    if (!open) return;
    setName(section?.name ?? '');
    setCapacity(section?.capacity ? String(section.capacity) : '');
    setErrors({});
    setFormError(null);
  }, [open, section]);

  if (!cls) return null;
  const fail = (err: Error) => {
    const fe = fieldErrors(err);
    setErrors(fe);
    setFormError(Object.keys(fe).length ? null : err.message);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const cap = capacity.trim() ? Number(capacity) : null;
    if (cap !== null && (!Number.isInteger(cap) || cap < 1)) {
      setErrors({ capacity: 'Enter a whole number of seats, or leave it empty' });
      return;
    }
    const body = { name, capacity: cap };
    const done = (s: Section) => {
      toast.success(`${cls.label}-${s.name} saved`);
      onClose();
    };
    if (section) update.mutate({ id: section.id, body }, { onSuccess: done, onError: fail });
    else add.mutate({ classId: cls.id, body }, { onSuccess: done, onError: fail });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        title={section ? `Section ${cls.label}-${section.name}` : `Add a section to ${cls.label}`}
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Section" error={errors.name}>
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  value={name}
                  placeholder="e.g. B"
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
            <Field label="Seats" hint="Optional" error={errors.capacity}>
              {(p) => (
                <Input
                  {...p}
                  inputMode="numeric"
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                />
              )}
            </Field>
          </div>
          {formError ? (
            <p
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
            >
              {formError}
            </p>
          ) : null}
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            {section ? (
              <Button
                type="button"
                variant="ghost"
                className="text-danger hover:bg-danger/10 hover:text-danger sm:mr-auto"
                loading={remove.isPending}
                onClick={() =>
                  remove.mutate(section.id, {
                    onSuccess: () => {
                      toast.success(`Section ${cls.label}-${section.name} deleted`);
                      onClose();
                    },
                    onError: fail,
                  })
                }
              >
                <Trash2 /> Delete section
              </Button>
            ) : null}
            <Button type="button" variant="ghost" onClick={onClose} className="sm:ml-auto">
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={add.isPending || update.isPending}>
              {section ? 'Save section' : 'Add section'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteClassDialog({ cls, onClose }: { cls: SchoolClass | null; onClose: () => void }) {
  const remove = useDeleteClass();
  return (
    <Dialog open={cls !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={cls ? `Delete ${cls.label}?` : 'Delete class?'}
        description={
          cls?.sections.length
            ? `Its ${cls.sections.length} section${cls.sections.length === 1 ? '' : 's'} (${cls.sections.map((s) => s.name).join(', ')}) will be deleted too. This is recorded in the audit log.`
            : 'This is recorded in the audit log.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={remove.isPending}
              onClick={() =>
                cls &&
                remove.mutate(cls.id, {
                  onSuccess: () => {
                    toast.success(`${cls.label} deleted`);
                    onClose();
                  },
                  onError: (err) =>
                    toast.error(`${cls.label} wasn't deleted`, { description: err.message }),
                })
              }
            >
              Delete class
            </Button>
          </>
        }
      />
    </Dialog>
  );
}

function ClassSubjectsDialog({
  cls,
  canManage,
  onClose,
}: {
  cls: SchoolClass | null;
  canManage: boolean;
  onClose: () => void;
}) {
  const catalog = useSubjects();
  const save = useSetClassSubjects();
  // subjectId → optional?
  const [picked, setPicked] = useState<Map<string, boolean>>(new Map());

  useEffect(() => {
    if (cls) setPicked(new Map(cls.subjects.map((s) => [s.id, s.isOptional])));
  }, [cls]);

  // The class's current subjects first (fixed when the dialog opens, so rows don't jump while
  // ticking), then everything else.
  const initial = useMemo(() => new Set(cls?.subjects.map((s) => s.id)), [cls]);
  const all = useMemo(() => {
    const list = catalog.data?.data ?? [];
    return [...list.filter((s) => initial.has(s.id)), ...list.filter((s) => !initial.has(s.id))];
  }, [catalog.data, initial]);
  const visible = canManage ? all : all.filter((s) => picked.has(s.id));
  const firstOther = visible.find((s) => !initial.has(s.id))?.id;
  const dirty =
    cls !== null &&
    (picked.size !== cls.subjects.length ||
      cls.subjects.some((s) => picked.get(s.id) !== s.isOptional));

  const set = (id: string, on: boolean, optional = false) =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (on) next.set(id, optional);
      else next.delete(id);
      return next;
    });

  return (
    <Dialog open={cls !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-lg"
        title={cls ? `Subjects for ${cls.label}` : 'Subjects'}
        description={
          canManage
            ? 'Tick what this class studies. Mark electives as optional.'
            : 'What this class studies.'
        }
      >
        {catalog.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : all.length === 0 ? (
          <p className="text-sm text-muted">
            No subjects yet.{' '}
            <Link to={SUBJECTS_PAGE} className="text-brand-text underline-offset-2 hover:underline">
              Add subjects first
            </Link>
            .
          </p>
        ) : (
          <ul className="-mx-2 flex max-h-[50vh] flex-col overflow-y-auto">
            {visible.map((s) => {
              const on = picked.has(s.id);
              return (
                <Fragment key={s.id}>
                  {s.id === firstOther && initial.size ? (
                    <li className="mt-2 border-t border-border px-2 pb-1 pt-3 text-xs font-medium text-muted">
                      Other subjects
                    </li>
                  ) : null}
                  <li className="flex min-h-11 items-center gap-3 rounded-[var(--radius-input)] px-2 hover:bg-surface-2">
                    <label className="flex flex-1 cursor-pointer items-center gap-3 py-2">
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={!canManage}
                        onChange={(e) => set(s.id, e.target.checked)}
                        className="size-4 accent-[var(--brand)]"
                      />
                      <span className="flex-1 text-sm">{s.name}</span>
                      <span className="font-mono text-[0.786rem] text-muted">{s.code}</span>
                    </label>
                    {on ? (
                      canManage ? (
                        <label className="flex items-center gap-1.5 text-xs text-muted">
                          <input
                            type="checkbox"
                            checked={picked.get(s.id) ?? false}
                            onChange={(e) => set(s.id, true, e.target.checked)}
                            className="size-3.5 accent-[var(--brand)]"
                          />
                          Optional
                        </label>
                      ) : picked.get(s.id) ? (
                        <Badge tone="outline">Optional</Badge>
                      ) : null
                    ) : null}
                  </li>
                </Fragment>
              );
            })}
          </ul>
        )}
        <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
          <p className="text-sm text-muted sm:mr-auto">{picked.size} selected</p>
          <Button variant="ghost" onClick={onClose}>
            {canManage ? 'Cancel' : 'Close'}
          </Button>
          {canManage ? (
            <Button
              variant="primary"
              disabled={!dirty}
              loading={save.isPending}
              onClick={() =>
                cls &&
                save.mutate(
                  {
                    classId: cls.id,
                    body: {
                      subjects: [...picked].map(([subjectId, isOptional]) => ({
                        subjectId,
                        isOptional,
                      })),
                    },
                  },
                  {
                    onSuccess: (c) => {
                      toast.success(`${c.label} subjects saved`);
                      onClose();
                    },
                    onError: (err) =>
                      toast.error("Subjects weren't saved", { description: err.message }),
                  },
                )
              }
            >
              Save subjects
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Copy this year's classes, sections and subjects into a later year (before promotion). */
function CopyForward() {
  const years = useAcademicYears();
  const rollover = useRollover();
  const [open, setOpen] = useState(false);
  const [toYearId, setToYearId] = useState('');
  const list = years.data?.data ?? [];
  const current = list.find((y) => y.isCurrent);
  const later = list
    .filter((y) => current && y.startDate > current.startDate)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (!current || later.length === 0) return null;
  const target = later.find((y) => y.id === toYearId) ?? later[0]!;

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <CopyPlus /> Copy to {later[0]!.label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={`Copy classes to ${target.label}?`}
          description={`Creates the same classes, sections, seat limits and subjects in ${target.label}. Classes that already exist there are left alone. Students are not moved: do that on Students → Promote.`}
          footer={
            <>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={rollover.isPending}
                onClick={() =>
                  rollover.mutate(
                    { fromYearId: current.id, toYearId: target.id },
                    {
                      onSuccess: (r) => {
                        setOpen(false);
                        toast.success(
                          r.classesCreated
                            ? `${r.classesCreated} classes copied to ${target.label}`
                            : `${target.label} already has these classes`,
                          {
                            description: r.classesCreated
                              ? `${r.sectionsCreated} sections, ${r.subjectLinks} subject links.${r.classesSkipped ? ` ${r.classesSkipped} already existed.` : ''}`
                              : undefined,
                          },
                        );
                      },
                      onError: (err) =>
                        toast.error("Classes weren't copied", { description: err.message }),
                    },
                  )
                }
              >
                Copy classes
              </Button>
            </>
          }
        >
          {later.length > 1 ? (
            <select
              aria-label="Target year"
              value={target.id}
              onChange={(e) => setToYearId(e.target.value)}
              className={inputClass}
            >
              {later.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.label}
                </option>
              ))}
            </select>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
