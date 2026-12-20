import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { ArrowLeft, EyeOff, FileText, Lock, Send, Trophy } from 'lucide-react';
import { useState } from 'react';
import {
  EXAMS_PERMISSIONS,
  RESULT_OUTCOME_LABEL,
  type ResultCell,
  type ResultOutcome,
  type ResultSheet,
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
  Skeleton,
  cn,
  inputClass,
  toast,
  Select,
  FormActions,
  TableScroll,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import { formatIst } from '../../../lib/format';
import { usePublishResult, useResultSheet } from '../api';
import { fieldErrors } from '../errors';
import ReportCardsBar, { cardUrl, printCards } from '../ReportCardsBar';
import { partText } from './ResultsPage';

const LIST: string = '/exams/results';
const HERE: string = '/exams/results/$resultId';

const OUTCOME_TONE: Record<ResultOutcome, 'success' | 'warning' | 'danger' | 'neutral'> = {
  pass: 'success',
  compartment: 'warning',
  fail: 'danger',
  pending: 'neutral',
};
const pct = (n: number) => `${n.toFixed(2).replace(/\.?0+$/, '')} %`;

/**
 * Result sheet (exams slice 5): one section's result worked out from the marks now, with subject
 * %, grades and pass / compartment / fail. Provisional until every mark sheet in it is locked.
 */
export default function ResultSheetPage() {
  const { resultId } = useParams({ strict: false }) as { resultId?: string };
  const search = useSearch({ strict: false }) as { section?: string };
  const navigate = useNavigate();
  const q = useResultSheet(resultId, search.section);
  const d = q.data;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link to={LIST}>
            <ArrowLeft /> Results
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
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="text-[2rem] font-semibold">{q.data.result.name}</h1>
              <p className="text-sm text-muted">{q.data.result.parts.map(partText).join(' + ')}</p>
            </div>
            {q.data.sections.length ? (
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-muted">Section</span>
                <Select
                  value={q.data.section?.id ?? ''}
                  onChange={(e) =>
                    void navigate({
                      to: HERE,
                      params: { resultId: resultId! } as never,
                      search: { section: e.target.value } as never,
                      replace: true,
                    })
                  }
                  className="h-9 min-w-48"
                >
                  {q.data.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.classLabel} {s.sectionName}
                    </option>
                  ))}
                </Select>
              </label>
            ) : null}
          </header>
          {!d?.section ? (
            <EmptyState icon={<Trophy />} title="No sections to show">
              {q.data.sections.length === 0 && q.data.result.parts.length
                ? 'Either no class has a date sheet in these exams yet, or you are not class teacher of one that has.'
                : null}
            </EmptyState>
          ) : (
            <Sheet sheet={d} />
          )}
        </>
      )}
    </div>
  );
}

