import { Gauge, Pencil, Plus, Star, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  GRADE_PRESETS,
  GradeScaleInputSchema,
  GradingRulesSchema,
  type GradeScale,
  type Grading,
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
  cn,
  inputClass,
  toast,
  FormActions,
  PageHeader,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import {
  useDeleteScale,
  useGrading,
  useSaveGradingRules,
  useSaveScale,
  useExamSettings,
  useSaveExamSettings,
} from '../api';
import { fieldErrors } from '../errors';
import { ExamsTabs } from '../ExamsTabs';
import CoschAreasCard from '../CoschAreasCard';
import HallTicketSettingsCard from '../HallTicketSettingsCard';
import ReportCardSettingsCard from '../ReportCardSettingsCard';

/**
 * Grading (exams slice 4, rules in exams.md §13 (5)–(6)): grade scales and the pass rule; what the
 * report card shows (slice 7).
 */
export default function GradingPage() {
  const q = useGrading();
  const [editing, setEditing] = useState<{ scale?: GradeScale; preset?: string } | null>(null);
  const d = q.data;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Grading"
        actions={
          d?.canManage && d.scales.length ? (
            <Button variant="primary" onClick={() => setEditing({})}>
              <Plus /> Add scale
            </Button>
          ) : null
        }
      >
        How marks turn into grades, and what a student needs to pass. Results use these rules.
      </PageHeader>
      <ExamsTabs />

      {q.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-28 w-full rounded-[10px]" />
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
          <Rules key={JSON.stringify(q.data.rules)} grading={q.data} />
          {q.data.canManage ? <HalfMarks /> : null}
          <ReportCardSettingsCard />
          <CoschAreasCard classNames={q.data.classNames} />
          <HallTicketSettingsCard />
          {!q.data.scales.length ? (
            <EmptyState icon={<Gauge />} title="No grade scales yet">
              <span className="flex flex-col items-center gap-3">
                Start from a ready-made scale and change it to fit your school.
                {q.data.canManage ? (
                  <span className="flex flex-wrap justify-center gap-2">
                    {GRADE_PRESETS.map((p) => (
                      <Button
                        key={p.key}
                        variant="outline"
                        size="sm"
                        onClick={() => setEditing({ preset: p.key })}
                      >
                        <Plus /> {p.name}
                      </Button>
                    ))}
                  </span>
                ) : null}
              </span>
            </EmptyState>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {q.data.scales.map((s) => (
                <ScaleCard
                  key={s.id}
                  scale={s}
                  canManage={q.data.canManage}
                  onEdit={() => setEditing({ scale: s })}
                />
              ))}
            </div>
          )}
        </>
      )}
      {editing && d ? (
        <ScaleEditor
          grading={d}
          scale={editing.scale}
          preset={editing.preset}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

/** Marks like 32.5 on every mark sheet: allowed or not. */
function HalfMarks() {
  const q = useExamSettings();
  const save = useSaveExamSettings();
  if (!q.data) return null;
  return (
    <Card className="flex items-center justify-between gap-4 p-4">
      <div className="flex flex-col gap-1">
        <h2 id="half-marks" className="font-semibold">
          Half marks
        </h2>
        <p id="half-marks-hint" className="text-sm text-muted">
          Allow marks like 32.5 on every mark sheet.
        </p>
      </div>
      <Switch
        checked={q.data.halfMarks}
        disabled={save.isPending}
        onCheckedChange={(halfMarks) =>
          save.mutate(
            { halfMarks },
            {
              onSuccess: () => toast.success(halfMarks ? 'Half marks allowed' : 'Whole marks only'),
              onError: (err) => toast.error(err.message),
            },
          )
        }
        aria-labelledby="half-marks"
        aria-describedby="half-marks-hint"
      />
    </Card>
  );
}

function Rules({ grading }: { grading: Grading }) {
  const save = useSaveGradingRules();
  const [pass, setPass] = useState(String(grading.rules.overallPassPercent));
  const [comp, setComp] = useState(String(grading.rules.compartmentMaxPapers));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const dirty =
    pass !== String(grading.rules.overallPassPercent) ||
    comp !== String(grading.rules.compartmentMaxPapers);
  const r = grading.rules;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = { overallPassPercent: Number(pass), compartmentMaxPapers: Number(comp) };
    const check = GradingRulesSchema.safeParse(body);
    if (!check.success) {
      setErrors(Object.fromEntries(check.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    save.mutate(body, {
      onSuccess: () => toast.success('Pass rule saved'),
      onError: (err) => {
        setErrors(fieldErrors(err));
        toast.error(err.message);
      },
    });
  };

  return (
    <Card className="flex flex-col gap-3 p-4">
      <h2 className="font-semibold">Pass rule</h2>
      <p className="text-sm text-muted">
        A student passes when every paper is at or above its pass marks (AB counts as 0; ML and EX
        are left out) and the overall % is at least {r.overallPassPercent} %.{' '}
        {r.compartmentMaxPapers
          ? `Failing up to ${r.compartmentMaxPapers} ${r.compartmentMaxPapers === 1 ? 'paper' : 'papers'} with the overall % met is compartment; more is fail.`
          : 'Any failed paper is a fail (no compartment).'}
      </p>
      {grading.canManage ? (
        <form className="flex flex-wrap items-end gap-3" onSubmit={submit}>
          <Field label="Overall pass %" error={errors.overallPassPercent}>
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                className="h-9 w-24"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
              />
            )}
          </Field>
          <Field label="Compartment up to (papers)" error={errors.compartmentMaxPapers}>
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                className="h-9 w-24"
                value={comp}
                onChange={(e) => setComp(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" variant="outline" disabled={!dirty} loading={save.isPending}>
            Save rule
          </Button>
        </form>
      ) : null}
    </Card>
  );
}

function ScaleCard({
  scale,
  canManage,
  onEdit,
}: {
  scale: GradeScale;
  canManage: boolean;
  onEdit: () => void;
}) {
  const del = useDeleteScale();
  const [confirm, setConfirm] = useState(false);
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2 className="flex items-center gap-2 font-semibold">
            {scale.name} {scale.isDefault ? <Badge tone="brand">Default</Badge> : null}
          </h2>
          <p className="text-sm text-muted">
            {scale.classNames.length
              ? `Classes ${scale.classNames.join(', ')}`
              : 'No classes named'}
            {scale.isDefault ? ' · and every class no other scale names' : ''}
          </p>
        </div>
        {canManage ? (
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Change ${scale.name}`}>
              <Pencil />
            </Button>
            {confirm ? (
              <Button
                variant="destructive"
                size="sm"
                loading={del.isPending}
                onClick={() =>
                  del.mutate(scale.id, {
                    onSuccess: () => toast.success(`${scale.name} removed`),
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
                aria-label={`Remove ${scale.name}`}
              >
                <Trash2 />
              </Button>
            )}
          </div>
        ) : null}
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-muted">
          <tr>
            <th scope="col" className="py-1 font-medium">
              Grade
            </th>
            <th scope="col" className="py-1 font-medium">
              From
            </th>
            <th scope="col" className="py-1 font-medium">
              Point
            </th>
            <th scope="col" className="py-1 font-medium">
              Remark
            </th>
          </tr>
        </thead>
        <tbody>
          {scale.bands.map((b, i) => {
            const upTo = i === 0 ? 100 : scale.bands[i - 1]!.minPercent - 1;
            return (
              <tr key={b.grade} className="border-t border-border">
                <td className="py-1 font-medium">{b.grade}</td>
                <td className="py-1 tabular-nums">
                  {b.minPercent}–{upTo} %
                </td>
                <td className="py-1 tabular-nums">{b.point ?? '—'}</td>
                <td className="py-1 text-muted">{b.remark ?? ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

interface BandRow {
  minPercent: string;
  grade: string;
  point: string;
  remark: string;
}
const toRows = (bands: GradeScale['bands']): BandRow[] =>
  bands.map((b) => ({
    minPercent: String(b.minPercent),
    grade: b.grade,
    point: b.point?.toString() ?? '',
    remark: b.remark ?? '',
  }));

function ScaleEditor({
  grading,
  scale,
  preset,
  onClose,
}: {
  grading: Grading;
  scale?: GradeScale;
  preset?: string;
  onClose: () => void;
}) {
  const save = useSaveScale();
  const start = GRADE_PRESETS.find((p) => p.key === preset) ?? GRADE_PRESETS[0]!;
  const [name, setName] = useState(scale?.name ?? (preset ? start.name : ''));
  const [rows, setRows] = useState<BandRow[]>(toRows(scale?.bands ?? start.bands));
  const [classes, setClasses] = useState<string[]>(scale?.classNames ?? []);
  const [isDefault, setIsDefault] = useState(scale?.isDefault ?? !grading.scales.length);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Names taken by other scales, and saved names that no class has this year.
  const taken = new Map<string, string>();
  for (const s of grading.scales)
    if (s.id !== scale?.id) for (const n of s.classNames) taken.set(n.toLowerCase(), s.name);
  const options = [...new Set([...grading.classNames, ...classes])];

  const setRow = (i: number, k: keyof BandRow, v: string) =>
    setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const num = (s: string) => (s.trim() === '' ? null : Number(s));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = {
      name,
      bands: rows.map((r) => ({
        minPercent: num(r.minPercent) ?? Number.NaN,
        grade: r.grade,
        point: num(r.point),
        remark: r.remark,
      })),
      classNames: classes,
      isDefault,
    };
    const check = GradeScaleInputSchema.safeParse(body);
    if (!check.success) {
      setErrors(Object.fromEntries(check.error.issues.map((i) => [i.path.join('.'), i.message])));
      return;
    }
    setErrors({});
    save.mutate(
      { id: scale?.id, body },
      {
        onSuccess: (s) => {
          toast.success(scale ? `${s.name} saved` : `${s.name} added`);
          onClose();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          setErrors(fe);
          if (!Object.keys(fe).length) toast.error(err.message);
        },
      },
    );
  };

  const cell = 'h-9 w-full min-w-0';
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="sm:max-w-2xl"
        title={scale ? `Change ${scale.name}` : 'Add a grade scale'}
        description="Each band runs from its % up to the next band. The lowest starts at 0 %."
      >
        <form className="flex flex-col gap-4" onSubmit={submit}>
          {!scale ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Start from">
              {GRADE_PRESETS.map((p) => (
                <Button
                  key={p.key}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setRows(toRows(p.bands));
                    if (!name) setName(p.name);
                  }}
                >
                  Use {p.name}
                </Button>
              ))}
            </div>
          ) : null}
          <Field label="Name" hint='e.g. "Primary" or "Classes 9–12"' error={errors.name}>
            {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Bands</legend>
            {errors.bands ? (
              <p role="alert" className="text-sm text-danger">
                {errors.bands}
              </p>
            ) : null}
            <div className="grid grid-cols-[3.25rem_3.25rem_3.25rem_minmax(0,1fr)_2.75rem] gap-1.5 sm:grid-cols-[4.5rem_5rem_4.5rem_1fr_2.25rem] sm:gap-2 text-sm text-muted">
              <span>Grade</span>
              <span>From %</span>
              <span>Point</span>
              <span>Remark</span>
              <span />
            </div>
            {rows.map((r, i) => {
              const rowErr = ['grade', 'minPercent', 'point', 'remark']
                .map((k) => errors[`bands.${i}.${k}`])
                .filter(Boolean);
              return (
                <div key={i} className="flex flex-col gap-1">
                  <div className="grid grid-cols-[3.25rem_3.25rem_3.25rem_minmax(0,1fr)_2.75rem] gap-1.5 sm:grid-cols-[4.5rem_5rem_4.5rem_1fr_2.25rem] sm:gap-2">
                    <Input
                      aria-label={`Band ${i + 1}: grade`}
                      aria-invalid={Boolean(errors[`bands.${i}.grade`]) || undefined}
                      className={cell}
                      value={r.grade}
                      onChange={(e) => setRow(i, 'grade', e.target.value)}
                    />
                    <Input
                      inputMode="numeric"
                      aria-label={`Band ${i + 1}: from %`}
                      aria-invalid={Boolean(errors[`bands.${i}.minPercent`]) || undefined}
                      className={cell}
                      value={r.minPercent}
                      onChange={(e) => setRow(i, 'minPercent', e.target.value)}
                    />
                    <Input
                      inputMode="decimal"
                      aria-label={`Band ${i + 1}: grade point`}
                      className={cell}
                      value={r.point}
                      onChange={(e) => setRow(i, 'point', e.target.value)}
                    />
                    <Input
                      aria-label={`Band ${i + 1}: remark`}
                      className={cell}
                      value={r.remark}
                      onChange={(e) => setRow(i, 'remark', e.target.value)}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={rows.length <= 2}
                      aria-label={`Remove band ${i + 1}`}
                      onClick={() => setRows((x) => x.filter((_, j) => j !== i))}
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
                disabled={rows.length >= 15}
                onClick={() =>
                  setRows((x) => [...x, { minPercent: '', grade: '', point: '', remark: '' }])
                }
              >
                <Plus /> Add band
              </Button>
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Classes that use it</legend>
            {errors.classNames ? (
              <p role="alert" className="text-sm text-danger">
                {errors.classNames}
              </p>
            ) : null}
            {options.length ? (
              <div className="flex flex-wrap gap-2">
                {options.map((n) => {
                  const on = classes.includes(n);
                  const other = taken.get(n.toLowerCase());
                  return (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={on}
                      disabled={Boolean(other) && !on}
                      title={other && !on ? `Uses ${other}` : undefined}
                      onClick={() => setClasses((c) => (on ? c.filter((x) => x !== n) : [...c, n]))}
                      className={cn(
                        inputClass,
                        'h-8 w-auto px-3 text-sm',
                        on && 'border-brand bg-brand/10 text-brand-text',
                        other && !on && 'opacity-50',
                      )}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-muted">No classes this year yet.</p>
            )}
          </fieldset>

          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={isDefault}
              disabled={scale?.isDefault}
              onCheckedChange={setIsDefault}
            />
            <span className="flex items-center gap-1">
              <Star className="size-4" aria-hidden /> School default: used by every class no other
              scale names
            </span>
          </label>
          {errors.isDefault ? (
            <p role="alert" className="text-sm text-danger">
              {errors.isDefault}
            </p>
          ) : null}

          <FormActions>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              {scale ? 'Save scale' : 'Add scale'}
            </Button>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}
