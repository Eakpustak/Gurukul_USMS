import { Link, useParams } from '@tanstack/react-router';
import { ClipboardList, Megaphone, PenLine, Plus, Save, Split, Ticket, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  EXAMS_PERMISSIONS,
  EXAM_KIND_LABEL,
  ExamPapersPutSchema,
  PAPER_PARTS_MAX,
  overlappingPapers,
  type ExamClassSheet,
  type ExamPaperInput,
} from '@usms/shared';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  cn,
  toast,
  DateInput,
  TimeSelect,
  time12,
  isoToDmy,
  Select,
  FormActions,
  TableScroll,
  PageHeader,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { BackLink } from '../../../lib/BackLink';
import { useCan } from '../../../lib/bootstrap';
import { openPdf } from '../../../lib/documents';
import { ticketsUrl, useExam, usePublishDateSheet, useSavePapers } from '../api';
import { fieldErrors } from '../errors';
import { examDays } from './ExamsPage';

const LIST: string = '/exams';
const MARKS: string = '/exams/$id/marks';

interface Row {
  date: string;
  startTime: string;
  durationMin: string;
  maxMarks: string;
  passMarks: string;
  /** Slice 10: none, or 2–4 parts whose max marks make the paper's. */
  parts: Array<{ name: string; maxMarks: string }>;
}
const empty: Row = {
  date: '',
  startTime: '',
  durationMin: '',
  maxMarks: '',
  passMarks: '',
  parts: [],
};
const rowsOf = (c: ExamClassSheet): Record<string, Row> =>
  Object.fromEntries(
    c.subjects.map((s) => {
      const p = c.papers.find((x) => x.subjectId === s.id);
      return [
        s.id,
        p
          ? {
              date: p.date,
              startTime: p.startTime ?? '',
              durationMin: p.durationMin?.toString() ?? '',
              maxMarks: String(p.maxMarks),
              passMarks: p.passMarks?.toString() ?? '',
              parts: p.parts.map((x) => ({ name: x.name, maxMarks: String(x.maxMarks) })),
            }
          : empty,
      ];
    }),
  );
const num = (s: string) => (s.trim() === '' ? null : Number(s));

