import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { ArrowLeft, Check, ClipboardList, Lock, Save, Send, Undo2, Unlock } from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import {
  MARK_CODE_LABEL,
  SHEET_STATUS_LABEL,
  markText,
  parseMarkCell,
  type MarkCell,
  type MarkEntry,
  type MarkSheet,
  type MarkSheetSummary,
  type SheetAction,
  type SheetStatus,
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
  cn,
  inputClass,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { formatDate, formatIst } from '../../../lib/format';
import { useMarkSheet, useMarkSheets, useSaveMarks, useSheetAction } from '../api';
import { fieldErrors } from '../errors';
import { examDays } from './ExamsPage';

// Module routes are registered at runtime, so their paths aren't in the router's literal types.
const DATE_SHEET: string = '/exams/$id';
const HERE: string = '/exams/$id/marks';

const sheetKey = (s: Pick<MarkSheetSummary, 'paperId' | 'sectionId'>) =>
  `${s.paperId}.${s.sectionId}`;

/** Marks entry (exams slice 2): pick a sheet (paper × section) the user may enter, fill the grid. */
export default function MarksPage() {
  const { id } = useParams({ strict: false }) as { id?: string };
  const search = useSearch({ strict: false }) as { sheet?: string };
  const navigate = useNavigate();
  const q = useMarkSheets(id);
  const sheets = q.data?.data ?? [];
  const chosen = sheets.find((s) => sheetKey(s) === search.sheet) ?? sheets[0];

  // Group the picker by class and section.
  const byLabel = new Map<string, MarkSheetSummary[]>();
  for (const s of sheets) {
    const k = `${s.classLabel} ${s.sectionName}`;
    byLabel.set(k, [...(byLabel.get(k) ?? []), s]);
  }
  const groups = [...byLabel];

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link to={DATE_SHEET} params={{ id: id! } as never}>
            <ArrowLeft /> Date sheet
          </Link>
        </Button>
      </div>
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
      ) : (
        <>
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h1 className="text-[2rem] font-semibold">Marks · {q.data.exam.name}</h1>
              <p className="text-muted">{examDays(q.data.exam)}</p>
            </div>
            {chosen ? (
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-muted">Mark sheet</span>
                <select
                  value={sheetKey(chosen)}
                  onChange={(e) =>
                    void navigate({
                      to: HERE,
                      params: { id: id! } as never,
                      search: { sheet: e.target.value } as never,
                      replace: true,
                    })
                  }
                  className={cn(inputClass, 'h-9 min-w-64')}
                >
                  {groups.map(([label, list]) => (
                    <optgroup key={label} label={label}>
                      {list.map((s) => (
                        <option key={sheetKey(s)} value={sheetKey(s)}>
                          {label} · {s.subject.name} ({s.entered}/{s.students})
                          {s.status !== 'draft' ? ` · ${SHEET_STATUS_LABEL[s.status]}` : ''}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            ) : null}
          </header>
          {!chosen ? (
            <EmptyState icon={<ClipboardList />} title="No mark sheets for you in this exam">
              You can enter marks for the subjects and sections you teach once they&apos;re on the
              date sheet. Ask the office if an assignment is missing.
            </EmptyState>
          ) : (
            <SheetLoader key={sheetKey(chosen)} summary={chosen} />
          )}
        </>
      )}
    </div>
  );
}

function SheetLoader({ summary }: { summary: MarkSheetSummary }) {
  const q = useMarkSheet(summary.paperId, summary.sectionId);
  if (q.isPending) return <Skeleton className="h-64 w-full rounded-[10px]" aria-busy="true" />;
  if (q.isError)
    return (
      <ErrorState
        detail={q.error.message}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  return <Grid sheet={q.data} />;
}

const textsOf = (s: MarkSheet) => Object.fromEntries(s.rows.map((r) => [r.studentId, markText(r)]));

function Grid({ sheet }: { sheet: MarkSheet }) {
  const { paperId, sectionId, maxMarks } = sheet.sheet;
  const save = useSaveMarks(paperId, sectionId);
  const saved = useMemo(() => textsOf(sheet), [sheet]);
  const [texts, setTexts] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const editable = sheet.rows.filter((r) => r.inSection);
  const changedIds = editable
    .map((r) => r.studentId)
    .filter((sid) => (texts[sid] ?? '').trim().toUpperCase() !== saved[sid]);
  const dirty = changedIds.length > 0;
  const readOnly = !sheet.canEdit;

  // Someone else saved meanwhile (live refresh): take theirs when there's nothing unsaved here.
  useEffect(() => {
    if (!dirty) setTexts(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);

  const parse = (t: string) => parseMarkCell(t, maxMarks, sheet.halfMarks);
  const set = (sid: string, v: string) => {
    setTexts((x) => ({ ...x, [sid]: v }));
    if (errors[sid]) setErrors(({ [sid]: _gone, ...rest }) => rest);
  };
  const focus = (i: number) => inputs.current[i]?.focus();

  const onKey = (i: number) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      focus(i + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focus(i - 1);
    }
  };
  // A column pasted from a spreadsheet fills down from this row.
  const onPaste = (i: number) => (e: ClipboardEvent<HTMLInputElement>) => {
    const lines = e.clipboardData
      .getData('text')
      .replace(/\r/g, '')
      .split('\n')
      .map((l) => l.split('\t')[0] ?? '');
    if (lines.at(-1) === '') lines.pop();
    if (lines.length < 2) return;
    e.preventDefault();
    const next = { ...texts };
    lines.forEach((v, k) => {
      const r = editable[i + k];
      if (r) next[r.studentId] = v.trim();
    });
    setTexts(next);
    setErrors({});
    toast.info(`Pasted ${Math.min(lines.length, editable.length - i)} marks`);
  };

  const submit = () => {
    setFormError(null);
    const local: Record<string, string> = {};
    const marks: MarkEntry[] = [];
    for (const sid of changedIds) {
      const p = parse(texts[sid] ?? '');
      if (!p.ok) local[sid] = p.message;
      else marks.push({ studentId: sid, ...p.value });
    }
    if (Object.keys(local).length) {
      setErrors(local);
      setFormError('Check the highlighted rows.');
      return;
    }
    setErrors({});
    save.mutate(
      { marks },
      {
        onSuccess: (d) => {
          setTexts(textsOf(d));
          toast.success('Marks saved', {
            description: `${d.sheet.subject.name} · ${d.sheet.entered} of ${d.sheet.students} entered`,
          });
        },
        onError: (err) => {
          const fe = Object.entries(fieldErrors(err)).flatMap(([path, msg]) => {
            const m = path.match(/^marks\.(\d+)\./);
            const sid = m ? marks[Number(m[1])]?.studentId : undefined;
            return sid ? [[sid, msg] as const] : [];
          });
          setErrors(Object.fromEntries(fe));
          setFormError(fe.length ? 'Check the highlighted rows.' : err.message);
        },
      },
    );
  };

  const filled = editable.filter((r) => (texts[r.studentId] ?? '').trim() !== '').length;
  const pass = sheet.passMarks;

  return (
    <section className="flex flex-col gap-4" aria-label={`${sheet.sheet.subject.name} marks`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[10px] border border-border bg-surface-1 px-4 py-3 text-sm">
        <span>
          <span className="font-medium">{sheet.sheet.subject.name}</span> · {sheet.sheet.classLabel}{' '}
          {sheet.sheet.sectionName} · {formatDate(sheet.sheet.date)}
        </span>
        <span className="text-muted">
          Max {maxMarks}
          {pass !== null ? ` · pass ${pass}` : ''}
          {sheet.halfMarks ? ' · halves allowed' : ''}
        </span>
        <span className="w-full text-muted">
          Type marks, or AB (absent, counts 0), ML (medical) or EX (exempt). Enter moves down; a
          column pasted from Excel fills down.
        </span>
      </div>
      <FlowBar sheet={sheet} dirty={dirty} />
      {!sheet.open ? (
        <p role="status" className="rounded-[10px] border border-border px-4 py-3 text-sm">
          Marks open on {formatDate(sheet.sheet.date)}, the day of the paper.
        </p>
      ) : null}
      {!sheet.rows.length ? (
        <EmptyState icon={<ClipboardList />} title="No students in this section">
          Students enrolled in {sheet.sheet.classLabel} {sheet.sheet.sectionName} show up here.
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-[10px] border border-border">
          <table className="w-full min-w-[28rem] text-sm">
            <thead className="bg-surface-2 text-left text-muted">
              <tr>
                <th scope="col" className="w-16 px-3 py-2 font-medium">
                  Roll
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Student
                </th>
                <th scope="col" className="w-32 px-3 py-2 font-medium">
                  Marks
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  <span className="sr-only">Note</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((r) => {
                const i = editable.findIndex((x) => x.studentId === r.studentId);
                const text = texts[r.studentId] ?? '';
                const p = parse(text);
                const err = errors[r.studentId] ?? (p.ok ? undefined : p.message);
                return (
                  <tr key={r.studentId} className="border-t border-border align-middle">
                    <td className="px-3 py-1.5 tabular-nums text-muted">{r.rollNo ?? '—'}</td>
                    <th scope="row" className="px-3 py-1.5 text-left font-normal">
                      <span className="font-medium">{r.name}</span>
                      <span className="block text-[0.857rem] text-muted">{r.admissionNo}</span>
                    </th>
                    <td className="px-2 py-1.5">
                      {r.inSection && !readOnly ? (
                        <Input
                          ref={(el) => {
                            inputs.current[i] = el;
                          }}
                          inputMode="decimal"
                          autoComplete="off"
                          aria-label={`${r.name}: marks out of ${maxMarks}`}
                          aria-invalid={Boolean(err) || undefined}
                          aria-describedby={err ? `err-${r.studentId}` : undefined}
                          className="h-9 w-24 text-right tabular-nums uppercase"
                          value={text}
                          onChange={(e) => set(r.studentId, e.target.value)}
                          onKeyDown={onKey(i)}
                          onPaste={onPaste(i)}
                        />
                      ) : (
                        <span className="tabular-nums">{text || '—'}</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      {err ? (
                        <span
                          id={`err-${r.studentId}`}
                          role="alert"
                          className="text-[0.857rem] text-danger"
                        >
                          {err}
                        </span>
                      ) : !r.inSection ? (
                        <Badge>Left section</Badge>
                      ) : p.ok && p.value.code ? (
                        <Badge tone={p.value.code === 'AB' ? 'danger' : 'neutral'}>
                          {MARK_CODE_LABEL[p.value.code]}
                        </Badge>
                      ) : p.ok && belowPass(p.value, pass) ? (
                        <Badge tone="warning">Below pass</Badge>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!readOnly && editable.length ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <p className="mr-auto text-sm text-muted">
            {filled} of {editable.length} entered
          </p>
          {formError ? (
            <p role="alert" className="text-sm text-danger">
              {formError}
            </p>
          ) : dirty ? (
            <p className="text-sm text-muted">
              {changedIds.length} unsaved {changedIds.length === 1 ? 'change' : 'changes'}
            </p>
          ) : null}
          <Button variant="primary" loading={save.isPending} disabled={!dirty} onClick={submit}>
            <Save /> Save marks
          </Button>
        </div>
      ) : null}
    </section>
  );
}

const belowPass = (m: MarkCell, pass: number | null) =>
  pass !== null && m.marks !== null && m.marks < pass;

const STATUS_TONE: Record<SheetStatus, 'neutral' | 'info' | 'brand' | 'success'> = {
  draft: 'neutral',
  submitted: 'info',
  checked: 'brand',
  locked: 'success',
};
const ACTION: Record<SheetAction, { label: string; icon: typeof Send; done: string }> = {
  submit: { label: 'Submit to class teacher', icon: Send, done: 'Marks submitted' },
  check: { label: 'Mark as checked', icon: Check, done: 'Marks checked' },
  return: { label: 'Send back', icon: Undo2, done: 'Marks sent back' },
  lock: { label: 'Lock marks', icon: Lock, done: 'Marks locked' },
  unlock: { label: 'Unlock', icon: Unlock, done: 'Marks unlocked' },
};

/** Where the sheet is in submit → check → lock, and what the user can do next (slice 3). */
function FlowBar({ sheet, dirty }: { sheet: MarkSheet; dirty: boolean }) {
  const { paperId, sectionId, status } = sheet.sheet;
  const act = useSheetAction(paperId, sectionId);
  const [asking, setAsking] = useState<'return' | 'unlock' | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);

  const run = (action: SheetAction, why?: string) =>
    act.mutate(
      { action, reason: why },
      {
        onSuccess: () => {
          toast.success(ACTION[action].done);
          setAsking(null);
          setReason('');
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          if (fe.reason) setReasonError(fe.reason);
          else toast.error(err.message);
        },
      },
    );
  const stamps = (
    [
      ['Submitted', sheet.submitted],
      ['Checked', sheet.checked],
      ['Locked', sheet.locked],
    ] as const
  ).filter(([, s]) => s);

  return (
    <div className="flex flex-col gap-2 rounded-[10px] border border-border px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Badge tone={STATUS_TONE[status]}>{SHEET_STATUS_LABEL[status]}</Badge>
        <p className="text-sm text-muted">
          {stamps.length
            ? stamps.map(([k, s]) => `${k} by ${s!.by}, ${formatIst(s!.at)}`).join(' · ')
            : 'Enter every student, then submit to the class teacher.'}
        </p>
        <div className="ml-auto flex flex-wrap gap-2">
          {sheet.actions.map((a) => {
            const Icon = ACTION[a].icon;
            const needsReason = a === 'return' || a === 'unlock';
            return (
              <Button
                key={a}
                size="sm"
                variant={needsReason ? 'outline' : 'primary'}
                disabled={act.isPending || (a === 'submit' && dirty)}
                title={a === 'submit' && dirty ? 'Save the marks first' : undefined}
                onClick={() => {
                  setReasonError(null);
                  if (needsReason) setAsking(a);
                  else run(a);
                }}
              >
                <Icon /> {ACTION[a].label}
              </Button>
            );
          })}
        </div>
      </div>
      {status === 'draft' && sheet.note ? (
        <p role="status" className="text-sm">
          <span className="font-medium text-warning">Sent back:</span> {sheet.note}
        </p>
      ) : null}

      <Dialog open={asking !== null} onOpenChange={(o) => (o ? undefined : setAsking(null))}>
        <DialogContent
          title={asking === 'unlock' ? 'Unlock these marks' : 'Send these marks back'}
          description={`${sheet.sheet.subject.name} · ${sheet.sheet.classLabel} ${sheet.sheet.sectionName}. They go back to draft so the subject teacher can fix them; the reason is shown to them.`}
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim().length < 3) {
                setReasonError('Say what needs fixing');
                return;
              }
              run(asking!, reason.trim());
            }}
          >
            <Field label="Reason" error={reasonError ?? undefined}>
              {(p) => (
                <textarea
                  {...p}
                  rows={3}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className={`${inputClass} min-h-20 py-2`}
                />
              )}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAsking(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={act.isPending}>
                {asking ? ACTION[asking].label : null}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
