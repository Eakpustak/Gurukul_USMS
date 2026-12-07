import { useEffect, useState, type FormEvent } from 'react';
import { HomeworkInputSchema, type Homework, type HomeworkOptions } from '@usms/shared';
import { Button, Dialog, DialogContent, Field, Input, inputClass, toast } from '@usms/ui';
import { ApiError } from '../../lib/api';
import { useRemoveHomework, useSaveHomework } from './api';
import { Extras } from './HomeworkExtras';

type Section = HomeworkOptions['sections'][number];

interface Form {
  subjectId: string;
  title: string;
  details: string;
  dueOn: string;
}

const tomorrow = (today: string) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** Set homework for a section, or change / remove one (`homework` given). */
export function HomeworkEditor({
  open,
  homework,
  section,
  today,
  onClose,
}: {
  open: boolean;
  homework: Homework | null;
  section: Section;
  today: string;
  onClose: () => void;
}) {
  const save = useSaveHomework();
  const remove = useRemoveHomework();
  const settable = section.subjects.filter((s) => s.canSet);
  const initial = (): Form => ({
    subjectId: homework?.subjectId ?? (settable.length === 1 ? settable[0]!.id : ''),
    title: homework?.title ?? '',
    details: homework?.details ?? '',
    dueOn: homework?.dueOn ?? (today ? tomorrow(today) : ''),
  });
  const [f, setF] = useState<Form>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    if (!open) return;
    setF(initial());
    setErrors({});
    setFormError(null);
    setConfirmRemove(false);
    // Reset only when the dialog opens for a (new) homework.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, homework?.id, section.id]);

  const set = (k: keyof Form) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const body = () => ({
    sectionId: section.id,
    subjectId: f.subjectId,
    title: f.title,
    details: f.details.trim() || null,
    dueOn: f.dueOn,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const check = HomeworkInputSchema.safeParse(body());
    if (!check.success) {
      setErrors(
        Object.fromEntries(
          check.error.issues.map((i) => [
            String(i.path[0]),
            i.path[0] === 'subjectId' ? 'Choose a subject' : i.message,
          ]),
        ),
      );
      return;
    }
    save.mutate(
      { id: homework?.id, body: body() },
      {
        onSuccess: (saved) => {
          toast.success(homework ? 'Homework changed' : 'Homework set', {
            description: homework
              ? saved.title
              : `${saved.subjectName} · ${section.label}'s parents told in the app`,
          });
          onClose();
        },
        onError: (err) => {
          const list = (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
            path?: string;
            message: string;
          }>;
          const fe = Object.fromEntries(
            list.map((x) => [String(x.path ?? '').replace(/^\/?body[./]?/, ''), x.message]),
          );
          setErrors(fe);
          setFormError(Object.keys(fe).length ? null : err.message);
        },
      },
    );
  };

  const doRemove = () => {
    if (!homework) return;
    remove.mutate(homework.id, {
      onSuccess: () => {
        toast.success('Homework removed', { description: homework.title });
        onClose();
      },
      onError: (err) => setFormError(err.message),
    });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        variant="sheet"
        className="sm:max-w-xl"
        title={homework ? 'Change homework' : `Set homework for ${section.label}`}
        description={
          homework
            ? "Parents see the change; they aren't told again."
            : "The section's parents are told in the app."
        }
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Subject" error={errors.subjectId}>
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  disabled={!!homework}
                  value={f.subjectId}
                  onChange={(e) => set('subjectId')(e.target.value)}
                >
                  {homework ? (
                    <option value={homework.subjectId}>{homework.subjectName}</option>
                  ) : (
                    <>
                      <option value="">Choose…</option>
                      {settable.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </>
                  )}
                </select>
              )}
            </Field>
            <Field label="Due" error={errors.dueOn}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={homework && homework.dueOn < today ? homework.setOn : today}
                  value={f.dueOn}
                  onChange={(e) => set('dueOn')(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Field label="Title" error={errors.title}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={120}
                placeholder="Exercise 4.2, questions 1–10"
                value={f.title}
                onChange={(e) => set('title')(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Details"
            hint="Optional. Pages, chapters, what to bring."
            error={errors.details}
          >
            {(p) => (
              <textarea
                {...p}
                rows={5}
                maxLength={4000}
                className={inputClass}
                value={f.details}
                onChange={(e) => set('details')(e.target.value)}
              />
            )}
          </Field>
          {homework ? <Extras homework={homework} /> : null}
          {formError ? (
            <p role="alert" className="text-sm text-danger">
              {formError}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {homework ? (
              confirmRemove ? (
                <div className="flex items-center gap-2">
                  <span className="text-sm">Remove it for everyone?</span>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    loading={remove.isPending}
                    onClick={doRemove}
                  >
                    Remove
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmRemove(false)}
                  >
                    Keep
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="ghost" onClick={() => setConfirmRemove(true)}>
                  Remove
                </Button>
              )
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={save.isPending}>
                {homework ? 'Save' : 'Set homework'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