export default function DateSheetPage() {
  const { id } = useParams({ strict: false }) as { id?: string };
  const q = useExam(id);
  const canEnterMarks = useCan(EXAMS_PERMISSIONS.marksEnter);
  const canTickets = useCan(EXAMS_PERMISSIONS.hallTicketPrint);
  const [classId, setClassId] = useState<string | null>(null);
  const d = q.data;
  // Opens on the first class that has papers, and stays there if they are taken off later.
  const cls =
    d?.classes.find((c) => c.id === classId) ??
    d?.classes.find((c) => c.papers.length) ??
    d?.classes[0];
  if (cls && classId === null) setClassId(cls.id);

  const back = <BackLink to={LIST}>Exams</BackLink>;

  return (
    <div className="flex flex-col gap-5">
      {q.data ? null : back}
      {q.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-10 w-72" />
          <Skeleton className="h-64 w-full rounded-[10px]" />
        </div>
      ) : q.isError ? (
        <ErrorState
          detail={q.error.message}
          requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
          onRetry={() => void q.refetch()}
        />
      ) : !d ? null : (
        <>
          <PageHeader
            back={back}
            title={
              <span className="flex flex-wrap items-center gap-2">
                {d.exam.name} <Badge tone="brand">{EXAM_KIND_LABEL[d.exam.kind]}</Badge>
                {d.exam.papers && !d.exam.publishedAt ? (
                  <Badge tone="outline">Not published</Badge>
                ) : null}
              </span>
            }
            actions={
              <div className="flex flex-wrap items-end gap-3">
                {d.canManage && d.exam.papers && !d.exam.publishedAt ? (
                  <PublishSheet id={d.exam.id} name={d.exam.name} />
                ) : null}
                {canEnterMarks && d.exam.papers ? (
                  <Button asChild variant="outline">
                    <Link to={MARKS} params={{ id: d.exam.id } as never}>
                      <PenLine /> Enter marks
                    </Link>
                  </Button>
                ) : null}
                {d.classes.length ? (
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-muted">Class</span>
                    <Select
                      value={cls?.id ?? ''}
                      onChange={(e) => setClassId(e.target.value)}
                      className="h-9 min-w-48"
                    >
                      {d.classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                          {c.papers.length
                            ? ` · ${c.papers.length} ${c.papers.length === 1 ? 'paper' : 'papers'}`
                            : ''}
                        </option>
                      ))}
                    </Select>
                  </label>
                ) : null}
                {canTickets && cls?.papers.length && cls.sections.length ? (
                  <HallTickets
                    key={cls.id}
                    examId={d.exam.id}
                    sections={cls.sections}
                    classLabel={cls.label}
                  />
                ) : null}
              </div>
            }
          >
            {examDays(d.exam)} · {d.year.label}
          </PageHeader>
          {!cls ? (
            <EmptyState icon={<ClipboardList />} title={`No classes in ${d.year.label}`}>
              Add classes under Academics first.
            </EmptyState>
          ) : !cls.subjects.length ? (
            <EmptyState icon={<ClipboardList />} title={`${cls.label} has no subjects`}>
              Choose the subjects it takes under Academics, then set its date sheet here.
            </EmptyState>
          ) : (
            <Sheet
              key={`${cls.id}:${d.exam.updatedAt}`}
              examId={d.exam.id}
              cls={cls}
              startsOn={d.exam.startsOn}
              endsOn={d.exam.endsOn}
              canManage={d.canManage}
              closedDays={d.closedDays}
              canOverrideClosed={d.canOverrideClosed}
              published={Boolean(d.exam.publishedAt)}
            />
          )}
        </>
      )}
    </div>
  );
}

