import { useState, type FormEvent } from 'react';
import { BellRing, Mail, MessageSquare, KeyRound, Send } from 'lucide-react';
import { SERVICE_LABEL, type PlatformService, type ServiceKind } from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  Input,
  inputClass,
  Skeleton,
  Switch,
  toast,
  FormActions,
} from '@usms/ui';
import { ApiError } from '../lib/api';
import { useRemoveService, useSaveService, useServices, useTestService } from './api';

const ICON: Record<ServiceKind, typeof Mail> = {
  email: Mail,
  sms: MessageSquare,
  google: KeyRound,
  push: BellRing,
};

const IN_USE: Record<
  PlatformService['inUse'],
  { label: string; tone: 'success' | 'info' | 'neutral' | 'warning' }
> = {
  school: { label: "School's own", tone: 'success' },
  platform: { label: 'Platform default', tone: 'info' },
  env: { label: 'Server settings (.env)', tone: 'neutral' },
  off: { label: 'Not set up', tone: 'warning' },
};

const fieldError = (err: unknown, path: string) =>
  err instanceof ApiError
    ? (err.problem.errors as Array<{ path: string; message: string }> | undefined)?.find(
        (e) => e.path === path,
      )?.message
    : undefined;
const message = (err: unknown) =>
  err instanceof ApiError ? err.message : "Can't reach the server. Try again.";

/**
 * Email, SMS and Google sign-in. Without `schoolId`: the platform default every school uses.
 * With it: that school's own setup, which overrides the default for that school only.
 * Passwords and tokens are write-only: the form never shows them again.
 */
export function ServicesPanel({ schoolId }: { schoolId?: string }) {
  const q = useServices(schoolId);
  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.isError) return <ErrorState detail={message(q.error)} onRetry={() => void q.refetch()} />;
  return (
    <div className="flex flex-col gap-4">
      {q.data.data.map((s) => (
        <ServiceCard key={s.kind} service={s} schoolId={schoolId} />
      ))}
    </div>
  );
}

function ServiceCard({ service, schoolId }: { service: PlatformService; schoolId?: string }) {
  const own = schoolId ? service.school : service.platform;
  const [editing, setEditing] = useState(false);
  const remove = useRemoveService(schoolId);
  const Icon = ICON[service.kind];
  const use = IN_USE[service.inUse];
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon className="size-4 text-muted" aria-hidden />
          <h3 className="font-semibold">{SERVICE_LABEL[service.kind]}</h3>
        </div>
        <Badge tone={use.tone}>In use: {use.label}</Badge>
      </div>
      {!editing ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">
            {own
              ? summary(service.kind, own.settings)
              : schoolId
                ? 'Uses the platform default.'
                : service.kind === 'push'
                  ? 'Phones with the Gurukul app get no notifications yet.'
                  : 'Not set here; the server’s .env settings apply if any.'}
          </p>
          <div className="flex gap-1">
            {own ? (
              <Button
                variant="ghost"
                size="sm"
                loading={remove.isPending}
                onClick={() =>
                  remove.mutate(service.kind, {
                    onSuccess: () =>
                      toast.success(schoolId ? 'Back to the platform default' : 'Removed'),
                    onError: (e) => toast.error(message(e)),
                  })
                }
              >
                {schoolId ? 'Use platform default' : 'Remove'}
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              {own ? 'Edit' : schoolId ? 'Set up for this school' : 'Set up'}
            </Button>
          </div>
        </div>
      ) : (
        <ServiceForm
          kind={service.kind}
          initial={own?.settings ?? {}}
          hasSecret={own?.hasSecret ?? false}
          schoolId={schoolId}
          onDone={() => setEditing(false)}
        />
      )}
      {service.inUse !== 'off' && !editing ? (
        service.kind === 'push' ? (
          <CheckKey />
        ) : service.kind !== 'google' ? (
          <TestSend kind={service.kind} schoolId={schoolId} />
        ) : null
      ) : null}
    </Card>
  );
}

function summary(kind: ServiceKind, s: Record<string, unknown>) {
  if (kind === 'email') return `${String(s.from)} via ${String(s.host)}:${String(s.port)}`;
  if (kind === 'sms') return String(s.url);
  if (kind === 'push') return `Firebase project ${String(s.projectId)}`;
  return String(s.clientId);
}

