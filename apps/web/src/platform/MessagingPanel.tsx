import { useState, type FormEvent } from 'react';
import { MessageSquareText } from 'lucide-react';
import {
  formatPaise,
  paiseToInput,
  parseRupees,
  type MessagingMode,
  type MessagingView,
} from '@usms/shared';
import { Badge, Button, Card, ErrorState, Field, Input, Skeleton, toast } from '@usms/ui';
import { ApiError } from '../lib/api';
import { useMessaging, useMessagingActions } from './api';

const message = (err: unknown) =>
  err instanceof ApiError ? err.message : "Can't reach the server. Try again.";
const plural = (n: number, one: string) =>
  `${n.toLocaleString('en-IN')} ${one}${n === 1 ? '' : 's'}`;

/**
 * Messages on EakPustak's account for one school: billed per SMS part / email (monthly usage
 * invoice) or prepaid credits. Without a plan the school sends only on its own accounts.
 */
export function MessagingPanel({ schoolId }: { schoolId: string }) {
  const q = useMessaging(schoolId);
  if (q.isPending) return <Skeleton className="h-40" />;
  if (q.isError) return <ErrorState detail={message(q.error)} onRetry={() => void q.refetch()} />;
  return <MessagingCard schoolId={schoolId} v={q.data} />;
}

