import { Link } from '@tanstack/react-router';
import { Mail, MessageSquareText, Plus, Pencil, Send, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  DLT_VAR,
  DLT_VAR_MAX,
  MESSAGE_CHANNEL_LABEL,
  NOTICE_BODY_MAX,
  SLOT_KINDS,
  SLOT_KIND_LABEL,
  dltSlots,
  formatPaise,
  type MessageAudience,
  type MessageChannel,
  type MessageChannels,
  type MessagePreview,
  type MessageRecipients,
  type MessageSummary,
  type Notice,
  type SlotFill,
  type SlotKind,
  type SmsTemplate,
} from '@usms/shared';
import {
  cn,
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Skeleton,
  Switch,
  inputClass,
  toast,
} from '@usms/ui';
import { timeAgo } from '../../lib/format';
import {
  useDeleteSmsTemplate,
  useMessageChannels,
  useMessages,
  useNoticeAudiences,
  useSaveSmsTemplate,
  useSendMessage,
  useSmsTemplates,
} from './api';
import { fieldErrors } from './compose';
import { SectionPicker } from './SectionPicker';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Choice<T extends string>({
  options,
  value,
  onChange,
  label,
  disabled,
}: {
  options: Array<{ key: T; label: string; hint?: string | null; off?: boolean }>;
  value: T;
  onChange: (v: T) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          disabled={disabled || o.off}
          title={o.hint ?? undefined}
          onClick={() => onChange(o.key)}
          className={`min-h-10 rounded-[var(--radius-input)] border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:shadow-focus disabled:cursor-not-allowed disabled:opacity-50 ${
            value === o.key
              ? 'border-brand bg-brand/10 font-medium text-text'
              : 'border-border text-muted hover:text-text'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** "SMS on the school's account" / why not. */
function ChannelLine({ ch }: { ch: MessageChannels }) {
  return (
    <ul className="flex flex-col gap-1.5 text-sm">
      {(['sms', 'email'] as const).map((k) => (
        <li key={k} className="flex flex-wrap items-baseline gap-2">
          <Badge tone={ch[k].available ? 'success' : 'neutral'}>{MESSAGE_CHANNEL_LABEL[k]}</Badge>
          <span className="text-muted">
            {ch[k].available
              ? ch[k].account === 'school'
                ? "Ready, on your school's own account"
                : ch[k].account === 'eakpustak'
                  ? "Ready, on EakPustak's account"
                  : 'Ready (development server account)'
              : ch[k].reason}
          </span>
        </li>
      ))}
      {ch.plan ? <PlanLine plan={ch.plan} /> : null}
    </ul>
  );
}

/** Credits left, or what this month has cost so far, on EakPustak's account. */
function PlanLine({ plan }: { plan: NonNullable<MessageChannels['plan']> }) {
  const m = plan.month;
  const used = `${plural(m.sms.units, 'SMS part')} and ${plural(m.email.units, 'email')} this month`;
  return (
    <li className="mt-1 text-sm text-muted">
      {plan.mode === 'credits' ? (
        <>
          <span className="tabular font-medium text-text">
            {plural(plan.creditsLeft ?? 0, 'credit')} left
          </span>
          {` · ${used} · 1 credit per SMS part`}
          {plan.emailCredits
            ? `, ${plural(plan.emailCredits, 'credit')} per email`
            : ', email free'}
        </>
      ) : (
        <>
          <span className="tabular font-medium text-text">
            {formatPaise(m.sms.amountPaise + m.email.amountPaise)}
          </span>
          {` before GST · ${used} · ${formatPaise(plan.smsPartPaise)} per SMS part, ${formatPaise(plan.emailPaise)} per email, billed monthly`}
        </>
      )}
    </li>
  );
}

/* --------------------------------------------------------------- the tab */

/** Notices → Messages: channels, SMS templates and the delivery log. */
export function MessagesTab() {
  const channels = useMessageChannels(true);
  const [composing, setComposing] = useState(false);
  if (channels.isError)
    return <ErrorState detail={channels.error.message} onRetry={() => void channels.refetch()} />;
  if (!channels.data) return <Loading />;
  if (!channels.data.enabled) {
    return (
      <EmptyState icon={<MessageSquareText />} title="Messages are switched off">
        An admin can turn on “SMS and email messages” in Modules → Communication. Your school needs
        its own SMS or email account, added by EakPustak.
      </EmptyState>
    );
  }
  const ready = channels.data.sms.available || channels.data.email.available;
  return (
    <div className="flex flex-col divide-y divide-border">
      <div className="flex flex-wrap items-start justify-between gap-4 p-5">
        <ChannelLine ch={channels.data} />
        <Button variant="primary" onClick={() => setComposing(true)} disabled={!ready}>
          <Send className="size-4" /> New message
        </Button>
      </div>
      <Templates canSms={channels.data.sms.available} />
      <MessageList />
      {composing ? (
        <MessageDialog open channels={channels.data} onClose={() => setComposing(false)} />
      ) : null}
    </div>
  );
}

function Loading() {
  return (
    <div className="flex flex-col gap-3 p-5" aria-busy>
      <Skeleton className="h-14" />
      <Skeleton className="h-14" />
    </div>
  );
}

/* ------------------------------------------------------------- templates */

function Templates({ canSms }: { canSms: boolean }) {
  const q = useSmsTemplates(true);
  const remove = useDeleteSmsTemplate();
  const [editing, setEditing] = useState<SmsTemplate | 'new' | null>(null);
  return (
    <section className="flex flex-col gap-3 p-5" aria-labelledby="sms-templates">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="sms-templates" className="font-semibold">
            SMS templates
          </h2>
          <p className="text-sm text-muted">
            Enter each template exactly as approved on your DLT portal, with its {DLT_VAR} slots.
            {canSms ? '' : ' You can add them before SMS is ready.'}
          </p>
        </div>
        <Button variant="ghost" onClick={() => setEditing('new')}>
          <Plus className="size-4" /> Add template
        </Button>
      </div>
      {q.isError ? (
        <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-14" />
      ) : !q.data.data.length ? (
        <p className="rounded-[var(--radius-input)] border border-dashed border-border px-4 py-3 text-sm text-muted">
          No templates yet. SMS can only be sent with an approved template.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {q.data.data.map((t) => (
            <li
              key={t.id}
              className={`flex flex-wrap items-start gap-3 rounded-[var(--radius-input)] border border-border px-4 py-3 ${t.active ? '' : 'opacity-60'}`}
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{t.name}</span>
                  {t.active ? null : <Badge>Off</Badge>}
                  <span className="tabular text-xs text-muted">
                    {t.senderId} · {t.dltTemplateId} · {plural(t.slots, 'slot')}
                  </span>
                </span>
                <span className="text-sm text-muted">{t.body}</span>
              </span>
              <span className="flex gap-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setEditing(t)}
                  aria-label={`Edit ${t.name}`}
                >
                  <Pencil className="size-4" />
                </Button>
                {t.used ? null : (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete ${t.name}`}
                    loading={remove.isPending && remove.variables === t.id}
                    onClick={() =>
                      remove.mutate(t.id, {
                        onSuccess: () => toast.success('Template deleted'),
                        onError: (e) => toast.error(e.message),
                      })
                    }
                  >
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <TemplateDialog
          template={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </section>
  );
}

type TplErrors = Partial<Record<'name' | 'dltTemplateId' | 'senderId' | 'body', string>>;

function TemplateDialog({ template, onClose }: { template?: SmsTemplate; onClose: () => void }) {
  const save = useSaveSmsTemplate(template?.id);
  const [name, setName] = useState(template?.name ?? '');
  const [dltTemplateId, setDlt] = useState(template?.dltTemplateId ?? '');
  const [senderId, setSender] = useState(template?.senderId ?? '');
  const [body, setBody] = useState(template?.body ?? '');
  const [active, setActive] = useState(template?.active ?? true);
  const [errors, setErrors] = useState<TplErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const locked = template?.used ?? false;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setProblem(null);
    const fields = locked ? { name, active } : { name, dltTemplateId, senderId, body, active };
    save.mutate(template ? fields : { name, dltTemplateId, senderId, body }, {
      onSuccess: () => {
        toast.success(template ? 'Template saved' : 'Template added');
        onClose();
      },
      onError: (err) => {
        const fe = fieldErrors<TplErrors>(err);
        setErrors(fe);
        if (!Object.keys(fe).length) setProblem(err.message);
      },
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={template ? 'Edit SMS template' : 'Add SMS template'}
        description={
          locked
            ? 'This template has been used, so its DLT id, sender id and text stay as they were sent.'
            : 'Copy the details from your DLT portal. Messages that don’t match the approved text are blocked by the operator.'
        }
        className="max-w-xl"
      >
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field label="Name" hint="For your office, e.g. Holiday notice" error={errors.name}>
            {(p) => (
              <Input {...p} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
            <Field label="DLT template id" error={errors.dltTemplateId}>
              {(p) => (
                <Input
                  {...p}
                  value={dltTemplateId}
                  inputMode="numeric"
                  disabled={locked}
                  onChange={(e) => setDlt(e.target.value.trim())}
                  className="tabular"
                />
              )}
            </Field>
            <Field label="Sender id" error={errors.senderId}>
              {(p) => (
                <Input
                  {...p}
                  value={senderId}
                  maxLength={6}
                  disabled={locked}
                  onChange={(e) => setSender(e.target.value.toUpperCase())}
                  placeholder="EKPSTK"
                />
              )}
            </Field>
          </div>
          <Field
            label="Approved text"
            hint={`Keep every ${DLT_VAR} where the approved text has one. ${plural(dltSlots(body), 'slot')}.`}
            error={errors.body}
          >
            {(p) => (
              <textarea
                {...p}
                value={body}
                maxLength={1000}
                disabled={locked}
                onChange={(e) => setBody(e.target.value)}
                rows={4}
                className={cn(inputClass, 'h-auto min-h-24 py-2 leading-relaxed')}
              />
            )}
          </Field>
          {template ? (
            <label className="flex items-center justify-between gap-3 rounded-[var(--radius-input)] border border-border px-3 py-2">
              <span className="flex flex-col">
                <span className="text-sm font-medium">In use</span>
                <span className="text-xs text-muted">Switched off templates can’t be chosen</span>
              </span>
              <Switch checked={active} onCheckedChange={setActive} aria-label="In use" />
            </label>
          ) : null}
          {problem ? (
            <p className="text-sm text-danger" role="alert">
              {problem}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              {template ? 'Save' : 'Add template'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------- log */

export function MessageList({ noticeId }: { noticeId?: string }) {
  const q = useMessages(noticeId, true);
  if (q.isError) return <ErrorState detail={q.error.message} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  if (!q.data.data.length) {
    return noticeId ? (
      <p className="text-sm text-muted">Not sent by SMS or email yet.</p>
    ) : (
      <EmptyState icon={<Send />} title="No messages sent yet">
        Messages you send show here with how many went out and which failed.
      </EmptyState>
    );
  }
  return (
    <ul className={noticeId ? 'flex flex-col gap-2' : 'divide-y divide-border'}>
      {q.data.data.map((m) => (
        <li key={m.id}>
          <MessageRow m={m} compact={Boolean(noticeId)} />
        </li>
      ))}
    </ul>
  );
}

function MessageRow({ m, compact }: { m: MessageSummary; compact: boolean }) {
  const Icon = m.channel === 'sms' ? MessageSquareText : Mail;
  return (
    <Link
      to={`/notices/messages/${m.id}` as string}
      className={`flex flex-wrap items-center gap-x-4 gap-y-1 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:bg-surface-2 ${
        compact ? 'rounded-[var(--radius-input)] border border-border px-3 py-2' : 'px-5 py-3.5'
      }`}
    >
      <Icon className="size-4 shrink-0 text-muted" aria-label={MESSAGE_CHANNEL_LABEL[m.channel]} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-medium">{m.title}</span>
        <span className="text-xs text-muted">
          {m.audience === 'parents' ? 'All parents' : plural(m.audienceSections.length, 'section')}
          {' · '}
          {m.createdBy ? `${m.createdBy} · ` : ''}
          {timeAgo(m.createdAt)}
        </span>
      </span>
      <DeliveryCounts m={m} />
    </Link>
  );
}

export function DeliveryCounts({ m }: { m: MessageSummary }) {
  const c = m.counts;
  return (
    <span className="tabular flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted">
        Sent <span className="text-text">{c.sent}</span> of {c.total}
      </span>
      {c.queued ? <Badge tone="brand">{c.queued} going out</Badge> : null}
      {c.failed ? <Badge tone="danger">{c.failed} failed</Badge> : null}
      {c.delivered ? <Badge tone="success">{c.delivered} delivered</Badge> : null}
      {c.undelivered ? <Badge tone="warning">{c.undelivered} not delivered</Badge> : null}
    </span>
  );
}

/* --------------------------------------------------------------- compose */

type MsgErrors = Partial<
  Record<'audienceSections' | 'templateId' | 'slots' | 'subject' | 'body', string>
>;

/** Send an SMS or email to parents; preview first, then send. */
export function MessageDialog({
  open,
  onClose,
  channels,
  notice,
}: {
  open: boolean;
  onClose: () => void;
  channels: MessageChannels;
  notice?: Notice;
}) {
  const audiences = useNoticeAudiences(open);
  const templates = useSmsTemplates(open);
  const send = useSendMessage();
  const first: MessageChannel = channels.sms.available ? 'sms' : 'email';
  const [channel, setChannel] = useState<MessageChannel>(first);
  const [audience, setAudience] = useState<MessageAudience>(
    notice?.audience === 'sections' ? 'sections' : 'parents',
  );
  const [sections, setSections] = useState<string[]>(
    notice?.audience === 'sections' ? notice.audienceSections : [],
  );
  const [recipients, setRecipients] = useState<MessageRecipients>('primary');
  const [templateId, setTemplateId] = useState('');
  const [slots, setSlots] = useState<SlotFill[]>([]);
  const [subject, setSubject] = useState(notice?.title ?? '');
  const [body, setBody] = useState(notice?.body ?? '');
  const [preview, setPreview] = useState<MessagePreview | null>(null);
  const [errors, setErrors] = useState<MsgErrors>({});
  const [problem, setProblem] = useState<string | null>(null);

  const active = templates.data?.data.filter((t) => t.active) ?? [];
  const template = active.find((t) => t.id === templateId);

  // Any change makes the preview stale: the office confirms what it last saw.
  const touch =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      setPreview(null);
      set(v);
    };

  const pickTemplate = (id: string) => {
    setPreview(null);
    setTemplateId(id);
    const t = active.find((x) => x.id === id);
    setSlots(
      Array.from(
        { length: t ? dltSlots(t.body) : 0 },
        () => ({ kind: 'text', value: '' }) as SlotFill,
      ),
    );
  };
  const setSlot = (i: number, fill: SlotFill) => {
    setPreview(null);
    setSlots((cur) => cur.map((s, j) => (j === i ? fill : s)));
  };

  const payload = (asPreview: boolean) => ({
    channel,
    audience,
    audienceSections: audience === 'sections' ? sections : [],
    recipients,
    noticeId: notice?.id ?? null,
    ...(channel === 'sms' ? { templateId, slots } : { subject, body }),
    preview: asPreview,
  });

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const local: MsgErrors = {};
    if (audience === 'sections' && !sections.length)
      local.audienceSections = 'Choose at least one class or section';
    if (channel === 'sms') {
      if (!template) local.templateId = 'Choose an SMS template';
      if (slots.some((s) => s.kind === 'text' && !s.value.trim()))
        local.slots = 'Fill in every slot';
    } else {
      if (!subject.trim()) local.subject = 'Write a subject';
      if (!body.trim()) local.body = 'Write the message';
    }
    setErrors(local);
    setProblem(null);
    if (Object.keys(local).length) return;
    const asPreview = !preview;
    send.mutate(payload(asPreview) as never, {
      onSuccess: (res) => {
        if (asPreview) {
          setPreview(res.preview);
          return;
        }
        toast.success(
          `${plural(res.preview.messages, channel === 'sms' ? 'SMS' : 'email', channel === 'sms' ? 'SMS' : 'emails')} going out`,
          { description: 'Follow them in the delivery log.' },
        );
        onClose();
      },
      onError: (err) => {
        const fe = fieldErrors<MsgErrors>(err);
        setErrors(fe);
        if (!Object.keys(fe).length) setProblem(err.message);
      },
    });
  };

  const unit = channel === 'sms' ? 'SMS' : 'email';
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={notice ? 'Send by SMS or email' : 'New message to parents'}
        description="Goes to guardians of children in the audience, with or without the parent app. Each number or email gets one copy."
        className="max-w-xl"
        variant="sheet"
      >
        <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-[0.929rem] font-medium">Send by</legend>
            <Choice
              label="Channel"
              value={channel}
              onChange={touch(setChannel)}
              options={(['sms', 'email'] as const).map((k) => ({
                key: k,
                label: MESSAGE_CHANNEL_LABEL[k],
                off: !channels[k].available,
                hint: channels[k].reason,
              }))}
            />
            {!channels[channel === 'sms' ? 'email' : 'sms'].available ? (
              <p className="text-xs text-muted">
                {channels[channel === 'sms' ? 'email' : 'sms'].reason}
              </p>
            ) : null}
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-[0.929rem] font-medium">To</legend>
            <Choice
              label="Audience"
              value={audience}
              onChange={touch(setAudience)}
              options={[
                { key: 'parents', label: 'All parents' },
                { key: 'sections', label: 'Parents of chosen classes' },
              ]}
            />
            {audience === 'sections' ? (
              <SectionPicker
                classes={audiences.data?.classes}
                value={sections}
                onChange={touch(setSections)}
                error={errors.audienceSections}
                hint="Children in these sections now."
              />
            ) : null}
            <Choice
              label="Which guardians"
              value={recipients}
              onChange={touch(setRecipients)}
              options={[
                { key: 'primary', label: 'Primary guardian' },
                { key: 'all', label: 'All guardians' },
              ]}
            />
            <p className="text-xs text-muted">
              {recipients === 'primary'
                ? 'One per child: the primary guardian, or the first one if none is marked.'
                : 'Every guardian with a number or email (costs more).'}
            </p>
          </fieldset>

          {channel === 'sms' ? (
            <div className="flex flex-col gap-3">
              <Field label="Template" error={errors.templateId}>
                {(p) => (
                  <select
                    {...p}
                    value={templateId}
                    onChange={(e) => pickTemplate(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">
                      {active.length ? 'Choose a template…' : 'No templates yet: add one first'}
                    </option>
                    {active.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              {template ? (
                <>
                  <p className="rounded-[var(--radius-input)] bg-surface-2 px-3 py-2 text-sm text-muted">
                    {template.body}
                  </p>
                  {slots.map((s, i) => (
                    <SlotRow key={i} index={i} fill={s} onChange={(f) => setSlot(i, f)} />
                  ))}
                  {errors.slots ? (
                    <p className="text-[0.929rem] text-danger" role="alert">
                      {errors.slots}
                    </p>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <Field label="Subject" error={errors.subject}>
                {(p) => (
                  <Input
                    {...p}
                    value={subject}
                    maxLength={150}
                    onChange={(e) => touch(setSubject)(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Message" error={errors.body}>
                {(p) => (
                  <textarea
                    {...p}
                    value={body}
                    maxLength={NOTICE_BODY_MAX}
                    onChange={(e) => touch(setBody)(e.target.value)}
                    rows={6}
                    className={cn(inputClass, 'h-auto min-h-32 py-2 leading-relaxed')}
                  />
                )}
              </Field>
            </div>
          )}

          {preview ? (
            <Card className="flex flex-col gap-2 p-4" aria-live="polite">
              <p className="font-medium">
                {preview.messages
                  ? `${plural(preview.messages, unit, channel === 'sms' ? 'SMS' : 'emails')} will go out`
                  : `Nobody here has ${channel === 'sms' ? 'a mobile number' : 'an email address'}`}
              </p>
              <p className="text-sm text-muted">
                {plural(preview.children, 'child', 'children')} in the audience
                {preview.noContact
                  ? ` · ${plural(preview.noContact, 'guardian')} without ${channel === 'sms' ? 'a mobile number' : 'an email'}`
                  : ''}
                {preview.smsParts > 1
                  ? ` · ${preview.smsParts} SMS parts each (charged per part)`
                  : ''}
              </p>
              {preview.cost ? (
                <p
                  className={`text-sm font-medium ${
                    preview.cost.credits !== null &&
                    preview.cost.credits > (preview.cost.creditsLeft ?? 0)
                      ? 'text-danger'
                      : ''
                  }`}
                >
                  {preview.cost.amountPaise !== null
                    ? `About ${formatPaise(preview.cost.amountPaise)} before GST, on your monthly bill`
                    : `Uses ${plural(preview.cost.credits ?? 0, 'credit')} of ${preview.cost.creditsLeft ?? 0} left`}
                </p>
              ) : null}
              {preview.sample ? (
                <p className="whitespace-pre-wrap rounded-[var(--radius-input)] bg-surface-2 px-3 py-2 text-sm">
                  {preview.sample}
                </p>
              ) : null}
            </Card>
          ) : null}

          {problem ? (
            <p className="text-sm text-danger" role="alert">
              {problem}
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={send.isPending}
              disabled={Boolean(preview && !preview.messages)}
            >
              {preview ? (
                <>
                  <Send className="size-4" /> Send{' '}
                  {plural(preview.messages, unit, channel === 'sms' ? 'SMS' : 'emails')}
                </>
              ) : (
                'Check who gets it'
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SlotRow({
  index,
  fill,
  onChange,
}: {
  index: number;
  fill: SlotFill;
  onChange: (f: SlotFill) => void;
}) {
  const id = `slot-${index}`;
  return (
    <div className="grid gap-2 sm:grid-cols-[11rem_1fr] sm:items-center">
      <label htmlFor={id} className="sr-only">
        Slot {index + 1}
      </label>
      <select
        id={id}
        value={fill.kind}
        onChange={(e) => {
          const kind = e.target.value as SlotKind;
          onChange(kind === 'text' ? { kind, value: '' } : { kind });
        }}
        className={inputClass}
        aria-label={`Slot ${index + 1}: what goes here`}
      >
        {SLOT_KINDS.map((k) => (
          <option key={k} value={k}>
            {`Slot ${index + 1}: ${SLOT_KIND_LABEL[k]}`}
          </option>
        ))}
      </select>
      {fill.kind === 'text' ? (
        <Input
          value={fill.value}
          maxLength={DLT_VAR_MAX}
          onChange={(e) => onChange({ kind: 'text', value: e.target.value })}
          aria-label={`Slot ${index + 1} text`}
          placeholder={`Up to ${DLT_VAR_MAX} characters`}
        />
      ) : (
        <span className="text-sm text-muted">
          {fill.kind === 'school_name' ? 'Same for everyone' : 'Filled in for each child'}
        </span>
      )}
    </div>
  );
}
