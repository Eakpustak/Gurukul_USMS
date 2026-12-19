import { Link } from '@tanstack/react-router';
import { Copy, Globe, Printer } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  FEES_FLAGS,
  FEES_PERMISSIONS,
  GATEWAY_KEY_LABEL,
  GATEWAY_LABEL,
  GATEWAYS_AVAILABLE,
  formatPaise,
  formatPercentBp,
  paiseToInput,
  parsePercent,
  parseRupees,
  type GatewayProvider,
  type OnlineFeeRule,
  type OnlineOrderList,
  type OnlineOrderStatus,
} from '@usms/shared';
import {
  cn,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  inputClass,
  Skeleton,
  toast,
} from '@usms/ui';
import { ApiError } from '../../../lib/api';
import { useCan } from '../../../lib/bootstrap';
import { formatIst } from '../../../lib/format';
import {
  useCheckOnlineKeys,
  useOnlineOrders,
  useOnlineSettings,
  useSaveOnlineSettings,
} from '../api';
import { publicUrl } from '../../../lib/address';

const RECEIPT: string = '/fees/receipts/$id';
const MODULES_PAGE: string = '/modules';

type FeeKind = 'none' | 'percent' | 'flat';

/** Fees → Online payments (slice 11): the school's gateway and what parents paid online. */
export default function OnlinePaymentsPage() {
  const canManage = useCan(FEES_PERMISSIONS.gatewayManage);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-[2rem] font-semibold">Online payments</h1>
        <p className="max-w-2xl text-muted">
          Parents pay whole installments from the app through the school's payment gateway. Each
          payment gets a receipt from the same series as the counter.
        </p>
      </header>
      {canManage ? <GatewayCard /> : null}
      <Attempts />
    </div>
  );
}

/** What to set on each gateway's dashboard for the webhook URL. */
const WEBHOOK_HELP: Record<GatewayProvider, string> = {
  razorpay:
    'Webhook URL for the Razorpay dashboard (events: payment.captured, order.paid, payment.failed, refund.processed, refund.failed)',
  cashfree:
    'Webhook URL for the Cashfree dashboard, Developers → Webhooks (payment success, failed, user dropped; refund status)',
  phonepe:
    'Webhook URL for the PhonePe dashboard, with the same username and password (events: checkout.order.completed, checkout.order.failed, pg.refund.completed, pg.refund.failed)',
};

function feeText(r: OnlineFeeRule | null) {
  if (!r) return 'The school pays the gateway charges; parents pay exactly the fees.';
  return r.kind === 'flat'
    ? `Parents pay ${formatPaise(r.amountPaise)} on top of each online payment.`
    : `Parents pay ${formatPercentBp(r.basisPoints)} on top of each online payment (rounded down to the paisa).`;
}

