import { CalendarCheck, CopyPlus, Pencil, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { TtVersion, TtVersions, VersionState } from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  Field,
  Input,
  cn,
  inputClass,
  toast,
} from '@usms/ui';
import { useCreateVersion, useDeleteVersion, usePublishVersion, useUpdateVersion } from '../api';
import { fieldErrors } from '../errors';

/** "2027-01-04" → "4 Jan 2027". */
export const dayLabel = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));

const STATE: Record<
  VersionState,
  { label: string; tone: 'warning' | 'info' | 'success' | 'neutral' }
> = {
  draft: { label: 'Draft', tone: 'warning' },
  upcoming: { label: 'Upcoming', tone: 'info' },
  current: { label: 'In use', tone: 'success' },
  past: { label: 'Ended', tone: 'neutral' },
};

/** One line on when a version applies. */
export function versionLine(v: TtVersion) {
  switch (v.state) {
    case 'draft':
      return v.startsOn
        ? `Not published yet, so teachers can't see it. Planned from ${dayLabel(v.startsOn)}.`
        : "Not published yet, so teachers can't see it.";
    case 'upcoming':
      return `Starts ${dayLabel(v.startsOn!)}, until ${dayLabel(v.endsOn!)}.`;
    case 'current':
      return `In use since ${dayLabel(v.startsOn!)}, until ${dayLabel(v.endsOn!)}.`;
    case 'past':
      return `Ran ${dayLabel(v.startsOn!)} to ${dayLabel(v.endsOn!)}. Kept as it was.`;
  }
}

type Mode = { kind: 'new' } | { kind: 'edit' | 'publish'; version: TtVersion };

/**
 * Timetable versions (slice 3, timetable.md §13 (4)): pick the version both pages show; managers
 * draft, publish from a date, rename and remove.
 */
export function VersionBar({
  versions,
  versionId,
  onPick,
}: {
  versions: TtVersions;
  versionId: string | undefined;
  onPick: (id: string) => void;
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [confirm, setConfirm] = useState(false);
  const del = useDeleteVersion();
  const v = versions.data.find((x) => x.id === versionId);
  if (!versions.data.length) return null;
  const state = v ? STATE[v.state] : null;

  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted">Version</span>
          <select
            value={versionId ?? ''}
            onChange={(e) => {
              setConfirm(false);
              onPick(e.target.value);
            }}
            className={cn(inputClass, 'h-9 w-auto min-w-48')}
          >
            {versions.data.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} · {STATE[x.state].label.toLowerCase()}
              </option>
            ))}
          </select>
        </label>
        {v && state ? (
          <>
            <Badge tone={state.tone}>{state.label}</Badge>
            <span className="text-sm text-muted">{versionLine(v)}</span>
          </>
        ) : null}
      </div>
      {versions.canManage ? (
        <div className="flex flex-wrap gap-2">
          {v?.state === 'draft' ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => setMode({ kind: 'publish', version: v })}
            >
              <CalendarCheck /> Publish
            </Button>
          ) : null}
          {v && v.state !== 'past' ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setMode({ kind: 'edit', version: v })}
              aria-label={`Change ${v.name}`}
            >
              <Pencil />
            </Button>
          ) : null}
          {v && (v.state === 'draft' || v.state === 'upcoming') ? (
            confirm ? (
              <Button
                variant="destructive"
                size="sm"
                loading={del.isPending}
                onClick={() =>
                  del.mutate(v.id, {
                    onSuccess: () => {
                      setConfirm(false);
                      toast.success(`${v.name} removed`);
                    },
                    onError: (err) => {
                      setConfirm(false);
                      toast.error(err.message);
                    },
                  })
                }
              >
                Remove {v.name}?
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirm(true)}
                aria-label={`Remove ${v.name}`}
              >
                <Trash2 />
              </Button>
            )
          ) : null}
          <Button variant="outline" size="sm" onClick={() => setMode({ kind: 'new' })}>
            <CopyPlus /> New version
          </Button>
        </div>
      ) : null}
      {mode ? (
        <VersionDialog
          mode={mode}
          versions={versions}
          from={versionId}
          onDone={(id) => {
            setMode(null);
            if (id) onPick(id);
          }}
        />
      ) : null}
    </Card>
  );
}

