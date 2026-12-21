import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, LogOut, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { TwoStepView } from '@usms/shared';
import { Badge, Button, Card, Field, Input, Logo, Skeleton, toast } from '@usms/ui';
import { api, unwrap } from '../../lib/api';
import { bootstrapKey } from '../../lib/bootstrap';
import { formatDate } from '../../lib/format';
import { saveBlob } from '../../lib/documents';

const KEY = ['me', 'two-step'] as const;
const useTwoStep = () =>
  useQuery({ queryKey: KEY, queryFn: () => unwrap(api.GET('/api/v1/me/two-step')) });

function ErrorText({ error }: { error: Error | null }) {
  return error ? (
    <p
      role="alert"
      className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
    >
      {error.message}
    </p>
  ) : null;
}

function CodeField({
  value,
  onChange,
  label,
  hint,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      {(p) => (
        <Input
          {...p}
          autoComplete="one-time-code"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={20}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

/** The recovery codes, shown once. */
function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = codes.join('\n');
  const download = () =>
    void saveBlob(new Blob([`${text}\n`], { type: 'text/plain' }), 'gurukul-recovery-codes.txt');
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <h2 className="font-semibold">Keep these recovery codes</h2>
        <p className="text-sm text-muted">
          If you don’t have your phone, sign in with one of these instead. Each works once. They are
          shown only now, so keep them somewhere safe that isn’t your phone.
        </p>
      </div>
      <ul className="grid grid-cols-2 gap-2 rounded-[var(--radius-input)] border border-border bg-surface-2 p-3 font-mono text-sm">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(() => toast.success('Copied'))
          }
        >
          <Copy /> Copy
        </Button>
        <Button size="sm" variant="outline" onClick={download}>
          <Download /> Download
        </Button>
      </div>
      <Button variant="primary" onClick={onDone}>
        I’ve saved them
      </Button>
    </div>
  );
}

/** Scan, type the first code, keep the recovery codes. */
export function TwoStepSetup({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const setup = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/me/two-step/setup')),
  });
  const enable = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/me/two-step/enable', { body: { code } })),
  });
  const uri = setup.data?.uri;
  useEffect(() => {
    // Loaded when a code is drawn: the QR maker was 21 kB of every first page (UX-022).
    if (uri)
      void import('qrcode')
        .then(({ default: QRCode }) => QRCode.toDataURL(uri, { margin: 1, width: 200 }))
        .then(setQr);
  }, [uri]);

  if (enable.data)
    return (
      <RecoveryCodes
        codes={enable.data.recoveryCodes}
        onDone={() => {
          void qc.invalidateQueries({ queryKey: bootstrapKey });
          void qc.invalidateQueries({ queryKey: KEY });
          onDone();
        }}
      />
    );
  if (!setup.data)
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          You’ll need an authenticator app on your phone, such as Google Authenticator or Microsoft
          Authenticator. It shows a new 6-digit code every 30 seconds.
        </p>
        <ErrorText error={setup.error} />
        <Button variant="primary" loading={setup.isPending} onClick={() => setup.mutate()}>
          Set up
        </Button>
      </div>
    );
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        enable.mutate();
      }}
    >
      <p className="text-sm text-muted">
        Scan this with the app, or type the key into it. Then enter the code it shows.
      </p>
      <div className="flex flex-wrap items-center gap-4">
        {qr ? (
          <img
            src={qr}
            alt="QR code for the authenticator app"
            className="size-40 rounded-md bg-white p-1"
          />
        ) : (
          <Skeleton className="size-40" />
        )}
        <code className="break-all rounded-md bg-surface-2 px-2 py-1 font-mono text-xs">
          {setup.data.secret.replace(/(.{4})/g, '$1 ').trim()}
        </code>
      </div>
      <CodeField label="6-digit code from the app" value={code} onChange={setCode} />
      <ErrorText error={enable.error} />
      <Button type="submit" variant="primary" loading={enable.isPending} disabled={code.length < 6}>
        Turn on
      </Button>
    </form>
  );
}

