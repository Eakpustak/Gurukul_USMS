import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import {
  BookOpenText,
  CircleCheck,
  ChevronLeft,
  ChevronRight,
  History,
  NotebookPen,
  Pencil,
  Send,
  Trash2,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  DIARY_LINE_KIND_LABEL,
  DIARY_LINE_KINDS,
  DiaryLineInputSchema,
  type DiaryLine,
  type DiaryLineKind,
  type DiaryOptions,
  type DiaryPage as Page,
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
  Switch,
  inputClass,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useDiaryAction, useDiaryAcks, useDiaryOptions, useDiaryPage } from '../api';
import { dayLabel, shiftDay } from '../dates';
import { StudentNotes } from '../StudentNotes';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const PAGE: string = '/diary';

type Section = DiaryOptions['sections'][number];

export default function DiaryPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { section?: string; date?: string };
  const opts = useDiaryOptions();
  const sections = opts.data?.sections ?? [];
  const section = sections.find((s) => s.id === search.section) ?? sections[0];
  const today = opts.data?.today ?? '';
  const yearStart = opts.data?.yearStart ?? '';
  const date =
    search.date && search.date <= today && search.date >= yearStart ? search.date : today;
  const page = useDiaryPage(section?.id, date);

  const go = (next: { section?: string; date?: string }) =>
    void navigate({
      to: PAGE,
      search: { section: section?.id, date, ...next } as never,
      replace: true,
    });

  if (opts.isError) {
    return (
      <ErrorState
        detail={opts.error.message}
        requestId={opts.error instanceof ApiError ? opts.error.requestId : undefined}
        onRetry={() => void opts.refetch()}
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-[2rem] font-semibold">Class diary</h1>
        <p className="text-sm text-muted">
          One page a day for each section. Parents see it once it’s published.
        </p>
      </header>

      {opts.isPending ? (
        <Skeleton className="h-10 w-80" aria-busy />
      ) : sections.length ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-48">
            <Field label="Section">
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={section?.id ?? ''}
                  onChange={(e) => go({ section: e.target.value })}
                >
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <div className="flex items-end gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Day before"
              disabled={date <= yearStart}
              onClick={() => go({ date: shiftDay(date, -1) })}
            >
              <ChevronLeft />
            </Button>
            <div className="w-44">
              <Field label="Day">
                {(p) => (
                  <Input
                    {...p}
                    type="date"
                    min={yearStart}
                    max={today}
                    value={date}
                    onChange={(e) => e.target.value && go({ date: e.target.value })}
                  />
                )}
              </Field>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next day"
              disabled={date >= today}
              onClick={() => go({ date: shiftDay(date, 1) })}
            >
              <ChevronRight />
            </Button>
            {date !== today ? (
              <Button variant="ghost" size="sm" onClick={() => go({ date: today })}>
                Today
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <EmptyState icon={<BookOpenText />} title="No sections yet">
          You see the sections you teach a subject in or are class teacher of. Ask the office to
          assign them in Staff.
        </EmptyState>
      )}

      {!section ? null : page.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-[10px]" />
          ))}
        </div>
      ) : page.isError ? (
        <ErrorState
          detail={page.error.message}
          requestId={page.error instanceof ApiError ? page.error.requestId : undefined}
          onRetry={() => void page.refetch()}
        />
      ) : (
        <PageView page={page.data} section={section} today={today} />
      )}
    </div>
  );
}

