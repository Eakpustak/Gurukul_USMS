import { Palette, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { CoschArea } from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  ErrorState,
  Field,
  Input,
  Skeleton,
  cn,
  toast,
  FormActions,
} from '@usms/ui';
import { useCoschAreas, useCoschStarters, useDeleteCoschArea, useSaveCoschArea } from './api';
import { fieldErrors } from './errors';

/**
 * Co-scholastic areas (exams slice 8, exams.md §13 (18)–(20)): Art, Discipline… each with its
 * own grades (best first) and the classes it applies to. Class teachers grade them per result.
 */
export default function CoschAreasCard({ classNames }: { classNames: string[] }) {
  const q = useCoschAreas();
  const starters = useCoschStarters();
  const [editing, setEditing] = useState<CoschArea | 'new' | null>(null);
  if (q.isPending) return <Skeleton className="h-40 w-full rounded-[10px]" />;
  if (q.isError)
    return (
      <Card className="p-4">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  const { data, canManage } = q.data;

  return (
    <Card className="flex flex-col gap-4 p-4" aria-labelledby="cosch-areas">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex max-w-2xl flex-col gap-1">
          <h2 id="cosch-areas" className="flex items-center gap-2 font-semibold">
            <Palette className="size-4 text-muted" aria-hidden /> Co-scholastic areas
          </h2>
          <p className="text-sm text-muted">
            Graded by the class teacher for each result and printed on the report card. Each area
            has its own grades and the classes it applies to.
          </p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            {!data.length ? (
              <Button
                variant="outline"
                loading={starters.isPending}
                onClick={() =>
                  starters.mutate(undefined, {
                    onSuccess: () => toast.success('Starter areas added'),
                    onError: (e) => toast.error(e.message),
                  })
                }
              >
                <Plus /> Add starter areas
              </Button>
            ) : null}
            <Button variant="outline" onClick={() => setEditing('new')}>
              <Plus /> Add area
            </Button>
          </div>
        ) : null}
      </div>

      {!data.length ? (
        <p className="text-sm text-muted">
          No areas yet. Starters: Work education, Art education, Health & physical education and
          Discipline, graded A / B / C.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-[10px] border border-border">
          {data.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <span className="flex min-w-0 flex-col gap-1">
                <span className="font-medium">{a.name}</span>
                <span className="flex flex-wrap items-center gap-1 text-xs text-muted">
                  {a.grades.map((g) => (
                    <Badge key={g.grade} tone="outline" title={g.meaning ?? undefined}>
                      {g.grade}
                    </Badge>
                  ))}
                  <span className="ml-1">
                    {a.classNames.length
                      ? `Classes ${a.classNames.join(', ')}`
                      : 'No classes yet: not graded anywhere'}
                  </span>
                </span>
              </span>
              {canManage ? (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Change ${a.name}`}
                  onClick={() => setEditing(a)}
                >
                  <Pencil />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <AreaEditor
          area={editing === 'new' ? undefined : editing}
          classNames={classNames}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Card>
  );
}

function AreaEditor({
  area,
  classNames,
  onClose,
}: {
  area?: CoschArea;
  classNames: string[];
  onClose: () => void;
}) {
  const save = useSaveCoschArea();
  const del = useDeleteCoschArea();
  const [name, setName] = useState(area?.name ?? '');
  const [grades, setGrades] = useState(
    area?.grades.map((g) => ({ grade: g.grade, meaning: g.meaning ?? '' })) ?? [
      { grade: 'A', meaning: '' },
      { grade: 'B', meaning: '' },
      { grade: 'C', meaning: '' },
    ],
  );
  const [classes, setClasses] = useState<string[]>(area?.classNames ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const options = [...new Set([...classNames, ...classes])];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      {
        id: area?.id,
        body: {
          name,
          grades: grades.map((g) => ({ grade: g.grade, meaning: g.meaning || null })),
          classNames: classes,
        },
      },
      {
        onSuccess: () => {
          toast.success(area ? `${name} saved` : `${name} added`);
          onClose();
        },
        onError: (err) => {
          const fe = fieldErrors(err);
          if (Object.keys(fe).length) setErrors(fe);
          else setErrors({ form: err.message });
        },
      },
    );
  };
  const remove = () =>
    del.mutate(area!.id, {
      onSuccess: () => {
        toast.success(`${area!.name} removed`);
        onClose();
      },
      onError: (err) => setErrors({ form: err.message }),
    });

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={area ? `Change ${area.name}` : 'Add a co-scholastic area'}
        description="Grades from best to lowest. A grade students already have can't be dropped."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Name" error={errors.name}>
            {(p) => (
              <Input {...p} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            )}
          </Field>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Grades, best first</legend>
            {errors.grades ? (
              <p role="alert" className="text-sm text-danger">
                {errors.grades}
              </p>
            ) : null}
            {grades.map((g, i) => {
              const err = errors[`grades.${i}.grade`] ?? errors[`grades.${i}.meaning`];
              return (
                <div key={i} className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Input
                      aria-label={`Grade ${i + 1}`}
                      className="w-20 text-center"
                      maxLength={4}
                      value={g.grade}
                      aria-invalid={errors[`grades.${i}.grade`] ? true : undefined}
                      onChange={(e) =>
                        setGrades((x) =>
                          x.map((y, j) => (j === i ? { ...y, grade: e.target.value } : y)),
                        )
                      }
                    />
                    <Input
                      aria-label={`Meaning of grade ${i + 1} (optional)`}
                      placeholder="Meaning (optional)"
                      maxLength={40}
                      value={g.meaning}
                      onChange={(e) =>
                        setGrades((x) =>
                          x.map((y, j) => (j === i ? { ...y, meaning: e.target.value } : y)),
                        )
                      }
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`Remove grade ${i + 1}`}
                      disabled={grades.length <= 2}
                      onClick={() => setGrades((x) => x.filter((_, j) => j !== i))}
                    >
                      <X />
                    </Button>
                  </div>
                  {err ? (
                    <span role="alert" className="text-[0.857rem] text-danger">
                      {err}
                    </span>
                  ) : null}
                </div>
              );
            })}
            <div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={grades.length >= 10}
                onClick={() => setGrades((x) => [...x, { grade: '', meaning: '' }])}
              >
                <Plus /> Add grade
              </Button>
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Classes it applies to</legend>
            {errors.classNames ? (
              <p role="alert" className="text-sm text-danger">
                {errors.classNames}
              </p>
            ) : null}
            {options.length ? (
              <div className="flex flex-wrap gap-2">
                {options.map((n) => {
                  const on = classes.includes(n);
                  return (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setClasses((c) => (on ? c.filter((x) => x !== n) : [...c, n]))}
                      className={cn(
                        'rounded-full border touch:min-h-11 px-3 py-1 text-sm',
                        on ? 'border-brand bg-brand/10 text-brand-text' : 'border-border',
                      )}
                    >
                      Class {n}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-muted">No classes this year yet.</p>
            )}
          </fieldset>

          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
          <FormActions className="items-center justify-between">
            {area ? (
              <Button
                type="button"
                variant="ghost"
                loading={del.isPending}
                disabled={area.graded > 0}
                title={
                  area.graded
                    ? 'Students are graded in it: take its classes off instead'
                    : undefined
                }
                onClick={remove}
              >
                <Trash2 /> Remove
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={save.isPending}>
                {area ? 'Save' : 'Add area'}
              </Button>
            </div>
          </FormActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}
