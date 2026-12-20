import { FileText, MessageSquareText, Palette, Printer } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { EXAMS_PERMISSIONS, REMARK_MAX, type CoschSheet, type ResultSheet } from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  Skeleton,
  cn,
  inputClass,
  toast,
} from '@usms/ui';
import { useCan } from '../../lib/bootstrap';
import { openPdf } from '../../lib/documents';
import { useCoschSheet, useRemarks, useSaveCoschSheet, useSaveRemarks } from './api';
import { fieldErrors } from './errors';

export const cardUrl = (resultId: string, sectionId: string, studentId?: string) =>
  `/exams/results/${resultId}/sections/${sectionId}/report-cards.pdf${studentId ? `?studentId=${studentId}` : ''}`;

/** Opens a card PDF, telling the user if it can't. */
export const printCards = (path: string) =>
  void openPdf(path).catch((e: Error) =>
    toast.error('Report card not opened', { description: e.message }),
  );

/**
 * Report cards for the section on the result sheet (exams slices 7–8): class teacher remarks and
 * co-scholastic grades while
 * the class isn't published, then one PDF of every card (a page each).
 */
export default function ReportCardsBar({ sheet }: { sheet: ResultSheet }) {
  const canPrint = useCan(EXAMS_PERMISSIONS.reportCardPrint);
  const canWrite = useCan(EXAMS_PERMISSIONS.remarksWrite);
  const section = sheet.section;
  const published = sheet.publication?.status === 'published';
  const q = useRemarks(sheet.result.id, section?.id, canPrint || canWrite);
  const [editing, setEditing] = useState(false);
  const cosch = useCoschSheet(sheet.result.id, section?.id, canPrint || canWrite);
  const [grading, setGrading] = useState(false);
  if (!section || (!canPrint && !canWrite)) return null;
  // Own-class staff of another section: the server says no; show nothing.
  if (q.isError) return null;
  if (q.isPending) return <Skeleton className="h-20 w-full rounded-[10px]" />;
  const r = q.data;
  const written = r.rows.filter((x) => x.remark).length;
  const c = cosch.data?.areas.length ? cosch.data : null;
  const graded = c ? c.rows.filter((x) => c.areas.every((a) => x.grades[a.id])).length : 0;

  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          <FileText className="size-4 text-muted" aria-hidden /> Report cards
          {r.shown ? (
            <Badge tone={written === r.rows.length ? 'success' : 'outline'}>
              Remarks {written} of {r.rows.length}
            </Badge>
          ) : null}
          {c ? (
            <Badge tone={graded === c.rows.length ? 'success' : 'outline'}>
              Co-scholastic {graded} of {c.rows.length}
            </Badge>
          ) : null}
        </p>
        <p className="text-sm text-muted">
          {published
            ? 'Print every card of the section as one PDF, or one student’s from the table.'
            : 'Cards print once the result is published for the class.'}
          {r.shown && !published && r.canWrite ? ' Write remarks before publishing.' : ''}
          {r.shown && published ? ' Remarks are fixed while it is published.' : ''}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {c && (c.canWrite || graded) ? (
          <Button variant="outline" onClick={() => setGrading(true)}>
            <Palette /> {c.canWrite ? 'Grade co-scholastic' : 'Co-scholastic'}
          </Button>
        ) : null}
        {r.shown && (r.canWrite || written) ? (
          <Button variant="outline" onClick={() => setEditing(true)}>
            <MessageSquareText /> {r.canWrite ? 'Write remarks' : 'Remarks'}
          </Button>
        ) : null}
        {canPrint && published ? (
          <Button
            variant="primary"
            onClick={() => printCards(cardUrl(sheet.result.id, section.id))}
          >
            <Printer /> Print all cards
          </Button>
        ) : null}
      </div>
      {editing ? (
        <RemarksDialog
          resultId={sheet.result.id}
          title={`${sheet.result.name} · ${section.classLabel} ${section.sectionName}`}
          rows={r.rows}
          sectionId={section.id}
          readOnly={!r.canWrite}
          onClose={() => setEditing(false)}
        />
      ) : null}
      {grading && c ? (
        <CoschDialog
          resultId={sheet.result.id}
          title={`${sheet.result.name} · ${section.classLabel} ${section.sectionName}`}
          sheet={c}
          onClose={() => setGrading(false)}
        />
      ) : null}
    </Card>
  );
}

