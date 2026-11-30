import { Link } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, CheckCircle2, Info } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  PROMOTION_ACTION_LABEL,
  PROMOTION_ACTIONS,
  type PromotionAction,
  type PromotionPreview,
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
  inputClass,
  Skeleton,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useClassOptions, usePromote, usePromotionPreview, useYears } from '../api';

const LIST: string = '/students';
const CLASSES: string = '/classes';
const SETTINGS: string = '/settings';

interface RowPlan {
  include: boolean;
  action: PromotionAction;
  classId: string;
  sectionId: string;
}

const needsSection = (a: PromotionAction) => a === 'promote' || a === 'detain';

export default function PromotePage() {
  const years = useYears();
  const current = useClassOptions();
  const [toYearId, setToYearId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [classId, setClassId] = useState('');

  const thisYear = years.data?.data.find((y) => y.isCurrent);
  const later = useMemo(
    () =>
      (years.data?.data ?? [])
        .filter((y) => thisYear && y.startDate > thisYear.startDate)
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [years.data, thisYear],
  );
  useEffect(() => {
    if (!toYearId && later[0]) setToYearId(later[0].id);
  }, [later, toYearId]);

  const cls = current.data?.data.find((c) => c.id === classId);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link
          to={LIST}
          className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"
        >
          <ArrowLeft className="size-4" /> Students
        </Link>
        <div className="flex max-w-2xl flex-col gap-1">
          <h1 className="text-[2rem] font-semibold">Promote students</h1>
          <p className="text-muted">
            Move one section at a time into next year: promote, keep back, or close out students who
            left or finished school. This year's records stay as they are.
          </p>
        </div>
      </div>

      {years.isLoading || current.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : !thisYear ? (
        <Card>
          <EmptyState
            title="Set the current academic year first"
            action={
              <Button asChild variant="primary">
                <Link to={SETTINGS}>Open settings</Link>
              </Button>
            }
          />
        </Card>
      ) : later.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Info />}
            title="Add next year first"
            action={
              <Button asChild variant="primary">
                <Link to={SETTINGS}>Add next year in Settings</Link>
              </Button>
            }
          >
            Promotion moves students from {thisYear.label} into a later academic year. Add it in
            Settings (don't make it current yet), then copy your classes into it.
          </EmptyState>
        </Card>
      ) : (
        <>
          <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-end">
            <label className="flex flex-col gap-1.5 text-[0.929rem] font-medium">
              From {thisYear.label}
              <span className="flex gap-2">
                <select
                  aria-label="Class"
                  value={classId}
                  onChange={(e) => {
                    setClassId(e.target.value);
                    const c = current.data?.data.find((x) => x.id === e.target.value);
                    setSectionId(c?.sections.length === 1 ? c.sections[0]!.id : '');
                  }}
                  className={cn(inputClass, 'w-48 font-normal')}
                >
                  <option value="">Choose class…</option>
                  {current.data?.data.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Section"
                  value={sectionId}
                  disabled={!cls}
                  onChange={(e) => setSectionId(e.target.value)}
                  className={cn(inputClass, 'w-28 font-normal')}
                >
                  <option value="">Section…</option>
                  {cls?.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <ArrowRight className="mb-2.5 hidden size-4 text-muted sm:block" aria-hidden />
            <label className="flex flex-col gap-1.5 text-[0.929rem] font-medium">
              Into
              <select
                value={toYearId}
                onChange={(e) => setToYearId(e.target.value)}
                className={cn(inputClass, 'w-36 font-normal')}
              >
                {later.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label}
                  </option>
                ))}
              </select>
            </label>
          </Card>
          {sectionId && toYearId ? (
            <Plan key={`${sectionId}:${toYearId}`} sectionId={sectionId} toYearId={toYearId} />
          ) : (
            <p className="text-sm text-muted">Choose a class and section to see its students.</p>
          )}
        </>
      )}
    </div>
  );
}