function Sheet({
  examId,
  cls,
  startsOn,
  endsOn,
  canManage,
  closedDays,
  canOverrideClosed,
  published,
}: {
  examId: string;
  cls: ExamClassSheet;
  startsOn: string;
  endsOn: string;
  canManage: boolean;
  closedDays: Array<{ date: string; why: string }>;
  canOverrideClosed: boolean;
  published: boolean;
}) {
  const save = useSavePapers(examId);
  const [rows, setRows] = useState(() => rowsOf(cls));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [fill, setFill] = useState({ startTime: '', durationMin: '', maxMarks: '', passMarks: '' });
  const saved = useMemo(() => JSON.stringify(rowsOf(cls)), [cls]);
  const dirty = JSON.stringify(rows) !== saved;

  // Someone else saved meanwhile (live refresh): take theirs when there's nothing unsaved here.
  useEffect(() => {
    if (!dirty) setRows(rowsOf(cls));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);

  const set = (subjectId: string, k: Exclude<keyof Row, 'parts'>, v: string) =>
    setRows((r) => ({ ...r, [subjectId]: { ...r[subjectId]!, [k]: v } }));
  const [splitting, setSplitting] = useState<string | null>(null);

  const [closedReason, setClosedReason] = useState('');
  const closedOn = (iso: string) => closedDays.find((c) => c.date === iso)?.why;
  const savedPaper = (subjectId: string) => cls.papers.find((p) => p.subjectId === subjectId);
  /** Papers moved to a day the school is closed since the last save: they need the principal. */
  const toApprove = cls.subjects.filter((s) => {
    const day = rows[s.id]!.date;
    return day && closedOn(day) && savedPaper(s.id)?.date !== day;
  });

  const chosen = cls.subjects.filter((s) => rows[s.id]!.date);
  const payload = (): ExamPaperInput[] =>
    chosen.map((s) => {
      const r = rows[s.id]!;
      return {
        subjectId: s.id,
        date: r.date,
        startTime: r.startTime || null,
        durationMin: num(r.durationMin),
        maxMarks: num(r.maxMarks) ?? Number.NaN,
        passMarks: num(r.passMarks),
        parts: r.parts.map((x) => ({ name: x.name, maxMarks: num(x.maxMarks) ?? Number.NaN })),
      };
    });
  /** "papers.2.date" → "<subjectId>.date" */
  const bySubject = (path: string, message: string): [string, string] => {
    const m = path.match(/^papers\.(\d+)\.(\w+)/);
    const s = m ? chosen[Number(m[1])] : undefined;
    return [s ? `${s.id}.${m![2]}` : path, message];
  };

  const submit = () => {
    setFormError(null);
    const papers = payload();
    const check = ExamPapersPutSchema.safeParse({ papers });
    const local: Array<[string, string]> = check.success
      ? overlappingPapers(papers).map((i) =>
          bySubject(`papers.${i}.startTime`, 'Overlaps another paper that day'),
        )
      : check.error.issues.map((i) => bySubject(i.path.join('.'), i.message));
    if (local.length) {
      setErrors(Object.fromEntries(local));
      return;
    }
    setErrors({});
    save.mutate(
      {
        classId: cls.id,
        body: {
          papers,
          ...(toApprove.length && closedReason.trim()
            ? { closedDayReason: closedReason.trim() }
            : {}),
        },
      },
      {
        onSuccess: () => {
          setClosedReason('');
          toast.success('Date sheet saved', {
            description: `${cls.label} · ${papers.length} ${papers.length === 1 ? 'paper' : 'papers'}`,
          });
        },
        onError: (err) => {
          const fe = Object.entries(fieldErrors(err)).map(([p, m]) => bySubject(p, m));
          setErrors(Object.fromEntries(fe));
          setFormError(
            fe.some(([k]) => k === 'closedDayReason')
              ? 'Say why papers are held on a closed day.'
              : fe.length
                ? 'Check the highlighted rows.'
                : err.message,
          );
        },
      },
    );
  };

  const fillAll = () =>
    setRows((r) =>
      Object.fromEntries(
        Object.entries(r).map(([k, v]) => [
          k,
          {
            ...v,
            // A split paper's max is its parts' sum.
            ...(fill.maxMarks && !v.parts.length ? { maxMarks: fill.maxMarks } : {}),
            ...(fill.passMarks ? { passMarks: fill.passMarks } : {}),
            ...(fill.startTime ? { startTime: fill.startTime } : {}),
            ...(fill.durationMin ? { durationMin: fill.durationMin } : {}),
          },
        ]),
      ),
    );

  const cell = 'h-9 w-full min-w-0';
  const err = (sid: string, k: string) => errors[`${sid}.${k}`];

  return (
    <section className="flex flex-col gap-4" aria-label={`${cls.label} date sheet`}>
      {canManage ? (
        <div className="flex flex-wrap items-end gap-2 rounded-[10px] border border-border bg-surface-1 px-4 py-3">
          <p className="w-full text-sm text-muted sm:w-auto sm:flex-1">
            Set what most papers share here, then change the exceptions in the table. Leave a
            subject&apos;s date empty for no paper. Dates: {isoToDmy(startsOn)} – {isoToDmy(endsOn)}
            .
          </p>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted">Starts</span>
            <TimeSelect
              className="h-9 w-32"
              value={fill.startTime}
              onChange={(v) => setFill((f) => ({ ...f, startTime: v }))}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted">Minutes</span>
            <Input
              inputMode="numeric"
              className="h-9 w-24"
              value={fill.durationMin}
              onChange={(e) => setFill((f) => ({ ...f, durationMin: e.target.value }))}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted">Max marks</span>
            <Input
              inputMode="numeric"
              className="h-9 w-24"
              value={fill.maxMarks}
              onChange={(e) => setFill((f) => ({ ...f, maxMarks: e.target.value }))}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted">Pass marks</span>
            <Input
              inputMode="numeric"
              className="h-9 w-24"
              value={fill.passMarks}
              onChange={(e) => setFill((f) => ({ ...f, passMarks: e.target.value }))}
            />
          </label>
          <Button
            variant="outline"
            size="sm"
            disabled={!Object.values(fill).some(Boolean)}
            onClick={fillAll}
          >
            Set for every subject
          </Button>
        </div>
      ) : null}

      <TableScroll className="rounded-[var(--radius-card)] border border-border bg-surface-1 shadow-card">
        <table className="table-cards w-full min-w-[44rem] text-sm">
          <thead className="bg-surface-2 text-left text-muted">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                Subject
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Date
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Starts
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Minutes
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Max
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Pass
              </th>
            </tr>
          </thead>
          <tbody>
            {cls.subjects.map((s) => {
              const r = rows[s.id]!;
              const rowErrors = (
                [
                  'subjectId',
                  'date',
                  'startTime',
                  'durationMin',
                  'maxMarks',
                  'passMarks',
                  'parts',
                ] as const
              )
                .map((k) => err(s.id, k))
                .filter(Boolean);
              return (
                <tr key={s.id} className="border-t border-border align-top">
                  <th scope="row" className="px-3 py-2 text-left font-normal">
                    <span className="font-medium">{s.name}</span>
                    <span className="block text-[0.857rem] text-muted">
                      {s.code}
                      {s.isOptional ? ' · optional' : ''}
                    </span>
                    {r.parts.length ? (
                      <span className="block text-[0.857rem] text-muted">
                        {r.parts.map((x) => `${x.name} ${x.maxMarks}`).join(' + ')}
                      </span>
                    ) : null}
                    {canManage && r.date ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="-ml-2 mt-1"
                        onClick={() => setSplitting(s.id)}
                      >
                        <Split /> {r.parts.length ? 'Change parts' : 'Split into parts'}
                      </Button>
                    ) : null}
                    {rowErrors.length ? (
                      <span role="alert" className="mt-1 block text-[0.857rem] text-danger">
                        {rowErrors.join(' · ')}
                      </span>
                    ) : null}
                  </th>
                  {canManage ? (
                    <>
                      <td data-label="Date" className="px-2 py-2">
                        <DateInput
                          aria-label={`${s.name}: date`}
                          aria-invalid={Boolean(err(s.id, 'date')) || undefined}
                          className={cell}
                          min={startsOn}
                          max={endsOn}
                          value={r.date}
                          onChange={(v) => set(s.id, 'date', v)}
                        />
                        <ClosedNote
                          why={closedOn(r.date)}
                          reason={
                            savedPaper(s.id)?.date === r.date
                              ? savedPaper(s.id)?.closedDayReason
                              : null
                          }
                        />
                      </td>
                      <td data-label="Starts" className="px-2 py-2">
                        <TimeSelect
                          aria-label={`${s.name}: start time`}
                          aria-invalid={Boolean(err(s.id, 'startTime')) || undefined}
                          className={cell}
                          disabled={!r.date}
                          value={r.startTime}
                          onChange={(v) => set(s.id, 'startTime', v)}
                        />
                      </td>
                      {(['durationMin', 'maxMarks', 'passMarks'] as const).map((k) => (
                        <td
                          key={k}
                          data-label={
                            k === 'durationMin' ? 'Minutes' : k === 'maxMarks' ? 'Max' : 'Pass'
                          }
                          className="px-2 py-2"
                        >
                          <Input
                            inputMode="numeric"
                            aria-label={`${s.name}: ${k === 'durationMin' ? 'minutes' : k === 'maxMarks' ? 'max marks' : 'pass marks'}`}
                            aria-invalid={Boolean(err(s.id, k)) || undefined}
                            className={cn(cell, 'w-20')}
                            disabled={!r.date || (k === 'maxMarks' && r.parts.length > 0)}
                            title={
                              k === 'maxMarks' && r.parts.length
                                ? 'The parts add up to this'
                                : undefined
                            }
                            value={r[k]}
                            onChange={(e) => set(s.id, k, e.target.value)}
                          />
                        </td>
                      ))}
                    </>
                  ) : (
                    <>
                      <td data-label="Date" className="px-3 py-2">
                        {r.date ? isoToDmy(r.date) : '—'}
                        <ClosedNote
                          why={closedOn(r.date)}
                          reason={savedPaper(s.id)?.closedDayReason}
                        />
                      </td>
                      <td data-label="Starts" className="px-3 py-2">
                        {r.startTime ? time12(r.startTime) : '—'}
                      </td>
                      <td data-label="Minutes" className="px-3 py-2">
                        {r.durationMin || '—'}
                      </td>
                      <td data-label="Max" className="px-3 py-2">
                        {r.maxMarks || '—'}
                      </td>
                      <td data-label="Pass" className="px-3 py-2">
                        {r.passMarks || '—'}
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>

      {canManage && toApprove.length ? (
        <div className="flex flex-col gap-2 rounded-[10px] border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <p>
            The school is closed on the day chosen for {toApprove.map((s) => s.name).join(', ')}.{' '}
            {canOverrideClosed
              ? 'You can still hold the paper then; say why.'
              : 'Choose another day, or ask the principal to set it.'}
          </p>
          {canOverrideClosed ? (
            <Input
              aria-label="Why papers are held on a closed day"
              aria-invalid={Boolean(errors.closedDayReason) || undefined}
              placeholder="e.g. Board practical fixed by the CBSE"
              maxLength={200}
              value={closedReason}
              onChange={(e) => setClosedReason(e.target.value)}
            />
          ) : null}
        </div>
      ) : null}

      {splitting ? (
        <PartsDialog
          subject={cls.subjects.find((x) => x.id === splitting)!.name}
          parts={rows[splitting]!.parts}
          maxMarks={rows[splitting]!.maxMarks}
          onSave={(parts) => {
            setRows((r) => {
              const row = r[splitting]!;
              const sum = parts.reduce((n, x) => n + (num(x.maxMarks) ?? 0), 0);
              return {
                ...r,
                [splitting]: { ...row, parts, maxMarks: parts.length ? String(sum) : row.maxMarks },
              };
            });
            setSplitting(null);
          }}
          onClose={() => setSplitting(null)}
        />
      ) : null}

      {canManage ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {formError ? (
            <p role="alert" className="text-sm text-danger">
              {formError}
            </p>
          ) : dirty ? (
            <p className="text-sm text-muted">
              Unsaved changes
              {published
                ? ' · parents and the class teacher are told when days or times change'
                : ''}
            </p>
          ) : null}
          <Button variant="primary" loading={save.isPending} disabled={!dirty} onClick={submit}>
            <Save /> Save date sheet
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function ClosedNote({ why, reason }: { why?: string; reason?: string | null }) {
  if (!why && !reason) return null;
  return (
    <span className="mt-1 block text-[0.857rem] text-warning">
      {why ?? 'Closed day'}
      {reason ? ` · ${reason}` : ''}
    </span>
  );
}

/** Publish once: class teachers and parents are told; the sheet can still change afterwards. */
function PublishSheet({ id, name }: { id: string; name: string }) {
  const publish = usePublishDateSheet(id);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        <Megaphone /> Publish date sheet
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={`Publish ${name}?`}
          description="Class teachers and parents of the classes with papers are told, and the papers show in Events. You can still change days and times later; the class is told again."
        >
          <FormActions>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={publish.isPending}
              onClick={() =>
                publish.mutate(undefined, {
                  onSuccess: () => {
                    toast.success('Date sheet published');
                    setOpen(false);
                  },
                  onError: (e) => toast.error('Not published', { description: e.message }),
                })
              }
            >
              Publish
            </Button>
          </FormActions>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Print a section's hall tickets (two to a page) once the class has papers (exams slice 9). */
function HallTickets({
  examId,
  sections,
  classLabel,
}: {
  examId: string;
  sections: Array<{ id: string; name: string }>;
  classLabel: string;
}) {
  const [sectionId, setSectionId] = useState(sections[0]!.id);
  const [busy, setBusy] = useState(false);
  const print = () => {
    setBusy(true);
    openPdf(ticketsUrl(examId, sectionId))
      .catch((e: Error) => toast.error('Hall tickets not opened', { description: e.message }))
      .finally(() => setBusy(false));
  };
  return (
    <div className="flex items-end gap-2">
      {sections.length > 1 ? (
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Section</span>
          <Select
            value={sectionId}
            onChange={(e) => setSectionId(e.target.value)}
            className="h-9 min-w-24"
            aria-label={`Section of ${classLabel} for hall tickets`}
          >
            {sections.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
        </label>
      ) : null}
      <Button variant="outline" loading={busy} onClick={print}>
        <Ticket /> Hall tickets
      </Button>
    </div>
  );
}

/** Split a paper into 2–4 parts (theory, practical…) whose max marks add up (exams slice 10). */
function PartsDialog({
  subject,
  parts,
  maxMarks,
  onSave,
  onClose,
}: {
  subject: string;
  parts: Row['parts'];
  maxMarks: string;
  onSave: (parts: Row['parts']) => void;
  onClose: () => void;
}) {
  const [list, setList] = useState<Row['parts']>(() =>
    parts.length
      ? parts
      : [
          { name: 'Theory', maxMarks: '' },
          { name: 'Practical', maxMarks: '' },
        ],
  );
  const [error, setError] = useState<string | null>(null);
  const sum = list.reduce((n, x) => n + (num(x.maxMarks) ?? 0), 0);
  const setAt = (i: number, k: 'name' | 'maxMarks', v: string) =>
    setList((l) => l.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const save = () => {
    const names = list.map((x) => x.name.trim());
    if (names.some((n) => !n)) return setError('Name every part.');
    if (new Set(names.map((n) => n.toLowerCase())).size !== names.length)
      return setError('Two parts have the same name.');
    if (list.some((x) => !(num(x.maxMarks)! >= 1))) return setError('Give every part max marks.');
    onSave(list.map((x, i) => ({ name: names[i]!, maxMarks: x.maxMarks.trim() })));
  };
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={`${subject}: parts`}
        description="Marks are entered part by part and added up. The paper's max marks become the sum; pass marks stay on the total."
      >
        <div className="flex flex-col gap-3">
          {list.map((x, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                aria-label={`Part ${i + 1} name`}
                maxLength={30}
                value={x.name}
                onChange={(e) => setAt(i, 'name', e.target.value)}
              />
              <Input
                aria-label={`Part ${i + 1} max marks`}
                inputMode="numeric"
                placeholder="Max"
                className="w-24"
                value={x.maxMarks}
                onChange={(e) => setAt(i, 'maxMarks', e.target.value)}
              />
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Remove part ${i + 1}`}
                disabled={list.length <= 2}
                onClick={() => setList((l) => l.filter((_, j) => j !== i))}
              >
                <X />
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <Button
              variant="ghost"
              size="sm"
              disabled={list.length >= PAPER_PARTS_MAX}
              onClick={() => setList((l) => [...l, { name: '', maxMarks: '' }])}
            >
              <Plus /> Add part
            </Button>
            <span className="text-muted">
              Total {sum}
              {maxMarks && num(maxMarks) !== sum ? ` (was ${maxMarks})` : ''}
            </span>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-between gap-2">
            {parts.length ? (
              <Button variant="ghost" onClick={() => onSave([])}>
                No parts
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button variant="primary" onClick={save}>
                Use these parts
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