function GatewayCard() {
  const q = useOnlineSettings();
  const save = useSaveOnlineSettings();
  const check = useCheckOnlineKeys();
  const canFlags = useCan('system:flag:manage');
  const [editing, setEditing] = useState(false);
  const [provider, setProvider] = useState<GatewayProvider>('razorpay');
  const [sandbox, setSandbox] = useState(true);
  const [clientVersion, setClientVersion] = useState('1');
  const [keyId, setKeyId] = useState('');
  const [keySecret, setKeySecret] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [feeKind, setFeeKind] = useState<FeeKind>('none');
  const [feeValue, setFeeValue] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const s = q.data;

  useEffect(() => {
    if (!editing || !s) return;
    setProvider(s.provider ?? 'razorpay');
    setSandbox(s.provider ? s.testMode : true);
    setClientVersion(String(s.clientVersion ?? 1));
    setKeyId(s.keyId ?? '');
    setKeySecret('');
    setWebhookSecret('');
    setFeeKind(s.onlineFee?.kind ?? 'none');
    setFeeValue(
      s.onlineFee?.kind === 'flat'
        ? paiseToInput(s.onlineFee.amountPaise)
        : s.onlineFee?.kind === 'percent'
          ? String(s.onlineFee.basisPoints / 100)
          : '',
    );
    setErrors({});
  }, [editing, s]);

  if (q.isError)
    return (
      <Card className="p-5">
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      </Card>
    );
  if (!s) return <Skeleton className="h-40" />;

  const webhookUrl = s.webhookPath ? publicUrl(s.webhookPath) : null;
  // Changing gateway: the saved secrets belong to the old one.
  const sameGateway = provider === s.provider;
  const hasKeySecret = sameGateway && s.hasKeySecret;
  const hasWebhookSecret = sameGateway && s.hasWebhookSecret;
  const labels = GATEWAY_KEY_LABEL[provider];
  const live = s.ready && s.flagOn && s.parentViewOn;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    let onlineFee: OnlineFeeRule | null = null;
    if (feeKind === 'flat') {
      const p = parseRupees(feeValue);
      if (!p) local.onlineFee = 'Enter rupees, like 10';
      else onlineFee = { kind: 'flat', amountPaise: p };
    } else if (feeKind === 'percent') {
      const bp = parsePercent(feeValue);
      if (!bp) local.onlineFee = 'Enter a percentage, like 1.5';
      else onlineFee = { kind: 'percent', basisPoints: bp };
    }
    if (!hasKeySecret && !keySecret.trim())
      local.keySecret = `Enter the ${labels.secret.toLowerCase()}`;
    if (provider !== 'cashfree' && !hasWebhookSecret && !webhookSecret.trim())
      local.webhookSecret =
        provider === 'phonepe' ? 'Enter the webhook username:password' : 'Enter the webhook secret';
    const version = Number(clientVersion);
    if (provider === 'phonepe' && !(Number.isInteger(version) && version >= 1 && version <= 999))
      local.clientVersion = 'A whole number, like 1';
    if (Object.keys(local).length) return setErrors(local);
    save.mutate(
      {
        provider,
        keyId: keyId.trim(),
        keySecret,
        webhookSecret: provider === 'cashfree' ? '' : webhookSecret,
        sandbox,
        clientVersion: provider === 'phonepe' ? version : null,
        onlineFee,
      },
      {
        onSuccess: () => {
          toast.success('Gateway saved');
          setEditing(false);
        },
        onError: (err) => {
          const list = (err instanceof ApiError ? (err.problem.errors ?? []) : []) as Array<{
            path?: string;
            message: string;
          }>;
          const fe = Object.fromEntries(
            list.map((x) => [
              String(x.path ?? '')
                .replace(/^\/?(body\.)?/, '')
                .split('.')[0],
              x.message,
            ]),
          );
          setErrors(Object.keys(fe).length ? fe : { form: err.message });
        },
      },
    );
  };

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            <Globe className="size-5 text-muted" aria-hidden />
            {s.provider ? GATEWAY_LABEL[s.provider] : 'Payment gateway'}
            <Badge tone={live ? 'success' : 'outline'}>{live ? 'Parents can pay' : 'Off'}</Badge>
            {s.testMode ? <Badge tone="warning">Test keys: no real money</Badge> : null}
          </h2>
          <p className="text-sm text-muted">
            {s.keyId ? (
              <>
                {s.provider ? GATEWAY_KEY_LABEL[s.provider].id : 'Key id'}{' '}
                <code className="font-mono text-xs">{s.keyId}</code>
                {s.ready ? '' : ' · secrets missing'}
              </>
            ) : (
              'Not set up. Choose Razorpay, Cashfree or PhonePe PG.'
            )}
          </p>
          <p className="text-sm text-muted">{feeText(s.onlineFee)}</p>
          {!s.flagOn || !s.parentViewOn ? (
            <p className="text-sm text-muted">
              Parents see this once{' '}
              {[!s.parentViewOn && FEES_FLAGS.parentView, !s.flagOn && FEES_FLAGS.onlinePayments]
                .filter(Boolean)
                .map((f, i) => (
                  <span key={String(f)}>
                    {i ? ' and ' : ''}
                    <code className="font-mono text-xs">{f}</code>
                  </span>
                ))}{' '}
              {canFlags ? (
                <>
                  are on in{' '}
                  <Link to={MODULES_PAGE} className="underline">
                    Modules
                  </Link>
                  .
                </>
              ) : (
                'are turned on by an administrator.'
              )}
            </p>
          ) : null}
          {!s.canStoreSecrets ? (
            <p role="alert" className="text-sm text-danger">
              The server can't store gateway keys yet (SECRETS_KEY isn't set). Ask your
              administrator.
            </p>
          ) : null}
        </div>
        {!editing ? (
          <div className="flex flex-wrap gap-2">
            {s.ready ? (
              <Button
                size="sm"
                variant="ghost"
                loading={check.isPending}
                onClick={() =>
                  check.mutate(undefined, {
                    onSuccess: (r) =>
                      r.ok
                        ? toast.success(r.message)
                        : toast.error('Keys not working', { description: r.message }),
                    onError: (err) => toast.error('Not checked', { description: err.message }),
                  })
                }
              >
                Check keys
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              {s.keyId ? 'Change' : 'Set up a gateway'}
            </Button>
          </div>
        ) : null}
      </div>

      {webhookUrl ? (
        <div className="flex flex-col gap-1 rounded-[var(--radius-input)] bg-surface-2 p-3 text-sm">
          <span className="text-muted">{s.provider ? WEBHOOK_HELP[s.provider] : null}</span>
          <span className="flex items-center gap-2">
            <code className="min-w-0 break-all font-mono text-xs">{webhookUrl}</code>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Copy webhook URL"
              onClick={() =>
                void navigator.clipboard.writeText(webhookUrl).then(() => toast.success('Copied'))
              }
            >
              <Copy />
            </Button>
          </span>
        </div>
      ) : null}

      {editing ? (
        <form
          onSubmit={submit}
          noValidate
          className="flex flex-col gap-4 border-t border-border pt-4"
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Gateway" error={errors.provider}>
              {(p) => (
                <select
                  {...p}
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as GatewayProvider)}
                  className={inputClass}
                >
                  {GATEWAYS_AVAILABLE.map((g) => (
                    <option key={g} value={g}>
                      {GATEWAY_LABEL[g]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {provider !== 'razorpay' ? (
              <Field
                label="Account"
                error={errors.sandbox}
                hint={sandbox ? 'Sandbox: test payments, no real money' : 'Live: real money'}
              >
                {(p) => (
                  <select
                    {...p}
                    value={sandbox ? 'sandbox' : 'live'}
                    onChange={(e) => setSandbox(e.target.value === 'sandbox')}
                    className={inputClass}
                  >
                    <option value="sandbox">Sandbox (test)</option>
                    <option value="live">Live</option>
                  </select>
                )}
              </Field>
            ) : null}
            {provider === 'phonepe' ? (
              <Field
                label="Client version"
                error={errors.clientVersion}
                hint="From PhonePe's dashboard, with the client id"
              >
                {(p) => (
                  <Input
                    {...p}
                    inputMode="numeric"
                    className="text-right tabular"
                    value={clientVersion}
                    onChange={(e) => setClientVersion(e.target.value)}
                  />
                )}
              </Field>
            ) : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label={labels.id}
              error={errors.keyId}
              hint={provider === 'razorpay' ? 'rzp_test_… or rzp_live_…' : undefined}
            >
              {(p) => (
                <Input
                  {...p}
                  autoComplete="off"
                  className="font-mono"
                  value={keyId}
                  onChange={(e) => setKeyId(e.target.value)}
                />
              )}
            </Field>
            <Field
              label={labels.secret}
              error={errors.keySecret}
              hint={hasKeySecret ? 'Saved. Leave empty to keep it.' : undefined}
            >
              {(p) => (
                <Input
                  {...p}
                  type="password"
                  autoComplete="new-password"
                  value={keySecret}
                  onChange={(e) => setKeySecret(e.target.value)}
                />
              )}
            </Field>
            {provider !== 'cashfree' ? (
              <Field
                label={provider === 'phonepe' ? 'Webhook username:password' : 'Webhook secret'}
                error={errors.webhookSecret}
                hint={
                  hasWebhookSecret
                    ? 'Saved. Leave empty to keep it.'
                    : provider === 'phonepe'
                      ? 'As set on the webhook in PhonePe, joined by a colon'
                      : 'The secret you set on the webhook in Razorpay'
                }
              >
                {(p) => (
                  <Input
                    {...p}
                    type="password"
                    autoComplete="new-password"
                    value={webhookSecret}
                    onChange={(e) => setWebhookSecret(e.target.value)}
                  />
                )}
              </Field>
            ) : (
              <p className="self-end pb-2 text-sm text-muted">
                Cashfree signs webhooks with the secret key: no webhook secret needed.
              </p>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Gateway charges" error={undefined}>
              {(p) => (
                <select
                  {...p}
                  value={feeKind}
                  onChange={(e) => setFeeKind(e.target.value as FeeKind)}
                  className={inputClass}
                >
                  <option value="none">School pays them</option>
                  <option value="percent">Parents pay a % on top</option>
                  <option value="flat">Parents pay a fixed ₹ on top</option>
                </select>
              )}
            </Field>
            {feeKind !== 'none' ? (
              <Field
                label={feeKind === 'percent' ? 'Convenience fee (%)' : 'Convenience fee (₹)'}
                error={errors.onlineFee}
                hint={feeKind === 'percent' ? 'Up to 5 %, 2 decimals' : 'Up to ₹500'}
              >
                {(p) => (
                  <Input
                    {...p}
                    inputMode="decimal"
                    className="text-right tabular"
                    value={feeValue}
                    onChange={(e) => setFeeValue(e.target.value)}
                  />
                )}
              </Field>
            ) : null}
          </div>
          <p className="text-sm text-muted">
            Secrets are stored encrypted and never shown again. A cancelled online receipt is
            refunded through the gateway, convenience fee included.
          </p>
          {errors.form ? (
            <p role="alert" className="text-sm text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" loading={save.isPending}>
              Save
            </Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
    </Card>
  );
}

const STATUS: Record<
  OnlineOrderStatus | 'abandoned',
  { label: string; tone: 'success' | 'warning' | 'danger' | 'outline' }
> = {
  created: { label: 'Started', tone: 'warning' },
  abandoned: { label: 'Not finished', tone: 'outline' },
  paid: { label: 'Paid', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  mismatch: { label: 'Check amount', tone: 'danger' },
};

function Attempts() {
  const [status, setStatus] = useState<OnlineOrderStatus | ''>('');
  const q = useOnlineOrders(status ? { status } : {});
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Payments by parents</h2>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted">Show</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as OnlineOrderStatus | '')}
            className={cn(inputClass, 'h-9 w-auto')}
          >
            <option value="">All</option>
            <option value="paid">Paid</option>
            <option value="created">Started</option>
            <option value="failed">Failed</option>
            <option value="mismatch">Check amount</option>
          </select>
        </label>
      </div>
      {q.isError ? (
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-32" />
      ) : q.data.data.length === 0 ? (
        <EmptyState icon={<Globe aria-hidden />} title="No online payments yet">
          They appear here as soon as a parent starts paying.
        </EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted">
                <th className="h-9 pr-4 font-medium">Started</th>
                <th className="h-9 pr-4 font-medium">Student</th>
                <th className="h-9 pr-4 font-medium">For</th>
                <th className="h-9 pr-4 text-right font-medium">Paid</th>
                <th className="h-9 pr-4 font-medium">Status</th>
                <th className="h-9 font-medium">
                  <span className="sr-only">Receipt</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {q.data.data.map((o) => (
                <Row key={o.id} o={o} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Row({ o }: { o: OnlineOrderList['data'][number] }) {
  const s = STATUS[o.abandoned ? 'abandoned' : o.status];
  return (
    <tr className="border-b border-border/70 last:border-0">
      <td className="h-12 whitespace-nowrap pr-4 text-xs text-muted">{formatIst(o.createdAt)}</td>
      <td className="pr-4">
        <span className="font-medium">{o.student?.name ?? 'Admission form'}</span>
        <span className="block text-xs text-muted">
          {o.student
            ? `${o.student.admissionNo}${o.student.classLabel ? ` · ${o.student.classLabel}` : ''}`
            : 'Public online form'}
        </span>
      </td>
      <td className="pr-4">{o.installments.join(', ')}</td>
      <td className="whitespace-nowrap pr-4 text-right tabular">
        {formatPaise(o.totalPaise)}
        {o.feePaise ? (
          <span className="block text-xs text-muted">incl. {formatPaise(o.feePaise)} fee</span>
        ) : null}
      </td>
      <td className="pr-4">
        <Badge tone={s.tone}>{s.label}</Badge>
        {o.failureReason ? (
          <span className="block text-xs text-muted">{o.failureReason}</span>
        ) : null}
      </td>
      <td className="whitespace-nowrap text-right">
        {o.receipt ? (
          <Button asChild size="sm" variant="ghost">
            <Link to={RECEIPT} params={{ id: o.receipt.paymentId } as never} target="_blank">
              <Printer /> {o.receipt.receiptNo}
            </Link>
          </Button>
        ) : null}
      </td>
    </tr>
  );
}