function ServiceForm({
  kind,
  initial,
  hasSecret,
  schoolId,
  onDone,
}: {
  kind: ServiceKind;
  initial: Record<string, unknown>;
  hasSecret: boolean;
  schoolId?: string;
  onDone: () => void;
}) {
  const save = useSaveService(schoolId);
  const [v, setV] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(initial).map(([k, x]) => [k, String(x)])),
  );
  const [secure, setSecure] = useState(initial.secure !== false);
  const [secret, setSecret] = useState('');
  const set = (k: string) => (e: { target: { value: string } }) =>
    setV((o) => ({ ...o, [k]: e.target.value }));
  const err = (k: string) => fieldError(save.error, `settings.${k}`);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const settings =
      kind === 'email'
        ? {
            host: v.host ?? '',
            port: Number(v.port || (secure ? 465 : 587)),
            secure,
            user: v.user ?? '',
            from: v.from ?? '',
          }
        : kind === 'sms'
          ? { url: v.url ?? '' }
          : kind === 'push'
            ? {}
            : { clientId: v.clientId ?? '' };
    save.mutate(
      { kind, settings, ...(secret ? { secret } : {}) },
      {
        onSuccess: () => {
          toast.success('Saved');
          onDone();
        },
      },
    );
  };

  const secretLabel = kind === 'email' ? 'SMTP password' : 'Token (optional)';
  const onSecret = (e: { target: { value: string } }) => setSecret(e.target.value);
  const secretHint = hasSecret
    ? 'Stored. Leave blank to keep it.'
    : 'Stored encrypted; never shown again.';
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
      {kind === 'email' ? (
        <>
          <Field label="SMTP server" hint="e.g. smtp.zoho.in" error={err('host')}>
            {(p) => <Input {...p} value={v.host ?? ''} onChange={set('host')} />}
          </Field>
          <Field
            label="Port"
            hint={secure ? '465 with TLS' : '587 with STARTTLS'}
            error={err('port')}
            trailing={
              <label className="flex items-center gap-2 text-sm text-muted">
                TLS
                <Switch
                  checked={secure}
                  onCheckedChange={setSecure}
                  aria-label="TLS from the start"
                />
              </label>
            }
          >
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                value={v.port ?? (secure ? '465' : '587')}
                onChange={set('port')}
              />
            )}
          </Field>
          <Field label="Username" error={err('user')}>
            {(p) => <Input {...p} autoComplete="off" value={v.user ?? ''} onChange={set('user')} />}
          </Field>
          <Field label="From" hint='"School name" <no-reply@school.in>' error={err('from')}>
            {(p) => <Input {...p} value={v.from ?? ''} onChange={set('from')} />}
          </Field>
        </>
      ) : kind === 'sms' ? (
        <Field label="Gateway URL" hint="We POST { to, text } as JSON here" error={err('url')}>
          {(p) => <Input {...p} value={v.url ?? ''} onChange={set('url')} />}
        </Field>
      ) : kind === 'push' ? (
        <div className="sm:col-span-2">
          <Field
            label="Key file (JSON)"
            hint={`Firebase → Project settings → Service accounts → Generate new private key. Paste the whole file. ${secretHint}`}
            error={fieldError(save.error, 'secret')}
          >
            {(p) => (
              <textarea
                {...p}
                className={inputClass}
                rows={6}
                autoComplete="off"
                spellCheck={false}
                value={secret}
                onChange={onSecret}
              />
            )}
          </Field>
        </div>
      ) : (
        <Field label="Google client ID" hint="…apps.googleusercontent.com" error={err('clientId')}>
          {(p) => <Input {...p} value={v.clientId ?? ''} onChange={set('clientId')} />}
        </Field>
      )}
      {kind === 'email' || kind === 'sms' ? (
        <Field label={secretLabel} hint={secretHint} error={fieldError(save.error, 'secret')}>
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="new-password"
              value={secret}
              onChange={onSecret}
            />
          )}
        </Field>
      ) : null}
      {save.error && !(save.error instanceof ApiError && save.error.problem.errors) ? (
        <p role="alert" className="text-sm text-danger sm:col-span-2">
          {message(save.error)}
        </p>
      ) : null}
      <FormActions className="sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={save.isPending}>
          Save
        </Button>
      </FormActions>
    </form>
  );
}

/** Asks Firebase whether the key works; no phone is told anything. */
function CheckKey() {
  const test = useTestService();
  return (
    <div className="border-t border-border pt-4">
      <Button
        variant="outline"
        loading={test.isPending}
        onClick={() =>
          test.mutate(
            { kind: 'push' },
            {
              onSuccess: () => toast.success('Firebase accepts the key'),
              onError: (e) => toast.error(message(e)),
            },
          )
        }
      >
        Check the key
      </Button>
    </div>
  );
}

function TestSend({ kind, schoolId }: { kind: 'email' | 'sms'; schoolId?: string }) {
  const test = useTestService(schoolId);
  const [to, setTo] = useState('');
  return (
    <form
      className="flex flex-wrap items-end gap-2 border-t border-border pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        test.mutate(
          { kind, to },
          {
            onSuccess: () => toast.success(`Test sent to ${to}`),
            onError: (er) => toast.error(message(er)),
          },
        );
      }}
    >
      <div className="min-w-56 flex-1">
        <Field label={kind === 'email' ? 'Send a test email to' : 'Send a test SMS to'}>
          {(p) => (
            <Input
              {...p}
              type={kind === 'email' ? 'email' : 'tel'}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          )}
        </Field>
      </div>
      <Button
        type="submit"
        variant="outline"
        loading={test.isPending}
        disabled={to.trim().length < 5}
      >
        <Send aria-hidden /> Send test
      </Button>
    </form>
  );
}