function Plan({ sectionId, toYearId }: { sectionId: string; toYearId: string }) {
  const q = usePromotionPreview(sectionId, toYearId);
  const promote = usePromote();
  const [plan, setPlan] = useState<Record<string, RowPlan>>({});
  const [renumber, setRenumber] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = q.data;

  // Start from the server's suggestions.
  useEffect(() => {
    if (!p) return;
    const classOf = (sid: string | null) =>
      p.targets.find((t) => t.sections.some((s) => s.id === sid))?.classId ?? p.nextClassId ?? '';
    setPlan(
      Object.fromEntries(
        p.students.map((s) => [
          s.studentId,
          {
            include: !s.alreadyIn,
            action: s.suggestion.action,
            classId: s.suggestion.action === 'graduate' ? '' : classOf(s.suggestion.sectionId),
            sectionId: s.suggestion.sectionId ?? '',
          },
        ]),
      ),
    );
  }, [p]);

  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error || !p) {
    return (
      <ErrorState
        detail={q.error?.message ?? 'Could not load the section.'}
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  }
  if (p.targets.length === 0) {
    return (
      <Card>
        <EmptyState
          title={`${p.to.yearLabel} has no classes yet`}
          action={
            <Button asChild variant="primary">
              <Link to={CLASSES}>Copy classes on the Classes page</Link>
            </Button>
          }
        >
          Copy this year's classes and sections into {p.to.yearLabel} first.
        </EmptyState>
      </Card>
    );
  }
  if (p.students.length === 0) {
    return (
      <p className="text-sm text-muted">
        {p.from.classLabel}-{p.from.sectionName} has no active students.
      </p>
    );
  }

  const done = p.students.every((s) => s.alreadyIn);
  const set = (id: string, patch: Partial<RowPlan>) =>
    setPlan((cur) => ({ ...cur, [id]: { ...cur[id]!, ...patch } }));
  const chosen = p.students.filter((s) => plan[s.studentId]?.include && !s.alreadyIn);
  const missing = chosen.filter(
    (s) => needsSection(plan[s.studentId]!.action) && !plan[s.studentId]!.sectionId,
  );
  const counts = PROMOTION_ACTIONS.map(
    (a) => [a, chosen.filter((s) => plan[s.studentId]?.action === a).length] as const,
  ).filter(([, n]) => n > 0);

  const applyAll = (action: PromotionAction, classId: string, secName?: string) =>
    setPlan((cur) => {
      const next = { ...cur };
      const target = p.targets.find((t) => t.classId === classId);
      const sec =
        target?.sections.find((s) => s.name === secName) ??
        (target?.sections.length === 1 ? target.sections[0] : undefined);
      for (const s of p.students) {
        if (s.alreadyIn || !next[s.studentId]?.include) continue;
        next[s.studentId] = {
          ...next[s.studentId]!,
          action,
          classId: needsSection(action) ? classId : '',
          sectionId: needsSection(action) ? (sec?.id ?? '') : '',
        };
      }
      return next;
    });

  const submit = () => {
    setError(null);
    promote.mutate(
      {
        fromYearId: p.from.yearId,
        toYearId: p.to.yearId,
        renumber,
        items: chosen.map((s) => ({
          studentId: s.studentId,
          action: plan[s.studentId]!.action,
          sectionId: needsSection(plan[s.studentId]!.action) ? plan[s.studentId]!.sectionId : null,
        })),
      },
      {
        onSuccess: (r) => {
          setConfirm(false);
          toast.success(`${p.from.classLabel}-${p.from.sectionName} moved to ${p.to.yearLabel}`, {
            description: [
              r.promoted && `${r.promoted} promoted`,
              r.detained && `${r.detained} repeating`,
              r.left && `${r.left} left`,
              r.graduated && `${r.graduated} graduated`,
            ]
              .filter(Boolean)
              .join(', '),
          });
        },
        onError: (err) => {
          setConfirm(false);
          setError(err.message);
        },
      },
    );
  };

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-4 text-sm">
        <span className="mr-1 font-medium">
          {p.from.classLabel}-{p.from.sectionName} → {p.to.yearLabel}
        </span>
        {!done && p.nextClassId ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => applyAll('promote', p.nextClassId!, p.from.sectionName)}
          >
            Promote all to {p.targets.find((t) => t.classId === p.nextClassId)?.label}
          </Button>
        ) : null}
        {p.nextClassId === null && p.students[0]?.suggestion.action !== 'graduate' ? (
          <span className="flex items-center gap-1.5 text-muted">
            <Info className="size-4" aria-hidden /> Choose each student's stream below.
          </span>
        ) : null}
        {!done && p.repeatClassId ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => applyAll('detain', p.repeatClassId!, p.from.sectionName)}
          >
            Everyone repeats
          </Button>
        ) : null}
        <label className="ml-auto flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={renumber}
            onChange={(e) => setRenumber(e.target.checked)}
            className="size-4 accent-[var(--brand)]"
          />
          Give roll numbers in name order
        </label>
      </div>

      {done ? (
        <p className="flex items-center gap-2 border-b border-border bg-success/5 p-4 text-sm">
          <CheckCircle2 className="size-4 text-success" aria-hidden /> Every student in this section
          is already placed in {p.to.yearLabel}. Pick the next section above.
        </p>
      ) : null}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Students and their next step</caption>
          <thead>
            <tr className="border-b border-border text-xs text-muted">
              <th className="h-9 w-10 px-4">
                <span className="sr-only">Include</span>
              </th>
              <th className="h-9 px-2 font-medium">Student</th>
              <th className="h-9 px-2 font-medium">Next step</th>
              <th className="h-9 px-2 font-medium">Class in {p.to.yearLabel}</th>
              <th className="h-9 px-2 font-medium">Section</th>
            </tr>
          </thead>
          <tbody>
            {p.students.map((s) => (
              <Row
                key={s.studentId}
                s={s}
                p={p}
                plan={plan[s.studentId]}
                onChange={(patch) => set(s.studentId, patch)}
              />
            ))}
          </tbody>
        </table>
      </div>

      {error ? (
        <p
          role="alert"
          className="mx-4 mt-3 rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
        >
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-3 border-t border-border p-4 sm:flex-row sm:items-center">
        <p className="text-sm text-muted sm:mr-auto" aria-live="polite">
          {missing.length
            ? `Choose a section for ${missing.length} ${missing.length === 1 ? 'student' : 'students'}.`
            : chosen.length
              ? counts.map(([a, n]) => `${n} ${PROMOTION_ACTION_LABEL[a].toLowerCase()}`).join(', ')
              : 'Nobody selected.'}
        </p>
        <Button
          variant="primary"
          disabled={!chosen.length || missing.length > 0}
          onClick={() => setConfirm(true)}
        >
          Move {chosen.length} {chosen.length === 1 ? 'student' : 'students'}
        </Button>
      </div>

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent
          title={`Move ${chosen.length} students into ${p.to.yearLabel}?`}
          description={`${counts.map(([a, n]) => `${n} ${PROMOTION_ACTION_LABEL[a].toLowerCase()}`).join(', ')}. Students marked left or graduated leave the active list. Their ${p.from.yearLabel} records are kept. When every section is done, make ${p.to.yearLabel} the current year in Settings.`}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirm(false)}>
                Cancel
              </Button>
              <Button variant="primary" loading={promote.isPending} onClick={submit}>
                Move students
              </Button>
            </>
          }
        />
      </Dialog>
    </Card>
  );
}