function PageView({ page, section, today }: { page: Page; section: Section; today: string }) {
  const act = useDiaryAction();
  const groups = DIARY_LINE_KINDS.map((k) => ({
    kind: k,
    lines: page.lines.filter((l) => l.kind === k),
  })).filter((g) => g.lines.length);

  const publish = () =>
    act.mutate(
      { kind: 'publish', pageId: page.id! },
      {
        onSuccess: () =>
          toast.success('Diary published', {
            description: `${page.sectionLabel}'s parents told in the app`,
          }),
        onError: (e) => toast.error('Couldn’t publish', { description: e.message }),
      },
    );

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex flex-col gap-4">
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-col gap-0.5">
            <span className="font-medium">
              {page.sectionLabel} · {dayLabel(page.date, today)}
            </span>
            <span className="text-sm text-muted">
              {page.status === 'published'
                ? 'Published. Parents see it, and changes show straight away with the old wording kept.'
                : page.status === 'draft'
                  ? 'Draft. Parents don’t see it yet.'
                  : 'Nothing written for this day yet.'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Badge
              tone={
                page.status === 'published'
                  ? 'success'
                  : page.status === 'draft'
                    ? 'warning'
                    : 'neutral'
              }
            >
              {page.status === 'published'
                ? 'Published'
                : page.status === 'draft'
                  ? 'Draft'
                  : 'Empty'}
            </Badge>
            {page.canPublish ? (
              <Button
                variant="primary"
                size="sm"
                loading={act.isPending && act.variables?.kind === 'publish'}
                disabled={!page.lines.length}
                onClick={publish}
              >
                <Send /> Publish
              </Button>
            ) : null}
          </div>
          {page.canAsk || page.ackRequested ? <AckRow page={page} /> : null}
        </Card>

        {groups.length ? (
          groups.map((g) => (
            <section
              key={g.kind}
              className="flex flex-col gap-2"
              aria-label={DIARY_LINE_KIND_LABEL[g.kind]}
            >
              <h2 className="text-sm font-medium text-muted">
                {g.kind === 'classwork' ? 'Classwork' : `${DIARY_LINE_KIND_LABEL[g.kind]}s`}
              </h2>
              <ul className="flex flex-col gap-2">
                {g.lines.map((l) => (
                  <li key={l.id}>
                    <LineCard line={l} />
                  </li>
                ))}
              </ul>
            </section>
          ))
        ) : (
          <EmptyState icon={<BookOpenText />} title={`No diary for ${page.sectionLabel} yet`}>
            {page.canWrite
              ? 'Add what the class did today, reminders for parents and a remark.'
              : 'Nothing written for this day.'}
          </EmptyState>
        )}

        {page.removed.length ? <Removed lines={page.removed} /> : null}
      </div>

      <div className="flex flex-col gap-4">
        {page.canWrite ? <AddLine key={section.id} page={page} section={section} /> : null}
        {section.canWriteGeneral || section.subjects.some((s) => s.canWrite) ? (
          <StudentNotes
            key={`${section.id}:${page.date}`}
            section={section}
            date={page.date}
            canWrite={page.canWrite}
          />
        ) : null}
        <HomeworkSet page={page} />
      </div>
    </div>
  );
}

