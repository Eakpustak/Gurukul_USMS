import { useEffect, useState, type FormEvent } from 'react';
import { GST_STATES, type BillingSettings } from '@usms/shared';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  Input,
  RequestIdChip,
  Skeleton,
  inputClass,
  toast,
} from '@usms/ui';
import { ApiError } from '../lib/api';
import { useBillingSettings, useSaveBillingSettings } from './api';

/**
 * EakPustak's invoice details (ADR-026 (5)): legal name, GSTIN, state, address, GST rate and SAC.
 * No default rate or SAC: invoices can't be raised until an operator saves these.
 */

const fieldError = (err: unknown, path: string) =>
  err instanceof ApiError
    ? (err.problem.errors as Array<{ path: string; message: string }> | undefined)?.find(
        (e) => e.path === path,
      )?.message
    : undefined;

/** "18" / "18.5" → basis points, or null. */
const percentToBp = (v: string) => {
  const m = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(v.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
};
const bpToPercent = (bp: number) => String(bp / 100);

const FIELDS = [
  'legalName',
  'gstin',
  'stateCode',
  'address',
  'email',
  'gstRateBp',
  'sac',
  'messagingSac',
  'invoicePrefix',
];

export function InvoiceDetailsCard() {
  const q = useBillingSettings();
  const [editing, setEditing] = useState(false);
  if (q.isPending) return <Skeleton className="h-28" />;
  if (q.isError)
    return (
      <ErrorState
        detail={q.error instanceof ApiError ? q.error.message : "Can't reach the server."}
        onRetry={() => void q.refetch()}
      />
    );
  const s = q.data.settings;
  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="flex items-center gap-2 font-medium">
          Invoice details
          {s ? null : <Badge tone="warning">Not set</Badge>}
        </h2>
        {editing ? null : (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            {s ? 'Edit' : 'Set up'}
          </Button>
        )}
      </div>
      <div className="px-4 py-4">
        {editing ? (
          <SettingsForm settings={s} onDone={() => setEditing(false)} />
        ) : s ? (
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-muted">Supplier</dt>
            <dd>
              {s.legalName}
              <span className="block text-muted">{s.address}</span>
            </dd>
            <dt className="text-muted">GSTIN</dt>
            <dd className="font-mono">
              {s.gstin}{' '}
              <span className="font-sans text-muted">
                · {GST_STATES[s.stateCode as keyof typeof GST_STATES]}
              </span>
            </dd>
            <dt className="text-muted">GST</dt>
            <dd>
              {bpToPercent(s.gstRateBp)} % · SAC {s.sac}
            </dd>
            <dt className="text-muted">Messaging SAC</dt>
            <dd>
              {s.messagingSac ?? (
                <span className="text-muted">Not set: no monthly messaging invoices</span>
              )}
            </dd>
            <dt className="text-muted">Invoice numbers</dt>
            <dd className="font-mono">{s.invoicePrefix}/26-27/0001</dd>
          </dl>
        ) : (
          <p className="text-sm text-muted">
            EakPustak's legal name, GSTIN, address, the GST rate and the SAC go on every invoice. No
            invoice can be raised until they're set.
          </p>
        )}
      </div>
    </Card>
  );
}

function SettingsForm({ settings, onDone }: { settings: BillingSettings; onDone: () => void }) {
  const save = useSaveBillingSettings();
  const [f, setF] = useState({
    legalName: '',
    gstin: '',
    stateCode: '',
    address: '',
    email: '',
    rate: '',
    sac: '',
    messagingSac: '',
    invoicePrefix: '',
  });
  const [rateError, setRateError] = useState<string>();
  useEffect(() => {
    if (settings)
      setF({
        legalName: settings.legalName,
        gstin: settings.gstin,
        stateCode: settings.stateCode,
        address: settings.address,
        email: settings.email ?? '',
        rate: bpToPercent(settings.gstRateBp),
        sac: settings.sac,
        messagingSac: settings.messagingSac ?? '',
        invoicePrefix: settings.invoicePrefix,
      });
  }, [settings]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  const err = (k: string) => fieldError(save.error, k);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const gstRateBp = percentToBp(f.rate);
    if (gstRateBp === null) {
      setRateError('A percentage, like 18');
      return;
    }
    setRateError(undefined);
    const { rate: _rate, ...rest } = f;
    save.mutate(
      { ...rest, gstRateBp },
      {
        onSuccess: () => {
          toast.success('Invoice details saved');
          onDone();
        },
      },
    );
  };
  const other = save.error && !FIELDS.some((k) => err(k)) ? save.error : null;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Legal name" error={err('legalName')}>
          {(p) => <Input {...p} autoFocus value={f.legalName} onChange={set('legalName')} />}
        </Field>
        <Field label="Billing email" hint="Optional, printed on invoices" error={err('email')}>
          {(p) => <Input {...p} type="email" value={f.email} onChange={set('email')} />}
        </Field>
        <Field label="GSTIN" error={err('gstin')}>
          {(p) => (
            <Input
              {...p}
              className="font-mono uppercase"
              maxLength={15}
              value={f.gstin}
              onChange={set('gstin')}
            />
          )}
        </Field>
        <Field label="State" error={err('stateCode')}>
          {(p) => (
            <select {...p} className={inputClass} value={f.stateCode} onChange={set('stateCode')}>
              <option value="">Choose…</option>
              {Object.entries(GST_STATES).map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Field label="Registered address" error={err('address')}>
        {(p) => <Input {...p} value={f.address} onChange={set('address')} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="GST rate (%)" error={rateError ?? err('gstRateBp')}>
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              className="tabular-nums"
              value={f.rate}
              onChange={set('rate')}
            />
          )}
        </Field>
        <Field label="SAC" hint="6 digits, confirm with your CA" error={err('sac')}>
          {(p) => (
            <Input
              {...p}
              inputMode="numeric"
              maxLength={6}
              className="font-mono"
              value={f.sac}
              onChange={set('sac')}
            />
          )}
        </Field>
        <Field
          label="Messaging SAC"
          hint="For monthly SMS / email invoices; leave empty for none"
          error={err('messagingSac')}
        >
          {(p) => (
            <Input
              {...p}
              inputMode="numeric"
              maxLength={6}
              className="font-mono"
              value={f.messagingSac}
              onChange={set('messagingSac')}
            />
          )}
        </Field>
        <Field
          label="Invoice prefix"
          hint={`${(f.invoicePrefix || 'EP').toUpperCase()}/26-27/0001`}
          error={err('invoicePrefix')}
        >
          {(p) => (
            <Input
              {...p}
              maxLength={5}
              className="font-mono uppercase"
              value={f.invoicePrefix}
              onChange={set('invoicePrefix')}
            />
          )}
        </Field>
      </div>
      {other ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm"
        >
          <p>{other instanceof ApiError ? other.message : "Can't reach the server."}</p>
          {other instanceof ApiError && other.requestId ? (
            <RequestIdChip id={other.requestId} />
          ) : null}
        </div>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" loading={save.isPending}>
          Save
        </Button>
      </div>
    </form>
  );
}