function Row({
  s,
  p,
  plan,
  onChange,
}: {
  s: PromotionPreview['students'][number];
  p: PromotionPreview;
  plan: RowPlan | undefined;
  onChange: (patch: Partial<RowPlan>) => void;
}) {
  if (!plan) return null;
  const target = p.targets.find((t) => t.classId === plan.classId);
  const classChoices =
    plan.action === 'detain' ? p.targets.filter((t) => t.classId === p.repeatClassId) : p.targets;
  const off = Boolean(s.alreadyIn) || !plan.include;
  return (
    <tr className={cn('border-b border-border/70 last:border-0', off && 'text-muted')}>
      <td className="px-4 py-2">
        <input
          type="checkbox"
          aria-label={`Include ${s.name}`}
          checked={plan.include && !s.alreadyIn}
          disabled={Boolean(s.alreadyIn)}
          onChange={(e) => onChange({ include: e.target.checked })}
          className="size-4 accent-[var(--brand)]"
        />
      </td>
      <td className="px-2 py-2">
        <span className="font-medium">{s.name}</span>{' '}
        <span className="font-mono text-xs text-muted">{s.admissionNo}</span>
        {s.rollNo ? <span className="text-xs text-muted">, roll {s.rollNo}</span> : null}
      </td>
      {s.alreadyIn ? (
        <td colSpan={3} className="px-2 py-2">
          <Badge tone="success">Already in {s.alreadyIn}</Badge>
        </td>
      ) : (
        <>
          <td className="px-2 py-2">
            <select
              aria-label={`Next step for ${s.name}`}
              value={plan.action}
              disabled={off}
              onChange={(e) => {
                const action = e.target.value as PromotionAction;
                onChange({
                  action,
                  classId:
                    action === 'detain'
                      ? (p.repeatClassId ?? '')
                      : action === 'promote'
                        ? (p.nextClassId ?? '')
                        : '',
                  sectionId: '',
                });
              }}
              className={cn(inputClass, 'h-9 w-40')}
            >
              {PROMOTION_ACTIONS.map((a) => (
                <option key={a} value={a} disabled={a === 'detain' && !p.repeatClassId}>
                  {PROMOTION_ACTION_LABEL[a]}
                </option>
              ))}
            </select>
          </td>
          <td className="px-2 py-2">
            {needsSection(plan.action) ? (
              <select
                aria-label={`Class for ${s.name}`}
                value={plan.classId}
                disabled={off}
                onChange={(e) => {
                  const t = p.targets.find((x) => x.classId === e.target.value);
                  const same =
                    t?.sections.find((x) => x.name === p.from.sectionName) ??
                    (t?.sections.length === 1 ? t.sections[0] : undefined);
                  onChange({ classId: e.target.value, sectionId: same?.id ?? '' });
                }}
                className={cn(
                  inputClass,
                  'h-9 w-48',
                  !plan.classId && plan.include && 'border-warning',
                )}
              >
                <option value="">Choose…</option>
                {classChoices.map((t) => (
                  <option key={t.classId} value={t.classId}>
                    {t.label}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-muted">—</span>
            )}
          </td>
          <td className="px-2 py-2">
            {needsSection(plan.action) ? (
              <select
                aria-label={`Section for ${s.name}`}
                value={plan.sectionId}
                disabled={off || !target}
                onChange={(e) => onChange({ sectionId: e.target.value })}
                className={cn(
                  inputClass,
                  'h-9 w-24',
                  target && !plan.sectionId && plan.include && 'border-warning',
                )}
              >
                <option value="">…</option>
                {target?.sections.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-muted">—</span>
            )}
          </td>
        </>
      )}
    </tr>
  );
}
