import { useState, type FormEvent } from 'react';
import {
  compareVersions,
  PlatformAppVersionPutSchema,
  type PlatformAppVersionOut,
} from '@usms/shared';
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
  toast,
} from '@usms/ui';
import { ApiError } from '../lib/api';
import { useAppVersion, useSaveAppVersion } from './api';

type Versions = NonNullable<PlatformAppVersionOut['android']>;
type Fields = Pick<Versions, 'latest' | 'minimum' | 'storeUrl'>;
const STORE = 'https://play.google.com/store/apps/details?id=com.eakpustak.gurukul';
const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });

/** When phones are told to update, and when they must (ADR-030, docs/android-release.md). */
export function AppVersionCard() {
  const q = useAppVersion();
  const [editing, setEditing] = useState(false);
  if (q.isPending) return <Skeleton className="h-28" />;
  if (q.isError)
    return (
      <ErrorState
        detail={q.error instanceof ApiError ? q.error.message : "Can't reach the server."}
        onRetry={() => void q.refetch()}
      />
    );
  const v = q.data.android;
  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="flex items-center gap-2 font-medium">
          Android app versions
          {v ? null : <Badge tone="neutral">Not set</Badge>}
        </h2>
        {editing ? null : (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            {v ? 'Edit' : 'Set up'}
          </Button>
        )}
      </div>
      <div className="px-4 py-4">
        {editing ? (
          <VersionForm saved={v} onDone={() => setEditing(false)} />
        ) : v ? (
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-muted">Newest version</dt>
            <dd>
              {v.latest} <span className="text-muted">· older apps offer the update</span>
            </dd>
            <dt className="text-muted">Oldest allowed</dt>
            <dd>
              {v.minimum} <span className="text-muted">· older apps stop until they update</span>
            </dd>
            <dt className="text-muted">Google Play</dt>
            <dd className="break-all">{v.storeUrl}</dd>
            <dt className="text-muted">Changed</dt>
            <dd>{when.format(new Date(v.updatedAt))}</dd>
          </dl>
        ) : (
          <p className="text-sm text-muted">
            Nobody is asked to update. Set this once the app is on Google Play.
          </p>
        )}
      </div>
    </Card>
  );
}

function VersionForm({ saved, onDone }: { saved: Versions | null; onDone: () => void }) {
  const save = useSaveAppVersion();
  const [f, setF] = useState<Fields>({
    latest: saved?.latest ?? '',
    minimum: saved?.minimum ?? '',
    storeUrl: saved?.storeUrl ?? STORE,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<Fields | null>(null);
  const set = (k: keyof Fields) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  const send = (body: Fields) =>
    save.mutate(body, {
      onSuccess: () => {
        toast.success('App versions saved');
        onDone();
      },
      onError: (e) => {
        setConfirm(null);
        toast.error(e instanceof ApiError ? e.message : "Can't reach the server.");
      },
    });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = PlatformAppVersionPutSchema.safeParse(f);
    const fe: Record<string, string> = {};
    if (!parsed.success) for (const i of parsed.error.issues) fe[String(i.path[0])] ??= i.message;
    setErrors(fe);
    if (!parsed.success) return;
    // Raising this stops people's apps, so it's said once more.
    if (compareVersions(parsed.data.minimum, saved?.minimum ?? '0.0.0') > 0)
      setConfirm(parsed.data);
    else send(parsed.data);
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      <Field
        label="Newest version"
        hint="Set it when the release has reached everyone on Google Play, not before."
        error={errors.latest}
      >
        {(p) => <Input {...p} value={f.latest} placeholder="1.1.0" onChange={set('latest')} />}
      </Field>
      <Field
        label="Oldest allowed version"
        hint="Older apps can't be used. Raise it only when an old app would do harm."
        error={errors.minimum}
      >
        {(p) => <Input {...p} value={f.minimum} placeholder="1.0.0" onChange={set('minimum')} />}
      </Field>
      <div className="sm:col-span-2">
        <Field label="Google Play link" error={errors.storeUrl}>
          {(p) => <Input {...p} value={f.storeUrl} onChange={set('storeUrl')} />}
        </Field>
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" loading={save.isPending && !confirm}>
          Save
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent
          title={`Stop apps older than ${confirm?.minimum ?? ''}?`}
          description="Everyone with an older app, at every school, can't use it until they update from Google Play. They can still use the website."
        >
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              loading={save.isPending}
              onClick={() => confirm && send(confirm)}
            >
              Stop older apps
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </form>
  );
}