/**
 * Shown before the app to people whose role needs two-step sign-in (ADR-027): at every sign-in
 * during the grace period, when it can be put off, and always once that is over.
 */
export function TwoStepScreen({
  dueAt,
  onDone,
  onSkip,
  onSignOut,
}: {
  dueAt: string;
  onDone: () => void;
  onSkip: () => void;
  onSignOut: () => void;
}) {
  const over = Date.parse(dueAt) <= Date.now();
  const mine = useTwoStep();
  const off = mine.data?.available === false;
  useEffect(() => {
    if (off) onSkip();
  }, [off, onSkip]);
  return (
    <div className="grid min-h-dvh place-items-center bg-bg px-4 py-10">
      <main className="flex w-full max-w-[440px] flex-col gap-6">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2.5">
            <Logo />
            <span className="text-[1.071rem] font-semibold">EakPustak Gurukul</span>
          </span>
          <Button variant="ghost" size="sm" onClick={onSignOut}>
            <LogOut /> Sign out
          </Button>
        </div>
        <Card className="flex flex-col gap-5 p-6">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-xl font-semibold">Protect your account</h1>
            <p className="text-sm text-muted">
              {over
                ? 'Your role can change the school’s money and records, so it needs a code from your phone as well as your password. Set it up to continue.'
                : `Your role can change the school’s money and records, so it will need a code from your phone as well as your password from ${formatDate(dueAt.slice(0, 10))}.`}
            </p>
          </div>
          <TwoStepSetup onDone={onDone} />
          {over ? null : (
            <Button variant="ghost" onClick={onSkip}>
              Not now
            </Button>
          )}
        </Card>
      </main>
    </div>
  );
}

/** Account menu → Two-step sign-in. */
export function TwoStepPanel({ onClose }: { onClose: () => void }) {
  const mine = useTwoStep();
  if (mine.error) return <ErrorText error={mine.error} />;
  if (!mine.data) return <Skeleton className="h-32" />;
  if (!mine.data.available)
    return (
      <p className="text-sm text-muted">
        Two-step sign-in isn’t ready on this server yet. Ask EakPustak support.
      </p>
    );
  return mine.data.enabled ? <Manage view={mine.data} /> : <TwoStepSetup onDone={onClose} />;
}

function Manage({ view }: { view: TwoStepView }) {
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const refresh = () => {
    setCode('');
    void qc.invalidateQueries({ queryKey: KEY });
    void qc.invalidateQueries({ queryKey: bootstrapKey });
  };
  const fresh = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/me/two-step/recovery-codes', { body: { code } })),
    onSuccess: refresh,
  });
  const off = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/me/two-step/disable', { body: { code } })),
    onSuccess: () => {
      refresh();
      toast.success('Two-step sign-in is off');
    },
  });
  if (fresh.data)
    return <RecoveryCodes codes={fresh.data.recoveryCodes} onDone={() => fresh.reset()} />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 text-sm">
        <ShieldCheck className="size-4 text-muted" aria-hidden />
        <Badge tone="success">On</Badge>
        <span className="text-muted">
          {view.recoveryCodesLeft} recovery {view.recoveryCodesLeft === 1 ? 'code' : 'codes'} left
        </span>
      </div>
      <CodeField
        label="Code from your app"
        hint="Or a recovery code. Needed for either change below."
        value={code}
        onChange={setCode}
      />
      <ErrorText error={fresh.error ?? off.error} />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          loading={fresh.isPending}
          disabled={code.length < 6}
          onClick={() => {
            off.reset();
            fresh.mutate();
          }}
        >
          New recovery codes
        </Button>
        {view.required ? null : (
          <Button
            variant="ghost"
            loading={off.isPending}
            disabled={code.length < 6}
            onClick={() => {
              fresh.reset();
              off.mutate();
            }}
          >
            Turn off
          </Button>
        )}
      </div>
      {view.required ? (
        <p className="text-sm text-muted">Your role needs this, so it can’t be turned off.</p>
      ) : null}
    </div>
  );
}