function MessagingCard({ schoolId, v }: { schoolId: string; v: MessagingView }) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const { remove } = useMessagingActions(schoolId);
  const m = v.month;
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquareText className="size-4 text-muted" />
          <h3 className="font-semibold">Messages on EakPustak’s account</h3>
        </div>
        <Badge tone={v.plan ? 'success' : 'neutral'}>
          {v.plan ? (v.plan.mode === 'billed' ? 'Billed monthly' : 'Credit packs') : 'Off'}
        </Badge>
      </div>
      <p className="text-sm text-muted">
        {v.plan
          ? v.plan.mode === 'billed'
            ? `${formatPaise(v.plan.smsPartPaise)} per SMS part, ${formatPaise(v.plan.emailPaise)} per email, before GST.`
            : `1 credit per SMS part, ${v.plan.emailCredits ? plural(v.plan.emailCredits, 'credit') : 'free'} per email.`
          : 'The school sends only on its own SMS / email accounts (set above). Give it a plan to let it use the platform default.'}
      </p>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div className="flex flex-col">
          <dt className="text-muted">Credits left</dt>
          <dd className="tabular font-medium">{v.creditsLeft.toLocaleString('en-IN')}</dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-muted">This month ({m.month})</dt>
          <dd className="tabular">
            {plural(m.sms.units, 'SMS part')} · {plural(m.email.units, 'email')}
            {m.sms.amountPaise + m.email.amountPaise
              ? ` · ${formatPaise(m.sms.amountPaise + m.email.amountPaise)}`
              : ''}
            {m.sms.credits + m.email.credits
              ? ` · ${plural(m.sms.credits + m.email.credits, 'credit')}`
              : ''}
          </dd>
        </div>
      </dl>
      {editing ? (
        <PlanForm schoolId={schoolId} v={v} onDone={() => setEditing(false)} />
      ) : adding ? (
        <CreditsForm schoolId={schoolId} onDone={() => setAdding(false)} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            {v.plan ? 'Change plan' : 'Set up a plan'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            Add credits
          </Button>
          {v.plan ? (
            <Button
              variant="ghost"
              size="sm"
              loading={remove.isPending}
              onClick={() =>
                remove.mutate(undefined, {
                  onSuccess: () => toast.success('Plan removed; credits kept'),
                  onError: (e) => toast.error(message(e)),
                })
              }
            >
              Remove plan
            </Button>
          ) : null}
        </div>
      )}
      {v.credits.length ? (
        <div className="flex flex-col gap-1">
          <h4 className="text-sm font-medium">Packs and corrections</h4>
          <ul className="divide-y divide-border text-sm">
            {v.credits.map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-2 py-1.5">
                <span>
                  <span className="tabular font-medium">
                    {c.credits > 0 ? '+' : ''}
                    {c.credits.toLocaleString('en-IN')}
                  </span>{' '}
                  {c.kind === 'pack' ? 'pack' : 'correction'}
                  {c.pricePaise !== null ? ` · paid ${formatPaise(c.pricePaise)}` : ''}
                  {c.reference ? ` · ${c.reference}` : ''}
                  {c.note ? ` · ${c.note}` : ''}
                </span>
                <span className="text-xs text-muted">{c.createdAt.slice(0, 10)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}

function PlanForm({
  schoolId,
  v,
  onDone,
}: {
  schoolId: string;
  v: MessagingView;
  onDone: () => void;
}) {
  const { save } = useMessagingActions(schoolId);
  const [mode, setMode] = useState<MessagingMode>(v.plan?.mode ?? 'credits');
  const [sms, setSms] = useState(v.plan ? paiseToInput(v.plan.smsPartPaise) : '');
  const [email, setEmail] = useState(v.plan ? paiseToInput(v.plan.emailPaise) : '');
  const [emailCredits, setEmailCredits] = useState(String(v.plan?.emailCredits ?? 0));
  const [note, setNote] = useState(v.plan?.note ?? '');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const smsPartPaise = mode === 'billed' ? parseRupees(sms || '0') : 0;
    const emailPaise = mode === 'billed' ? parseRupees(email || '0') : 0;
    if (smsPartPaise === null || emailPaise === null)
      return setError('Enter prices in rupees, e.g. 0.25');
    save.mutate(
      {
        mode,
        smsPartPaise,
        emailPaise,
        emailCredits: mode === 'credits' ? Number(emailCredits) || 0 : 0,
        note: note.trim() || null,
      },
      {
        onSuccess: () => {
          toast.success('Messaging plan saved');
          onDone();
        },
        onError: (err) => setError(message(err)),
      },
    );
  };

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-[var(--radius-input)] border border-border p-4"
    >
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="How the school pays">
        {(
          [
            ['credits', 'Credit packs (prepaid)'],
            ['billed', 'Billed monthly'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={mode === k}
            onClick={() => setMode(k)}
            className={`min-h-10 rounded-[var(--radius-input)] border px-3 text-sm focus-visible:outline-none focus-visible:shadow-focus ${
              mode === k
                ? 'border-brand bg-brand/10 font-medium'
                : 'border-border text-muted hover:text-text'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === 'billed' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="₹ per SMS part" hint="Before GST, e.g. 0.25">
            {(p) => (
              <Input
                {...p}
                value={sms}
                inputMode="decimal"
                onChange={(e) => setSms(e.target.value)}
              />
            )}
          </Field>
          <Field label="₹ per email" hint="Before GST">
            {(p) => (
              <Input
                {...p}
                value={email}
                inputMode="decimal"
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </Field>
        </div>
      ) : (
        <Field label="Credits per email" hint="An SMS part is always 1 credit. 0 = email free.">
          {(p) => (
            <Input
              {...p}
              value={emailCredits}
              inputMode="numeric"
              onChange={(e) => setEmailCredits(e.target.value.replace(/\D/g, ''))}
            />
          )}
        </Field>
      )}
      <Field label="Note" hint="Optional, e.g. what sales agreed">
        {(p) => (
          <Input {...p} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        )}
      </Field>
      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" loading={save.isPending}>
          Save plan
        </Button>
      </div>
    </form>
  );
}

function CreditsForm({ schoolId, onDone }: { schoolId: string; onDone: () => void }) {
  const { credits } = useMessagingActions(schoolId);
  const [kind, setKind] = useState<'pack' | 'adjust'>('pack');
  const [count, setCount] = useState('');
  const [price, setPrice] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const n = Number(count);
    if (!Number.isInteger(n) || n === 0) return setError('Enter the number of credits');
    const pricePaise = kind === 'pack' && price ? parseRupees(price) : null;
    if (kind === 'pack' && price && pricePaise === null)
      return setError('Enter the amount in rupees');
    credits.mutate(
      {
        kind,
        credits: n,
        pricePaise,
        reference: reference.trim() || null,
        note: note.trim() || null,
      },
      {
        onSuccess: () => {
          toast.success(kind === 'pack' ? 'Credits added' : 'Correction recorded');
          onDone();
        },
        onError: (err) => setError(message(err)),
      },
    );
  };

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-[var(--radius-input)] border border-border p-4"
    >
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Pack or correction">
        {(
          [
            ['pack', 'Pack bought'],
            ['adjust', 'Correction'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={`min-h-10 rounded-[var(--radius-input)] border px-3 text-sm focus-visible:outline-none focus-visible:shadow-focus ${
              kind === k
                ? 'border-brand bg-brand/10 font-medium'
                : 'border-border text-muted hover:text-text'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Credits"
          hint={kind === 'adjust' ? 'Negative to take credits away' : undefined}
        >
          {(p) => (
            <Input
              {...p}
              value={count}
              inputMode="numeric"
              onChange={(e) =>
                setCount(e.target.value.replace(kind === 'pack' ? /\D/g : /[^\d-]/g, ''))
              }
            />
          )}
        </Field>
        {kind === 'pack' ? (
          <Field label="Amount paid (₹)" hint="Optional, for the record">
            {(p) => (
              <Input
                {...p}
                value={price}
                inputMode="decimal"
                onChange={(e) => setPrice(e.target.value)}
              />
            )}
          </Field>
        ) : null}
      </div>
      {kind === 'pack' ? (
        <Field label="Reference" hint="UTR / receipt no., optional">
          {(p) => (
            <Input
              {...p}
              value={reference}
              maxLength={100}
              onChange={(e) => setReference(e.target.value)}
            />
          )}
        </Field>
      ) : null}
      <Field label={kind === 'adjust' ? 'Why' : 'Note'}>
        {(p) => (
          <Input {...p} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        )}
      </Field>
      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" loading={credits.isPending}>
          {kind === 'pack' ? 'Add credits' : 'Record correction'}
        </Button>
      </div>
    </form>
  );
}