function VersionDialog({
  mode,
  versions,
  from,
  onDone,
}: {
  mode: Mode;
  versions: TtVersions;
  from: string | undefined;
  onDone: (id?: string) => void;
}) {
  const v = mode.kind === 'new' ? null : mode.version;
  const create = useCreateVersion();
  const update = useUpdateVersion();
  const publish = usePublishVersion();
  const [name, setName] = useState(v?.name ?? '');
  const [startsOn, setStartsOn] = useState(v?.startsOn ?? '');
  const [copyFrom, setCopyFrom] = useState(from ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const started = v?.state === 'current';
  const year = versions.year;
  const live = versions.data.find((x) => x.state === 'current');
  const busy = create.isPending || update.isPending || publish.isPending;

  const fail = (err: Error) => {
    const fe = fieldErrors(err);
    setErrors(fe);
    if (!Object.keys(fe).length) toast.error(err.message);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErrors({});
    if (mode.kind === 'publish' && !startsOn) {
      setErrors({ startsOn: 'Pick the day it starts' });
      return;
    }
    try {
      if (mode.kind === 'new') {
        const made = await create.mutateAsync({
          name,
          startsOn: startsOn || null,
          copyFromId: copyFrom || null,
        });
        toast.success(`${made.name} drafted`);
        onDone(made.id);
        return;
      }
      if (name !== v!.name || (startsOn || null) !== v!.startsOn)
        await update.mutateAsync({ id: v!.id, body: { name, startsOn: startsOn || null } });
      if (mode.kind === 'publish') {
        const p = await publish.mutateAsync(v!.id);
        toast.success(`${p.name} published from ${dayLabel(p.startsOn!)}`);
      } else toast.success(`${name} saved`);
      onDone();
    } catch (err) {
      fail(err as Error);
    }
  };

  const title =
    mode.kind === 'new'
      ? 'New timetable version'
      : mode.kind === 'publish'
        ? `Publish ${v!.name}`
        : `Change ${v!.name}`;
  const description =
    mode.kind === 'new'
      ? 'A draft of the whole school’s bells and weekly timetable. Change it freely, then publish it from the day it should start.'
      : mode.kind === 'publish'
        ? `From this day everyone sees ${v!.name}.${live ? ` ${live.name} stays as it was for the days before.` : ''}`
        : started
          ? 'It is in use, so only its name can change. Fixes to its bells and lessons apply straight away.'
          : 'Its name and the day it starts.';

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onDone())}>
      <DialogContent title={title} description={description}>
        <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
          {mode.kind !== 'publish' ? (
            <Field label="Name" hint='e.g. "Term 2" or "Winter timings"' error={errors.name}>
              {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
            </Field>
          ) : null}
          <Field
            label={mode.kind === 'publish' ? 'Starts on' : 'Starts on (you can decide later)'}
            hint={year ? `A day in ${year.label}` : undefined}
            error={errors.startsOn}
          >
            {(p) => (
              <Input
                {...p}
                type="date"
                value={startsOn}
                min={year?.startDate}
                max={year?.endDate}
                disabled={started}
                onChange={(e) => setStartsOn(e.target.value)}
              />
            )}
          </Field>
          {mode.kind === 'new' ? (
            <Field label="Start from" error={errors.copyFromId}>
              {(p) => (
                <select
                  {...p}
                  value={copyFrom}
                  onChange={(e) => setCopyFrom(e.target.value)}
                  className={cn(inputClass, 'h-9')}
                >
                  {versions.data.map((x) => (
                    <option key={x.id} value={x.id}>
                      A copy of {x.name} ({x.bells} bells, {x.lessons} lessons)
                    </option>
                  ))}
                  <option value="">Empty: no bells or lessons</option>
                </select>
              )}
            </Field>
          ) : null}
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="ghost" onClick={() => onDone()}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              {mode.kind === 'new' ? 'Create draft' : mode.kind === 'publish' ? 'Publish' : 'Save'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