function LineCard({ line }: { line: DiaryLine }) {
  const act = useDiaryAction();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(line.text);
  const [confirm, setConfirm] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setText(line.text), [line.text]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (t.length < 2) return setError('At least 2 characters');
    act.mutate(
      { kind: 'edit', id: line.id, text: t },
      {
        onSuccess: () => {
          setEditing(false);
          setError(null);
        },
        onError: (err) => setError(err.message),
      },
    );
  };

  return (
    <Card className="flex flex-col gap-2 p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            {line.subjectName ? <Badge tone="outline">{line.subjectName}</Badge> : null}
            {line.edited ? <Badge tone="info">Edited</Badge> : null}
          </div>
          {editing ? (
            <form onSubmit={save} className="flex flex-col gap-2">
              <label className="sr-only" htmlFor={`line-${line.id}`}>
                Text
              </label>
              <textarea
                id={`line-${line.id}`}
                rows={3}
                maxLength={1000}
                autoFocus
                className={inputClass}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              {error ? (
                <p role="alert" className="text-sm text-danger">
                  {error}
                </p>
              ) : null}
              <div className="flex gap-2">
                <Button type="submit" variant="primary" size="sm" loading={act.isPending}>
                  Save
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditing(false);
                    setText(line.text);
                    setError(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <p className="whitespace-pre-line">{line.text}</p>
          )}
        </div>
        {!editing ? (
          <div className="flex shrink-0 items-center gap-1">
            {line.history.length ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Earlier wording"
                aria-expanded={showHistory}
                onClick={() => setShowHistory((x) => !x)}
              >
                <History />
              </Button>
            ) : null}
            {line.canEdit ? (
              <>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Change"
                  onClick={() => setEditing(true)}
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove"
                  onClick={() => setConfirm(true)}
                >
                  <Trash2 />
                </Button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
      {confirm ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Remove this line?</span>
          <Button
            variant="destructive"
            size="sm"
            loading={act.isPending}
            onClick={() =>
              act.mutate(
                { kind: 'remove', id: line.id },
                { onError: (err) => toast.error('Couldn’t remove', { description: err.message }) },
              )
            }
          >
            Remove
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setConfirm(false)}>
            Keep
          </Button>
        </div>
      ) : null}
      {showHistory ? <HistoryList line={line} /> : null}
    </Card>
  );
}

const atFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

function HistoryList({ line }: { line: DiaryLine }) {
  return (
    <ol className="flex flex-col gap-1 border-l-2 border-border pl-3 text-sm text-muted">
      {line.history.map((h, i) => (
        <li key={i}>
          <span className="text-xs">
            {h.action === 'removed' ? 'Removed' : 'Changed'} {atFmt.format(new Date(h.at))}:
          </span>{' '}
          <span className="whitespace-pre-line">{h.text}</span>
        </li>
      ))}
    </ol>
  );
}

function Removed({ lines }: { lines: DiaryLine[] }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="flex flex-col gap-2">
      <button
        type="button"
        className="self-start text-sm text-muted hover:underline"
        aria-expanded={open}
        onClick={() => setOpen((x) => !x)}
      >
        {open ? 'Hide' : 'Show'} {lines.length} removed after publishing
      </button>
      {open ? (
        <ul className="flex flex-col gap-2">
          {lines.map((l) => (
            <li key={l.id}>
              <Card className="flex flex-col gap-2 p-4 opacity-80">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="neutral">{DIARY_LINE_KIND_LABEL[l.kind]}</Badge>
                  {l.subjectName ? <Badge tone="outline">{l.subjectName}</Badge> : null}
                </div>
                <HistoryList line={l} />
              </Card>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function AddLine({ page, section }: { page: Page; section: Section }) {
  const act = useDiaryAction();
  const writable = section.subjects.filter((s) => s.canWrite);
  const [kind, setKind] = useState<DiaryLineKind>('classwork');
  const [subjectId, setSubjectId] = useState(writable.length === 1 ? writable[0]!.id : '');
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Lines without a subject are the class teacher's; subject teachers tag their own subject.
  const general = kind !== 'classwork' && section.canWriteGeneral;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = {
      sectionId: page.sectionId,
      date: page.date,
      kind,
      subjectId: subjectId || null,
      text,
    };
    const check = DiaryLineInputSchema.safeParse(body);
    if (!check.success || (!general && !subjectId)) {
      setErrors(
        Object.fromEntries([
          ...(check.success ? [] : check.error.issues.map((i) => [String(i.path[0]), i.message])),
          ...(!general && !subjectId ? [['subjectId', 'Choose a subject']] : []),
        ]),
      );
      return;
    }
    act.mutate(
      { kind: 'add', body },
      {
        onSuccess: () => {
          setText('');
          setErrors({});
        },
        onError: (err) => {
          const list = (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
            path?: string;
            message: string;
          }>;
          const fe = Object.fromEntries(
            list.map((x) => [String(x.path ?? '').replace(/^\/?body[./]?/, ''), x.message]),
          );
          setErrors(Object.keys(fe).length ? fe : { text: err.message });
        },
      },
    );
  };

  return (
    <Card className="flex flex-col gap-3 p-4">
      <h2 className="font-medium">Add to the diary</h2>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <fieldset className="flex flex-wrap gap-1" aria-label="What it is">
          {DIARY_LINE_KINDS.map((k) => (
            <Button
              key={k}
              type="button"
              size="sm"
              variant={kind === k ? 'solid' : 'outline'}
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
            >
              {DIARY_LINE_KIND_LABEL[k]}
            </Button>
          ))}
        </fieldset>
        <Field label="Subject" error={errors.subjectId}>
          {(p) => (
            <select
              {...p}
              className={inputClass}
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
            >
              <option value="">{general ? 'Whole class (no subject)' : 'Choose…'}</option>
              {writable.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={kind === 'classwork' ? 'What the class did' : DIARY_LINE_KIND_LABEL[kind]}
          hint="Every parent in the section reads this. Don’t write about one child."
          error={errors.text}
        >
          {(p) => (
            <textarea
              {...p}
              rows={4}
              maxLength={1000}
              className={inputClass}
              placeholder={
                kind === 'classwork'
                  ? 'Chapter 4, like and unlike fractions, page 42'
                  : kind === 'reminder'
                    ? 'Bring the art kit tomorrow'
                    : 'A calm, focused day'
              }
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          )}
        </Field>
        <Button
          type="submit"
          variant={page.status === 'published' ? 'outline' : 'primary'}
          loading={act.isPending && act.variables?.kind === 'add'}
        >
          Add
        </Button>
        {page.status === 'published' ? (
          <p className="text-xs text-muted">
            This page is published: parents see new lines straight away.
          </p>
        ) : null}
      </form>
    </Card>
  );
}

function HomeworkSet({ page }: { page: Page }) {
  if (!page.homework.length) return null;
  return (
    <Card className="flex flex-col gap-2 p-4">
      <h2 className="flex items-center gap-2 font-medium">
        <NotebookPen className="size-4" aria-hidden /> Homework set this day
      </h2>
      <ul className="flex flex-col gap-1 text-sm">
        {page.homework.map((h, i) => (
          <li key={i}>
            <span className="text-muted">{h.subjectName}:</span> {h.title}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">
        Shown on the parents’ diary too. Change it in{' '}
        <Link
          to={'/homework' as never}
          search={{ section: page.sectionId } as never}
          className="text-brand-text hover:underline"
        >
          Homework
        </Link>
        .
      </p>
    </Card>
  );
}

/** Ask parents to tap Seen (class teacher / office), and how many have (slice 2). */
function AckRow({ page }: { page: Page }) {
  const act = useDiaryAction();
  const [open, setOpen] = useState(false);
  const id = `ack-${page.id}`;
  return (
    <div className="flex basis-full flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
      <div className="flex items-center gap-3">
        {page.canAsk ? (
          <Switch
            id={id}
            checked={page.ackRequested}
            disabled={act.isPending}
            onCheckedChange={(ask) =>
              act.mutate(
                { kind: 'ask', pageId: page.id!, ask },
                {
                  onSuccess: (p) =>
                    toast.success(ask ? 'Parents asked to confirm' : 'No longer asking', {
                      description:
                        ask && p.status === 'published'
                          ? `${p.sectionLabel}'s parents told in the app`
                          : undefined,
                    }),
                  onError: (e) => toast.error('Couldn’t change it', { description: e.message }),
                },
              )
            }
          />
        ) : null}
        <label htmlFor={id} className="flex flex-col text-sm">
          <span>Ask parents to tap Seen</span>
          <span className="text-xs text-muted">
            {page.status === 'published'
              ? 'Parents are told when you turn this on.'
              : 'The publish message will ask them.'}
          </span>
        </label>
      </div>
      {page.acks ? (
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <CircleCheck /> Seen by {page.acks.seen} of {page.acks.total}
          {page.acks.current < page.acks.seen
            ? ` (${page.acks.seen - page.acks.current} earlier)`
            : ''}
        </Button>
      ) : null}
      <AcksDialog
        pageId={open ? page.id : null}
        label={page.sectionLabel}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

function AcksDialog({
  pageId,
  label,
  onClose,
}: {
  pageId: string | null;
  label: string;
  onClose: () => void;
}) {
  const q = useDiaryAcks(pageId);
  return (
    <Dialog open={!!pageId} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-lg"
        title={`Who has seen it: ${label}`}
        description="Any of a child's parents tapping Seen counts. It records that they read it, not consent."
      >
        {q.isError ? (
          <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Skeleton className="h-40" aria-busy />
        ) : !q.data.data.length ? (
          <p className="text-sm text-muted">No children in this section.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {q.data.data.map((x) => (
              <li key={x.studentId} className="flex items-center gap-3 py-2">
                <span className="w-8 text-right text-sm text-muted tabular-nums">
                  {x.rollNo ?? '—'}
                </span>
                <span className="min-w-0 flex-1 truncate">{x.name}</span>
                {x.seen ? (
                  <Badge tone={x.seen.current ? 'success' : 'warning'}>
                    {x.seen.current ? 'Seen' : 'Seen before a change'} ·{' '}
                    {atFmt.format(new Date(x.seen.at))}
                  </Badge>
                ) : (
                  <Badge tone="neutral">Not yet</Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
