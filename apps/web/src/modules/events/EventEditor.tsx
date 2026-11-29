import { useEffect, useState, type FormEvent } from 'react';
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABEL,
  EventInputSchema,
  type EventAudience,
  type EventCategory,
  type SchoolEvent,
} from '@usms/shared';
import { Button, Dialog, DialogContent, Field, Input, inputClass, toast } from '@usms/ui';
import { ApiError } from '../../lib/api';
import { useDeleteEvent, useSaveEvent } from './api';

interface Form {
  title: string;
  category: EventCategory;
  audience: EventAudience;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  location: string;
  description: string;
}

const fromEvent = (e: SchoolEvent | null, date: string): Form => ({
  title: e?.title ?? '',
  category: e?.category ?? 'other',
  audience: e?.audience ?? 'everyone',
  startDate: e?.startDate ?? date,
  endDate: e && e.endDate !== e.startDate ? e.endDate : '',
  startTime: e?.startTime ?? '',
  endTime: e?.endTime ?? '',
  location: e?.location ?? '',
  description: e?.description ?? '',
});

const body = (f: Form) => ({
  title: f.title,
  category: f.category,
  audience: f.audience,
  startDate: f.startDate,
  endDate: f.endDate || null,
  startTime: f.startTime || null,
  endTime: f.endTime || null,
  location: f.location,
  description: f.description,
});

/** Add or change an event (managers). `event` null = new, starting on `date`. */
export function EventEditor({
  open,
  event,
  date,
  onClose,
}: {
  open: boolean;
  event: SchoolEvent | null;
  date: string;
  onClose: () => void;
}) {
  const save = useSaveEvent();
  const del = useDeleteEvent();
  const [f, setF] = useState<Form>(() => fromEvent(event, date));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setF(fromEvent(event, date));
    setErrors({});
    setFormError(null);
    setConfirmDelete(false);
  }, [open, event, date]);

  const set =
    <K extends keyof Form>(k: K) =>
    (v: Form[K]) =>
      setF((x) => ({ ...x, [k]: v }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Same rules as the API, so mistakes show before sending.
    const check = EventInputSchema.safeParse(body(f));
    if (!check.success) {
      setErrors(Object.fromEntries(check.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    save.mutate(
      { id: event?.id, body: body(f) },
      {
        onSuccess: (saved) => {
          toast.success(event ? 'Event updated' : 'Event added', { description: saved.title });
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

  const remove = () => {
    if (!event) return;
    del.mutate(event.id, {
      onSuccess: () => {
        toast.success('Event removed', { description: event.title });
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
        title={event ? 'Change event' : 'Add an event'}
        description="Holidays that close the school go in the school calendar instead."
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Title" error={errors.title}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={120}
                value={f.title}
                onChange={(e) => set('title')(e.target.value)}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Kind" error={errors.category}>
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={f.category}
                  onChange={(e) => set('category')(e.target.value as EventCategory)}
                >
                  {EVENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {EVENT_CATEGORY_LABEL[c]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Who sees it" error={errors.audience}>
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={f.audience}
                  onChange={(e) => set('audience')(e.target.value as EventAudience)}
                >
                  <option value="everyone">Staff and parents</option>
                  <option value="staff">Staff only</option>
                </select>
              )}
            </Field>
            <Field label="Starts" error={errors.startDate}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={f.startDate}
                  onChange={(e) => set('startDate')(e.target.value)}
                />
              )}
            </Field>
            <Field label="Ends" hint="Leave empty for one day" error={errors.endDate}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  min={f.startDate}
                  value={f.endDate}
                  onChange={(e) => set('endDate')(e.target.value)}
                />
              )}
            </Field>
            <Field label="Start time" hint="Optional" error={errors.startTime}>
              {(p) => (
                <Input
                  {...p}
                  type="time"
                  value={f.startTime}
                  onChange={(e) => set('startTime')(e.target.value)}
                />
              )}
            </Field>
            <Field label="End time" hint="Optional" error={errors.endTime}>
              {(p) => (
                <Input
                  {...p}
                  type="time"
                  value={f.endTime}
                  onChange={(e) => set('endTime')(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Field label="Where" hint="Optional" error={errors.location}>
            {(p) => (
              <Input
                {...p}
                maxLength={120}
                value={f.location}
                onChange={(e) => set('location')(e.target.value)}
              />
            )}
          </Field>
          <Field label="Details" hint="Optional, up to 1000 characters" error={errors.description}>
            {(p) => (
              <textarea
                {...p}
                rows={3}
                maxLength={1000}
                className={`${inputClass} h-auto py-2`}
                value={f.description}
                onChange={(e) => set('description')(e.target.value)}
              />
            )}
          </Field>
          {formError ? (
            <p role="alert" className="text-sm text-danger">
              {formError}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {event ? (
              confirmDelete ? (
                <Button
                  type="button"
                  variant="destructive"
                  loading={del.isPending}
                  onClick={remove}
                >
                  Remove for everyone
                </Button>
              ) : (
                <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)}>
                  Remove event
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
                {event ? 'Save' : 'Add event'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