/** Class teacher grades each student in each of the class's areas, from the area's own grades. */
function CoschDialog({
  resultId,
  title,
  sheet,
  onClose,
}: {
  resultId: string;
  title: string;
  sheet: CoschSheet;
  onClose: () => void;
}) {
  const save = useSaveCoschSheet(resultId, sheet.section.id);
  const readOnly = !sheet.canWrite;
  const key = (s: string, a: string) => `${s}:${a}`;
  const [val, setVal] = useState<Record<string, string>>({});
  useEffect(() => {
    setVal(
      Object.fromEntries(
        sheet.rows.flatMap((r) =>
          sheet.areas.map((a) => [key(r.studentId, a.id), r.grades[a.id] ?? '']),
        ),
      ),
    );
    // Only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const grades = sheet.rows.flatMap((r) =>
      sheet.areas
        .filter((a) => (val[key(r.studentId, a.id)] ?? '') !== (r.grades[a.id] ?? ''))
        .map((a) => ({
          studentId: r.studentId,
          areaId: a.id,
          grade: val[key(r.studentId, a.id)] || null,
        })),
    );
    if (!grades.length) return onClose();
    save.mutate(
      { grades },
      {
        onSuccess: () => {
          toast.success(`Co-scholastic grades saved (${grades.length})`);
          onClose();
        },
        onError: (err) => toast.error('Not saved', { description: err.message }),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title="Co-scholastic grades"
        description={`${title}. Printed on each student's report card. Each area has its own grades.`}
        className="max-w-3xl"
      >
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface-1">
                <tr className="text-left text-muted">
                  <th scope="col" className="p-2 font-medium">
                    Student
                  </th>
                  {sheet.areas.map((a) => (
                    <th key={a.id} scope="col" className="p-2 font-medium">
                      {a.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sheet.rows.map((r) => (
                  <tr key={r.studentId} className="border-t border-border">
                    <th scope="row" className="p-2 text-left font-medium">
                      <span className="mr-2 text-muted tabular-nums">{r.rollNo ?? '—'}</span>
                      {r.name}
                    </th>
                    {sheet.areas.map((a) => {
                      const k = key(r.studentId, a.id);
                      return (
                        <td key={a.id} className="p-2">
                          <select
                            aria-label={`${a.name}: ${r.name}`}
                            disabled={readOnly}
                            value={val[k] ?? ''}
                            onChange={(e) => setVal((v) => ({ ...v, [k]: e.target.value }))}
                            className={cn(inputClass, 'h-9 w-24')}
                          >
                            <option value="">—</option>
                            {a.grades.map((g) => (
                              <option key={g.grade} value={g.grade}>
                                {g.meaning ? `${g.grade} · ${g.meaning}` : g.grade}
                              </option>
                            ))}
                          </select>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {readOnly ? 'Close' : 'Cancel'}
            </Button>
            {!readOnly ? (
              <Button type="submit" variant="primary" loading={save.isPending}>
                Save grades
              </Button>
            ) : null}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemarksDialog({
  resultId,
  sectionId,
  title,
  rows,
  readOnly,
  onClose,
}: {
  resultId: string;
  sectionId: string;
  title: string;
  rows: Array<{ studentId: string; name: string; rollNo: number | null; remark: string | null }>;
  readOnly: boolean;
  onClose: () => void;
}) {
  const save = useSaveRemarks(resultId, sectionId);
  const [text, setText] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  useEffect(() => {
    setText(Object.fromEntries(rows.map((r) => [r.studentId, r.remark ?? ''])));
    // Only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const changed = rows.filter((r) => (text[r.studentId] ?? '').trim() !== (r.remark ?? ''));
    if (!changed.length) return onClose();
    save.mutate(
      {
        remarks: changed.map((r) => ({ studentId: r.studentId, remark: text[r.studentId] ?? '' })),
      },
      {
        onSuccess: () => {
          toast.success(`Remarks saved (${changed.length})`);
          onClose();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          const byRow: Record<number, string> = {};
          for (const [path, msg] of Object.entries(fe)) {
            const m = /^remarks\.(\d+)/.exec(path);
            const row = m ? changed[Number(m[1])] : undefined;
            if (row) byRow[rows.indexOf(row)] = msg;
          }
          if (Object.keys(byRow).length) setErrors(byRow);
          else toast.error(err.message);
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title="Class teacher's remarks"
        description={`${title}. Printed on each student's report card. Up to ${REMARK_MAX} characters; leave blank for none.`}
        className="max-w-2xl"
      >
        <form onSubmit={submit} className="flex flex-col gap-4">
          <ol className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto pr-1">
            {rows.map((r, i) => {
              const v = text[r.studentId] ?? '';
              const id = `remark-${r.studentId}`;
              return (
                <li key={r.studentId} className="flex flex-col gap-1">
                  <label htmlFor={id} className="flex items-baseline gap-2 text-sm">
                    <span className="w-6 text-right text-muted tabular-nums">
                      {r.rollNo ?? '—'}
                    </span>
                    <span className="font-medium">{r.name}</span>
                  </label>
                  <textarea
                    id={id}
                    rows={2}
                    readOnly={readOnly}
                    maxLength={REMARK_MAX}
                    value={v}
                    aria-invalid={errors[i] ? true : undefined}
                    aria-describedby={errors[i] ? `${id}-err` : `${id}-count`}
                    onChange={(e) => setText((t) => ({ ...t, [r.studentId]: e.target.value }))}
                    className={cn(inputClass, 'h-auto min-h-16 py-2')}
                  />
                  <span
                    id={errors[i] ? `${id}-err` : `${id}-count`}
                    className={cn('text-right text-xs', errors[i] ? 'text-danger' : 'text-muted')}
                  >
                    {errors[i] ?? `${v.length} / ${REMARK_MAX}`}
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {readOnly ? 'Close' : 'Cancel'}
            </Button>
            {!readOnly ? (
              <Button type="submit" variant="primary" loading={save.isPending}>
                Save remarks
              </Button>
            ) : null}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
