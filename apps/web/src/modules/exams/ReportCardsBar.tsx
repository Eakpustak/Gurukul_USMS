import { FileText, MessageSquareText, Printer } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { EXAMS_PERMISSIONS, REMARK_MAX, type ResultSheet } from '@usms/shared';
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
import { openPdf, useRemarks, useSaveRemarks } from './api';
import { fieldErrors } from './errors';

export const cardUrl = (resultId: string, sectionId: string, studentId?: string) =>
  `/exams/results/${resultId}/sections/${sectionId}/report-cards.pdf${studentId ? `?studentId=${studentId}` : ''}`;

/** Opens a card PDF, telling the user if it can't. */
export const printCards = (path: string) =>
  void openPdf(path).catch((e: Error) =>
    toast.error('Report card not opened', { description: e.message }),
  );

/**
 * Report cards for the section on the result sheet (exams slice 7): class teacher remarks while
 * the class isn't published, then one PDF of every card (a page each).
 */
export default function ReportCardsBar({ sheet }: { sheet: ResultSheet }) {
  const canPrint = useCan(EXAMS_PERMISSIONS.reportCardPrint);
  const canWrite = useCan(EXAMS_PERMISSIONS.remarksWrite);
  const section = sheet.section;
  const published = sheet.publication?.status === 'published';
  const q = useRemarks(sheet.result.id, section?.id, canPrint || canWrite);
  const [editing, setEditing] = useState(false);
  if (!section || (!canPrint && !canWrite)) return null;
  // Own-class staff of another section: the server says no; show nothing.
  if (q.isError) return null;
  if (q.isPending) return <Skeleton className="h-20 w-full rounded-[10px]" />;
  const r = q.data;
  const written = r.rows.filter((x) => x.remark).length;

  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-2 font-medium">
          <FileText className="size-4 text-muted" aria-hidden /> Report cards
          {r.shown ? (
            <Badge tone={written === r.rows.length ? 'success' : 'outline'}>
              Remarks {written} of {r.rows.length}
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
    </Card>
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
