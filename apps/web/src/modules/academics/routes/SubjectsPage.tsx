import { Link } from '@tanstack/react-router';
import { BookOpen, Pencil, Plus, Search, Trash2, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ACADEMICS_PERMISSIONS,
  BOARD_LABEL,
  BOARD_STARTERS,
  CORE_PERMISSIONS,
  SUBJECT_KIND_LABEL,
  SUBJECT_KINDS,
  starterFor,
  type Stream,
  type Subject,
  type SubjectKind,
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
import { useSchoolProfile } from '../../../lib/queries';
import {
  useApplyStarter,
  useClasses,
  useCreateSubject,
  useDeleteSubject,
  useSubjects,
  useUpdateSubject,
} from '../api';

type StarterBoard = keyof typeof BOARD_STARTERS;
const STARTER_BOARDS = Object.keys(BOARD_STARTERS) as StarterBoard[];

// Module routes are registered at runtime, so they aren't in the router's typed path union.
const CLASSES_PAGE: string = '/classes';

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

export default function SubjectsPage() {
  const q = useSubjects();
  const classes = useClasses();
  const canManage = useCan(ACADEMICS_PERMISSIONS.classManage);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<SubjectKind | 'all'>('all');
  const [starterOpen, setStarterOpen] = useState(false);
  const [editing, setEditing] = useState<Subject | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Subject | null>(null);

  const subjects = useMemo(() => q.data?.data ?? [], [q.data]);
  const rows = useMemo(() => {
    const t = query.trim().toLowerCase();
    return subjects.filter(
      (s) =>
        (kind === 'all' || s.kind === kind) &&
        (!t || s.name.toLowerCase().includes(t) || s.code.toLowerCase().includes(t)),
    );
  }, [subjects, query, kind]);
  const classCount = classes.data?.data.length ?? 0;
  const year = classes.data?.year;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Subjects</h1>
          <p className="text-muted">
            The school's subject list. Each class picks its subjects from here on the Classes page.
          </p>
        </div>
        {canManage && subjects.length ? (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStarterOpen((v) => !v)}>
              <Wand2 /> Board starter
            </Button>
            <Button variant="primary" onClick={() => setEditing('new')}>
              <Plus /> Add subject
            </Button>
          </div>
        ) : null}
      </header>

      {q.isLoading || classes.isLoading ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : q.error ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <>
          {canManage && (starterOpen || subjects.length === 0) ? (
            classCount === 0 ? (
              <Card>
                <EmptyState
                  icon={<BookOpen />}
                  title="Set up classes first"
                  action={
                    <Button asChild variant="primary">
                      <Link to={CLASSES_PAGE}>Open classes</Link>
                    </Button>
                  }
                >
                  Board starters add subjects and link them to each class, so the classes for{' '}
                  {year?.label ?? 'this year'} need to exist.
                </EmptyState>
              </Card>
            ) : (
              <StarterPanel
                classes={classes.data?.data ?? []}
                yearLabel={year?.label ?? ''}
                onDone={() => setStarterOpen(false)}
                onCancel={subjects.length ? () => setStarterOpen(false) : undefined}
                onManual={() => {
                  setStarterOpen(false);
                  setEditing('new');
                }}
              />
            )
          ) : null}

          {subjects.length === 0 && !canManage ? (
            <Card>
              <EmptyState icon={<BookOpen />} title="No subjects yet">
                Your admin hasn't added subjects yet.
              </EmptyState>
            </Card>
          ) : null}

          {subjects.length ? (
            <Card className="overflow-hidden">
              <div className="flex flex-col gap-3 border-b border-border p-3 sm:flex-row sm:items-center">
                <label className="relative flex-1 sm:max-w-xs">
                  <span className="sr-only">Find a subject</span>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
                    aria-hidden
                  />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Find by name or code"
                    className={cn(inputClass, 'h-9 pl-9')}
                  />
                </label>
                <div
                  role="radiogroup"
                  aria-label="Type"
                  className="inline-flex self-start rounded-[var(--radius-input)] border border-border p-0.5"
                >
                  {(['all', ...SUBJECT_KINDS] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={kind === k}
                      onClick={() => setKind(k)}
                      className={cn(
                        'h-8 rounded-[5px] px-3 text-sm transition-colors',
                        kind === k ? 'bg-surface-3 text-text' : 'text-muted hover:text-text',
                      )}
                    >
                      {k === 'all' ? 'All' : SUBJECT_KIND_LABEL[k]}
                    </button>
                  ))}
                </div>
                <p className="text-sm text-muted sm:ml-auto" aria-live="polite">
                  {rows.length} of {subjects.length}
                </p>
              </div>

              {rows.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-muted">Nothing matches.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">Subjects</caption>
                    <thead>
                      <tr className="border-b border-border text-xs text-muted">
                        <th className="h-10 px-4 font-medium">Code</th>
                        <th className="h-10 px-4 font-medium">Subject</th>
                        <th className="hidden h-10 px-4 font-medium sm:table-cell">Type</th>
                        <th className="h-10 px-4 text-right font-medium">Classes</th>
                        {canManage ? (
                          <th className="h-10 w-24 px-4">
                            <span className="sr-only">Actions</span>
                          </th>
                        ) : null}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((s) => (
                        <tr key={s.id} className="border-b border-border/70 last:border-0">
                          <td className="h-12 px-4 font-mono text-xs">{s.code}</td>
                          <td className="px-4 font-medium">{s.name}</td>
                          <td className="hidden px-4 sm:table-cell">
                            <Badge tone={s.kind === 'scholastic' ? 'neutral' : 'outline'}>
                              {SUBJECT_KIND_LABEL[s.kind]}
                            </Badge>
                          </td>
                          <td className="px-4 text-right tabular text-muted">{s.classCount}</td>
                          {canManage ? (
                            <td className="px-2 text-right">
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`Edit ${s.name}`}
                                onClick={() => setEditing(s)}
                              >
                                <Pencil />
                              </Button>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`Delete ${s.name}`}
                                className="hover:text-danger"
                                onClick={() => setDeleting(s)}
                              >
                                <Trash2 />
                              </Button>
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ) : null}
        </>
      )}

      <SubjectDialog subject={editing} onClose={() => setEditing(null)} />
      <DeleteSubjectDialog subject={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

/* ---------------------------------------------------------------- starter */

function StarterPanel({
  classes,
  yearLabel,
  onDone,
  onCancel,
  onManual,
}: {
  classes: Array<{ sortOrder: number; stream: Stream | null }>;
  yearLabel: string;
  onDone: () => void;
  onCancel?: () => void;
  onManual: () => void;
}) {
  const canProfile = useCan(CORE_PERMISSIONS.profileRead);
  const profile = useSchoolProfile(canProfile);
  const schoolBoard = profile.data?.board;
  const [board, setBoard] = useState<StarterBoard>('cbse');
  const apply = useApplyStarter();

  // Default to the board in the school profile once it loads.
  useEffect(() => {
    if (schoolBoard && schoolBoard !== 'other') setBoard(schoolBoard);
  }, [schoolBoard]);

  const subjectCount = BOARD_STARTERS[board].length;
  const links = classes.reduce((n, c) => n + starterFor(board, c).length, 0);

  return (
    <Card>
      <div className="flex flex-col gap-5 p-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">Start from your board</h2>
          <p className="max-w-2xl text-sm text-muted">
            Adds a typical subject list and links it to your {yearLabel} classes by stage and
            stream. It's a starting point, not an official syllabus: rename, add or remove anything
            afterwards. Subjects you already have are reused, never duplicated.
          </p>
        </div>

        <div role="radiogroup" aria-label="Board" className="grid gap-2 sm:grid-cols-3">
          {STARTER_BOARDS.map((b) => (
            <button
              key={b}
              type="button"
              role="radio"
              aria-checked={board === b}
              onClick={() => setBoard(b)}
              className={cn(
                'flex flex-col items-start gap-0.5 rounded-[var(--radius-input)] border p-3 text-left transition-colors',
                board === b
                  ? 'border-brand bg-brand/5 shadow-focus'
                  : 'border-border hover:border-border-strong',
              )}
            >
              <span className="font-medium">{BOARD_LABEL[b]}</span>
              <span className="text-xs text-muted">
                {BOARD_STARTERS[b].length} subjects
                {schoolBoard === b ? ' · your board' : ''}
              </span>
            </button>
          ))}
        </div>
        {board === 'state' ? (
          <p className="text-sm text-muted">
            State boards differ. This adds a neutral base with a “First Language” subject: rename it
            to your state language afterwards.
          </p>
        ) : null}

        <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted" aria-live="polite">
            Up to {subjectCount} subjects, {links} class links across {classes.length} classes.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            {onCancel ? (
              <Button variant="ghost" onClick={onCancel}>
                Cancel
              </Button>
            ) : (
              <Button variant="ghost" onClick={onManual}>
                Add subjects by hand
              </Button>
            )}
            <Button
              variant="primary"
              loading={apply.isPending}
              onClick={() =>
                apply.mutate(
                  { board },
                  {
                    onSuccess: (r) => {
                      toast.success(`${BOARD_LABEL[board]} subjects added`, {
                        description: `${r.subjectsCreated} new, ${r.subjectsReused} already there, ${r.links} class links.`,
                      });
                      onDone();
                    },
                    onError: (err) =>
                      toast.error("Subjects weren't added", { description: err.message }),
                  },
                )
              }
            >
              Add {BOARD_LABEL[board]} subjects
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------- dialogs */

function SubjectDialog({
  subject,
  onClose,
}: {
  subject: Subject | 'new' | null;
  onClose: () => void;
}) {
  const existing = subject && subject !== 'new' ? subject : null;
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<SubjectKind>('scholastic');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const create = useCreateSubject();
  const update = useUpdateSubject();

  useEffect(() => {
    if (!subject) return;
    setCode(existing?.code ?? '');
    setName(existing?.name ?? '');
    setKind(existing?.kind ?? 'scholastic');
    setErrors({});
    setFormError(null);
  }, [subject, existing]);

  const fail = (err: Error) => {
    const fe = fieldErrors(err);
    setErrors(fe);
    setFormError(Object.keys(fe).length ? null : err.message);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = { code, name, kind };
    const done = (s: Subject) => {
      toast.success(`${s.name} saved`);
      onClose();
    };
    if (existing) update.mutate({ id: existing.id, body }, { onSuccess: done, onError: fail });
    else create.mutate(body, { onSuccess: done, onError: fail });
  };

  return (
    <Dialog open={subject !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent variant="sheet" title={existing ? `Edit ${existing.name}` : 'Add a subject'}>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Subject name" error={errors.name}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                value={name}
                placeholder="e.g. Mathematics"
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Code" hint="Short, e.g. MATH" error={errors.code}>
              {(p) => (
                <Input
                  {...p}
                  value={code}
                  className="uppercase"
                  onChange={(e) => setCode(e.target.value)}
                />
              )}
            </Field>
            <Field label="Type">
              {(p) => (
                <select
                  {...p}
                  value={kind}
                  onChange={(e) => setKind(e.target.value as SubjectKind)}
                  className={inputClass}
                >
                  {SUBJECT_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {SUBJECT_KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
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
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={create.isPending || update.isPending}>
              {existing ? 'Save subject' : 'Add subject'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteSubjectDialog({
  subject,
  onClose,
}: {
  subject: Subject | null;
  onClose: () => void;
}) {
  const remove = useDeleteSubject();
  return (
    <Dialog open={subject !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={subject ? `Delete ${subject.name}?` : 'Delete subject?'}
        description={
          subject?.classCount
            ? `It's removed from the ${subject.classCount} class${subject.classCount === 1 ? '' : 'es'} that take it this year. This is recorded in the audit log.`
            : 'No class takes it this year. This is recorded in the audit log.'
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
                subject &&
                remove.mutate(subject.id, {
                  onSuccess: () => {
                    toast.success(`${subject.name} deleted`);
                    onClose();
                  },
                  onError: (err) =>
                    toast.error(`${subject.name} wasn't deleted`, { description: err.message }),
                })
              }
            >
              Delete subject
            </Button>
          </>
        }
      />
    </Dialog>
  );
}