function Sheet({ sheet }: { sheet: ResultSheet }) {
  const { sheets, rules, rows, subjects } = sheet;
  const final = sheets.total > 0 && sheets.locked === sheets.total;
  const counts = new Map<ResultOutcome, number>();
  for (const r of rows) if (r.outcome) counts.set(r.outcome, (counts.get(r.outcome) ?? 0) + 1);
  const canPrint = useCan(EXAMS_PERMISSIONS.reportCardPrint);
  const printable = canPrint && sheet.publication?.status === 'published' && sheet.section;

  return (
    <div className="flex flex-col gap-4">
      <Card
        className={cn(
          'flex flex-wrap items-center justify-between gap-3 p-4',
          final ? 'border-success/30' : 'border-warning/30',
        )}
      >
        <div className="flex flex-col gap-1">
          <p className="flex items-center gap-2 font-medium">
            {final ? (
              <>
                <Lock className="size-4 text-success" aria-hidden /> Every mark sheet is locked
              </>
            ) : (
              <>
                <Badge tone="warning">Provisional</Badge> {sheets.locked} of {sheets.total} mark
                sheets locked; figures change while marks do
              </>
            )}
          </p>
          <p className="text-sm text-muted">
            {sheet.scale ? `Grades: ${sheet.scale.name}. ` : 'No grade scale yet (see Grading). '}
            Pass: every subject at its pass marks and {rules.overallPassPercent} % overall;
            {rules.compartmentMaxPapers
              ? ` up to ${rules.compartmentMaxPapers} failed ${rules.compartmentMaxPapers === 1 ? 'subject is' : 'subjects are'} compartment.`
              : ' no compartment.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5" aria-label="Summary">
          {(['pass', 'compartment', 'fail', 'pending'] as const).map((o) =>
            counts.get(o) ? (
              <Badge key={o} tone={OUTCOME_TONE[o]}>
                {RESULT_OUTCOME_LABEL[o]} {counts.get(o)}
              </Badge>
            ) : null,
          )}
        </div>
      </Card>

      {sheet.publication ? <PublishBar sheet={sheet} /> : null}
      <ReportCardsBar sheet={sheet} />

      {!rows.length ? (
        <EmptyState icon={<Trophy />} title="No students in this section" />
      ) : (
        <TableScroll className="rounded-[10px] border border-border">
          <table className="w-full min-w-max text-sm">
            <caption className="sr-only">
              {sheet.result.name}: {sheet.section!.classLabel} {sheet.section!.sectionName}
            </caption>
            <thead className="bg-surface-2 text-left text-muted">
              <tr>
                <th scope="col" className="sticky left-0 bg-surface-2 px-3 py-2 font-medium">
                  Student
                </th>
                {subjects.map((s) => (
                  <th key={s.id} scope="col" className="px-3 py-2 text-right font-medium">
                    <abbr title={s.name} className="no-underline">
                      {s.code}
                    </abbr>
                  </th>
                ))}
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  Overall
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Result
                </th>
                {printable ? (
                  <th scope="col" className="px-3 py-2 font-medium">
                    <span className="sr-only">Report card</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.studentId} className="border-t border-border">
                  <th
                    scope="row"
                    className="sticky left-0 bg-surface-1 px-3 py-2 text-left font-normal"
                  >
                    <span className="flex items-baseline gap-2">
                      <span className="w-6 text-right text-muted tabular-nums">
                        {r.rollNo ?? '—'}
                      </span>
                      <span className="font-medium">{r.name}</span>
                    </span>
                  </th>
                  {r.cells.map((c) => (
                    <td key={c.subjectId} className="px-3 py-2 text-right tabular-nums">
                      <CellView cell={c} single={sheet.singleExam} />
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right tabular-nums">
                    {r.percent === null ? (
                      <span className="text-muted">—</span>
                    ) : (
                      <span className="flex flex-col items-end">
                        <span className="font-medium">{pct(r.percent)}</span>
                        {r.grade ? <span className="text-xs text-muted">{r.grade}</span> : null}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {r.outcome ? (
                      <Badge tone={OUTCOME_TONE[r.outcome]}>
                        {RESULT_OUTCOME_LABEL[r.outcome]}
                        {r.outcome === 'compartment' ? ` (${r.failedSubjects})` : ''}
                      </Badge>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  {printable ? (
                    <td className="px-2 py-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Report card of ${r.name}`}
                        title="Report card (PDF)"
                        onClick={() =>
                          printCards(cardUrl(sheet.result.id, sheet.section!.id, r.studentId))
                        }
                      >
                        <FileText />
                      </Button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </div>
  );
}

function CellView({ cell: c, single }: { cell: ResultCell; single: boolean }) {
  if (c.pending) return <span className="text-warning">Missing</span>;
  if (c.percent === null)
    return c.code ? <Badge tone="neutral">{c.code}</Badge> : <span className="text-muted">—</span>;
  const main = single ? (c.code === 'AB' ? 'AB' : `${c.marks} / ${c.maxMarks}`) : pct(c.percent);
  return (
    <span
      className={cn('flex flex-col items-end', c.failed && 'text-danger')}
      title={
        c.passPercent !== null
          ? `${pct(c.percent)} (pass ${pct(c.passPercent)})${c.failed ? ': below pass' : ''}`
          : pct(c.percent)
      }
    >
      <span className={cn(c.failed && 'font-medium')}>
        {main}
        {c.failed ? <span className="sr-only"> below pass</span> : null}
      </span>
      {c.grade ? <span className="text-xs text-muted">{c.grade}</span> : null}
    </span>
  );
}

/** Slice 6: is the result out for this class; publish / unpublish (principal). */
function PublishBar({ sheet }: { sheet: ResultSheet }) {
  const pub = sheet.publication!;
  const classId = sheet.sections.find((s) => s.id === sheet.section?.id)?.classId ?? '';
  const classLabel = sheet.section?.classLabel ?? '';
  const act = usePublishResult(sheet.result.id, classId);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const open = pub.classSheets.total - pub.classSheets.locked;

  const publish = () =>
    act.mutate(
      { action: 'publish' },
      {
        onSuccess: () => toast.success(`${sheet.result.name} published for ${classLabel}`),
        onError: (err) => toast.error(err.message),
      },
    );
  const unpublish = (why: string) =>
    act.mutate(
      { action: 'unpublish', reason: why },
      {
        onSuccess: () => {
          toast.success(`${sheet.result.name} unpublished for ${classLabel}`);
          setAsking(false);
          setReason('');
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          if (fe.reason) setReasonError(fe.reason);
          else toast.error(err.message);
        },
      },
    );

  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="flex flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {pub.status === 'published' ? (
            <>
              <Badge tone="success">Published</Badge> for {classLabel}
            </>
          ) : (
            <>
              <Badge tone="outline">Not published</Badge> for {classLabel}
            </>
          )}
        </p>
        <p className="text-sm text-muted">
          {pub.published
            ? `By ${pub.published.by} on ${formatIst(pub.published.at)}. Marks stay locked until it is unpublished.`
            : open > 0
              ? `${open} of ${pub.classSheets.total} mark sheets of ${classLabel} still to lock before it can be published.`
              : pub.classSheets.total
                ? 'Every mark sheet of the class is locked: ready to publish.'
                : 'No mark sheets yet.'}
          {pub.status === 'unpublished' && pub.note ? ` Last unpublished: ${pub.note}` : ''}
        </p>
      </div>
      <div className="flex gap-2">
        {pub.canPublish ? (
          <Button variant="primary" loading={act.isPending} onClick={publish}>
            <Send /> {pub.status === 'unpublished' ? 'Publish again' : 'Publish'}
          </Button>
        ) : null}
        {pub.canUnpublish ? (
          <Button variant="outline" onClick={() => setAsking(true)}>
            <EyeOff /> Unpublish
          </Button>
        ) : null}
      </div>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent
          title="Unpublish this result"
          description={`${sheet.result.name} · ${classLabel}. Parents stop seeing it; the marks can then be unlocked and fixed. Publish again when they are locked.`}
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim().length < 3) {
                setReasonError('Say why (at least 3 characters)');
                return;
              }
              setReasonError(null);
              unpublish(reason.trim());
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
                  className={cn(inputClass, 'min-h-20 py-2')}
                />
              )}
            </Field>
            <FormActions>
              <Button type="button" variant="ghost" onClick={() => setAsking(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={act.isPending}>
                Unpublish
              </Button>
            </FormActions>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
