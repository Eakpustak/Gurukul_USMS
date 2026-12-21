import type { FastifyBaseLogger } from 'fastify';
import { v7 as uuidv7 } from 'uuid';
import type { z } from 'zod';
import {
  COMMUNICATION_FLAGS,
  MESSAGE_CHANNEL_LABEL,
  dltSlots,
  fillTemplate,
  smsParts,
  SLOT_KIND_LABEL,
  todayIst,
  type Message,
  type MessageAccount,
  type MessageChannel,
  type MessageChannels,
  type MessageCreateSchema,
  type MessageList,
  type MessagePreview,
  type MessageRecipients,
  type MessageSummary,
  type SlotFill,
  type SmsTemplate,
  type SmsTemplateCreateSchema,
  type SmsTemplateUpdate,
} from '@usms/shared';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { unitPrice, type MessagingPlanView } from '../../../platform/messaging.js';
import { allSchools } from '../../../platform/schools.js';
import { tenant } from '../../../platform/tenant.js';
import { listYearClasses } from '../../academics/index.js';
import { createSenders } from '../../core-auth/index.js';
import { academicYearOn, getSchoolContact } from '../../core-settings/index.js';
import { guardiansInSections, type ChildContacts } from '../../students/index.js';
import { communicationRepo } from '../repo/communication.repo.js';
import { createReportLinks } from './report-link.js';
import { messagesRepo, type MessageRow, type TemplateRow } from '../repo/messages.repo.js';

type MessageCreateInput = z.output<typeof MessageCreateSchema>;
type TemplateCreateInput = z.output<typeof SmsTemplateCreateSchema>;

const BATCH = 25;
/** A send with no answer for this long is tried again (communication.md §13 (17)). */
const STUCK_MS = 10 * 60_000;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

/** One SMS / email to send, before it is saved. */
interface Draft {
  guardianId: string;
  to: string;
  name: string;
  about: string[];
  text: string | null;
  /** SMS parts (email: 1). */
  parts: number;
}

/** Schools with a delivery loop running in this process (and whether to go round again). */
const draining = new Map<string, { again: boolean }>();

/** An SMS template as the log shows it: fixed text as typed, per-child values by name (UX-024). */
const slotsInWords = (body: string, slots: SlotFill[]) =>
  fillTemplate(
    body,
    (slots ?? []).map((f) => (f.kind === 'text' ? f.value : `[${SLOT_KIND_LABEL[f.kind]}]`)),
  );

export function messagesService(ctx: PlatformContext, log: FastifyBaseLogger) {
  const senders = createSenders(ctx.services, ctx.config, log);
  const changed = (id: string) => ctx.sse.broadcast('communication.changed', { id });
  const reportLinks = createReportLinks(ctx.config.JWT_SECRET);

  function requireFlag() {
    if (!ctx.registry.flag(COMMUNICATION_FLAGS.messages)) {
      throw new AppError(
        'FLAG_DISABLED',
        403,
        'Messages by SMS and email are switched off. Admins can turn them on in Modules → Communication.',
        { flag: COMMUNICATION_FLAGS.messages },
      );
    }
  }

  /**
   * Can this school send on a channel, and on whose account (§13 (13), (19))? The school's own
   * provider account (platform console) comes first. EakPustak's account (the platform default,
   * or the server's `.env` in production) only with a messaging plan. The server's `.env`
   * account outside production serves development and tests, unmetered.
   */
  function channelState(
    channel: MessageChannel,
    plan: MessagingPlanView | null,
    /** Messages already queued when the invoice went overdue still go out. */
    { alreadyQueued = false } = {},
  ): MessageChannels['sms'] {
    const label = MESSAGE_CHANNEL_LABEL[channel];
    const cfg = ctx.services.get(channel);
    const no = (reason: string) => ({ available: false, account: null, reason });
    let account: MessageAccount;
    if (cfg?.source === 'school') account = 'school';
    else if (cfg?.source === 'platform' || ctx.config.isProd) {
      if (!plan) {
        return no(
          `Your school has no ${label} account of its own yet. Ask EakPustak to add your school's ${label} account, or a messaging plan on EakPustak's.`,
        );
      }
      if (!alreadyQueued && plan.mode === 'billed' && ctx.billing.billedMessagesStopped()) {
        return no(
          `${label} on EakPustak's account is paused for your school. Your school's admin can see why on their home page. In-app notices still work.`,
        );
      }
      account = 'eakpustak';
    } else account = 'env';
    if (!senders[channel].enabled) {
      return no(`The ${label} account isn't set up completely. Ask EakPustak to check it.`);
    }
    return { available: true, account, reason: null };
  }

  const schoolPlan = () => ctx.messaging.plan(tenant.requireSchoolId());

  async function channels(): Promise<MessageChannels> {
    await ctx.services.refresh();
    const schoolId = tenant.requireSchoolId();
    const plan = await ctx.messaging.plan(schoolId);
    const [creditsLeft, month] = plan
      ? await Promise.all([ctx.messaging.balance(schoolId), ctx.messaging.month(schoolId)])
      : [0, null];
    return {
      enabled: ctx.registry.flag(COMMUNICATION_FLAGS.messages),
      sms: channelState('sms', plan),
      email: channelState('email', plan),
      plan:
        plan && month
          ? { ...plan, creditsLeft: plan.mode === 'credits' ? creditsLeft : null, month }
          : null,
    };
  }

  /** Units (SMS parts / emails) of some drafts and what they cost on EakPustak's account. */
  function costOf(channel: MessageChannel, units: number, plan: MessagingPlanView) {
    const price = unitPrice(plan, channel);
    return plan.mode === 'billed'
      ? { amountPaise: units * price, credits: null }
      : { amountPaise: null, credits: units * price };
  }

  /* ------------------------------------------------------------ templates */

  const templateView = (t: TemplateRow): SmsTemplate => ({
    id: t.id,
    name: t.name,
    dltTemplateId: t.dltTemplateId,
    senderId: t.senderId,
    body: t.body,
    slots: dltSlots(t.body),
    active: t.active,
    used: t._count.messages > 0,
    createdAt: t.createdAt.toISOString(),
  });

  const templateAudit = (t: TemplateRow) => ({
    name: t.name,
    dltTemplateId: t.dltTemplateId,
    senderId: t.senderId,
    slots: dltSlots(t.body),
    active: t.active,
  });

  async function loadTemplate(id: string) {
    const t = await messagesRepo.template(ctx.db, id);
    if (!t) throw errors.notFound('Template');
    return t;
  }

  const duplicateId = () =>
    invalid('dltTemplateId', 'This DLT template id is already entered as another template.');

  /* ------------------------------------------------------------ recipients */

  /** This year's sections with their "Class 8 A" labels, by id. */
  async function currentSections() {
    const year = await academicYearOn(ctx.db, todayIst());
    const out = new Map<string, string>();
    if (!year) return out;
    for (const c of await listYearClasses(ctx.db, year.id)) {
      for (const s of c.sections) out.set(s.id, `${c.label} ${s.name}`);
    }
    return out;
  }

  /** Who gets what: one SMS per phone and text, one email per address (§13 (14)–(15)). */
  async function build(body: MessageCreateInput) {
    const sections = await currentSections();
    let sectionIds: string[];
    if (body.audience === 'sections') {
      sectionIds = [...new Set(body.audienceSections)];
      if (sectionIds.some((id) => !sections.has(id))) {
        throw invalid('audienceSections', 'Choose sections of the current academic year.');
      }
    } else {
      sectionIds = [...sections.keys()];
    }

    let template: TemplateRow | null = null;
    if (body.channel === 'sms') {
      template = await messagesRepo.template(ctx.db, body.templateId!);
      if (!template || !template.active)
        throw invalid('templateId', 'Choose an active SMS template.');
      const need = dltSlots(template.body);
      if (body.slots.length !== need) {
        throw invalid('slots', `This template has ${need} slot${need === 1 ? '' : 's'} to fill.`);
      }
    }

    const school = await getSchoolContact(
      ctx.db,
      (await ctx.schools.byId(tenant.requireSchoolId()))?.name ?? 'School',
    );
    const value = (fill: SlotFill, c: ChildContacts) => {
      switch (fill.kind) {
        case 'text':
          return fill.value;
        case 'child_name':
          return c.firstName;
        case 'class_section':
          return sections.get(c.sectionId) ?? '';
        case 'school_name':
          return school.name;
      }
    };

    const children = await guardiansInSections(ctx.db, sectionIds);
    const drafts = new Map<string, Draft>();
    const noContact = new Set<string>();
    for (const c of children) {
      const chosen = pickGuardians(c, body.recipients);
      const about = `${c.firstName} (${sections.get(c.sectionId) ?? ''})`;
      for (const g of chosen) {
        const to =
          body.channel === 'sms'
            ? /^\d{10}$/.test(g.phone)
              ? g.phone
              : null
            : g.email?.trim().toLowerCase() || null;
        if (!to) {
          noContact.add(g.guardianId);
          continue;
        }
        const text = template
          ? fillTemplate(
              template.body,
              body.slots.map((f) => value(f, c)),
            )
          : null;
        const key = `${to}\u0000${text ?? ''}`;
        const seen = drafts.get(key);
        if (seen) {
          if (!seen.about.includes(about)) seen.about.push(about);
        } else {
          drafts.set(key, {
            guardianId: g.guardianId,
            to,
            name: g.name,
            about: [about],
            text,
            parts: text === null ? 1 : smsParts(text),
          });
        }
      }
    }
    const list = [...drafts.values()];
    const sample =
      body.channel === 'sms' ? (list[0]?.text ?? null) : `${body.subject}\n\n${body.body}`;
    const preview: MessagePreview = {
      messages: list.length,
      children: children.length,
      noContact: noContact.size,
      smsParts: body.channel === 'sms' ? Math.max(0, ...list.map((d) => d.parts)) : 0,
      sample: list.length ? sample : null,
      cost: null,
    };
    return { template, sectionIds, list, preview };
  }

  /* -------------------------------------------------------------- delivery */

  /** Sends queued deliveries of the current school until none are left. */
  async function drain() {
    await ctx.services.refresh();
    const plan = await schoolPlan();
    // Delivery reports need a public address for the gateway to call back (slice 6).
    const base = ctx.config.PUBLIC_API_URL;
    const slug = base ? (await ctx.schools.byId(tenant.requireSchoolId()))?.slug : undefined;
    for (;;) {
      const batch = await messagesRepo.queued(ctx.db, BATCH);
      if (!batch.length) return;
      for (const d of batch) {
        if (!(await messagesRepo.claim(ctx.db, d.id))) continue;
        const m = d.message;
        // The account is checked again at sending time: if it changed meanwhile (the school's
        // own account removed, the plan taken away), nothing goes out on another (§13 (13)).
        const state = channelState(m.channel, plan, { alreadyQueued: true });
        if (!state.available || state.account !== m.account) {
          await messagesRepo.settle(ctx.db, d.id, {
            status: 'failed',
            error: `${MESSAGE_CHANNEL_LABEL[m.channel]} account not available when sending`,
          });
          continue;
        }
        try {
          if (m.channel === 'sms') {
            await senders.sms.send(d.to, d.text ?? '', {
              dltTemplateId: m.template?.dltTemplateId,
              dltSenderId: m.template?.senderId,
              ...(base && slug
                ? { ref: d.id, callbackUrl: `${base}${reportLinks.path(slug, d.id)}` }
                : {}),
            });
          } else {
            await senders.email.send(d.to, m.body, { subject: m.subject ?? undefined });
          }
          await messagesRepo.settle(ctx.db, d.id, { status: 'sent' });
        } catch (err) {
          await messagesRepo.settle(ctx.db, d.id, {
            status: 'failed',
            error: (err instanceof Error ? err.message : String(err)).slice(0, 200),
          });
        }
      }
      await messagesRepo.finish(
        ctx.db,
        batch.map((d) => d.messageId),
        settleIfMetered,
      );
      for (const id of new Set(batch.map((d) => d.messageId))) changed(id);
    }
  }

  /** Records what a finished message on EakPustak's account used, and settles its credits. */
  async function settleUsage(messageId: string) {
    const m = await messagesRepo.message(ctx.db, messageId);
    if (!m || m.account !== 'eakpustak') return;
    await ctx.messaging.settle(tenant.requireSchoolId(), {
      messageId,
      channel: m.channel,
      createdAt: m.createdAt,
      units: await messagesRepo.sentUnits(ctx.db, messageId),
    });
  }

  const settleIfMetered = async (m: { id: string; account: string }) => {
    if (m.account === 'eakpustak') await settleUsage(m.id);
  };

  /** Starts (or re-arms) the delivery loop for the current school, after the caller's commit. */
  function kick() {
    const schoolId = tenant.requireSchoolId();
    const running = draining.get(schoolId);
    if (running) {
      running.again = true;
      return;
    }
    const state = { again: false };
    draining.set(schoolId, state);
    void tenant
      .run(schoolId, async () => {
        do {
          state.again = false;
          await drain();
        } while (state.again);
      })
      .catch((err) => log.error({ err, schoolId }, 'message delivery stopped'))
      .finally(() => draining.delete(schoolId));
  }

  // Every scheduler tick: sends that crashed half-way go back in the queue, and queues left
  // behind by a restart are picked up (communication.md §10).
  ctx.scheduler.everyTick('communication.messages', async (now) => {
    for (const school of await allSchools(ctx.db)) {
      await tenant.run(school.id, async () => {
        if (!ctx.registry.isEnabled('communication')) return;
        await messagesRepo.recoverStuck(ctx.db, new Date(now.getTime() - STUCK_MS));
        // Messages whose last sends were just given up on are finished (and settled) here.
        await messagesRepo.finish(ctx.db, await messagesRepo.sendingIds(ctx.db), settleIfMetered);
        if (await messagesRepo.hasQueued(ctx.db)) kick();
      });
    }
  });

  /* ------------------------------------------------------------------ log */

  async function summaries(rows: MessageRow[] | Awaited<ReturnType<typeof messagesRepo.list>>) {
    const ids = rows.map((m) => m.id);
    const [counts, reports, names] = await Promise.all([
      messagesRepo.counts(ctx.db, ids),
      messagesRepo.reports(ctx.db, ids),
      messagesRepo.names(
        ctx.db,
        rows.flatMap((m) => (m.createdBy ? [m.createdBy] : [])),
      ),
    ]);
    return rows.map((m): MessageSummary => {
      const c = counts.get(m.id) ?? { queued: 0, sending: 0, sent: 0, failed: 0 };
      return {
        id: m.id,
        channel: m.channel,
        audience: m.audience as MessageSummary['audience'],
        audienceSections: m.audienceSections,
        recipients: m.recipients as MessageRecipients,
        account: m.account as MessageAccount,
        title: m.channel === 'sms' ? (m.template?.name ?? 'SMS') : (m.subject ?? ''),
        noticeId: m.noticeId,
        status: m.status,
        counts: {
          total: m.total,
          queued: c.queued + c.sending,
          sent: c.sent,
          failed: c.failed,
          ...(reports.get(m.id) ?? { delivered: 0, undelivered: 0 }),
        },
        createdBy: m.createdBy ? (names.get(m.createdBy) ?? null) : null,
        createdAt: m.createdAt.toISOString(),
        finishedAt: m.finishedAt?.toISOString() ?? null,
      };
    });
  }

  async function detail(id: string): Promise<Message> {
    const m = await messagesRepo.message(ctx.db, id);
    if (!m) throw errors.notFound('Message');
    const [[summary], deliveries] = await Promise.all([
      summaries([m]),
      messagesRepo.deliveries(ctx.db, id),
    ]);
    return {
      ...summary!,
      body: m.templateId ? slotsInWords(m.body, m.slots as SlotFill[]) : m.body,
      subject: m.subject,
      noticeTitle: m.notice?.title ?? null,
      deliveries: deliveries.map((d) => ({
        id: d.id,
        to: d.to,
        name: d.name,
        about: d.about,
        status: d.status,
        error: d.error,
        sentAt: d.sentAt?.toISOString() ?? null,
        report: (d.report as 'delivered' | 'undelivered' | null) ?? null,
        reportedAt: d.reportedAt?.toISOString() ?? null,
      })),
    };
  }

  return {
    channels,

    /**
     * A gateway's delivery report for one SMS (slice 6), through the signed link sent with it.
     * Runs in the school named by the link; a bad signature or unknown school is a 404, so the
     * link can't be guessed. Billing is unchanged: it counts what the provider accepted.
     */
    async report(
      school: string,
      deliveryId: string,
      sig: string,
      body: { status: 'delivered' | 'undelivered'; error?: string | undefined },
    ) {
      if (!tenant.store()?.schoolId || !reportLinks.verify(school, deliveryId, sig))
        throw errors.notFound('Delivery');
      const messageId = await messagesRepo.report(ctx.db, deliveryId, {
        report: body.status,
        error:
          body.status === 'undelivered' ? (body.error?.slice(0, 200) ?? 'Not delivered') : null,
      });
      if (messageId) changed(messageId);
      return { ok: true };
    },

    async templates(): Promise<{ data: SmsTemplate[] }> {
      requireFlag();
      return { data: (await messagesRepo.templates(ctx.db)).map(templateView) };
    },

    async createTemplate(body: TemplateCreateInput, meta: AuditRequestMeta): Promise<SmsTemplate> {
      requireFlag();
      try {
        return await ctx.db.$transaction(async (tx) => {
          const t = await messagesRepo.createTemplate(tx, {
            ...body,
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          });
          await ctx.audit.record(tx, meta, {
            action: 'communication.template.create',
            entity: 'sms_template',
            entityId: t.id,
            after: templateAudit(t),
          });
          return templateView(t);
        });
      } catch (e) {
        if (isUniqueViolation(e)) throw duplicateId();
        throw e;
      }
    },

    async updateTemplate(
      id: string,
      body: SmsTemplateUpdate,
      meta: AuditRequestMeta,
    ): Promise<SmsTemplate> {
      requireFlag();
      const t = await loadTemplate(id);
      const locked = (['dltTemplateId', 'senderId', 'body'] as const).filter(
        (k) => body[k] !== undefined && body[k] !== t[k],
      );
      if (locked.length && t._count.messages > 0) {
        throw errors.conflict(
          'This template has been used, so its DLT id, sender id and text stay as they were sent. Add a new template instead.',
        );
      }
      try {
        return await ctx.db.$transaction(async (tx) => {
          const after = await messagesRepo.updateTemplate(tx, id, {
            ...body,
            updatedBy: meta.actorId,
          });
          await ctx.audit.record(tx, meta, {
            action: 'communication.template.update',
            entity: 'sms_template',
            entityId: id,
            before: templateAudit(t),
            after: templateAudit(after),
          });
          return templateView(after);
        });
      } catch (e) {
        if (isUniqueViolation(e)) throw duplicateId();
        throw e;
      }
    },

    async removeTemplate(id: string, meta: AuditRequestMeta) {
      requireFlag();
      const t = await loadTemplate(id);
      if (t._count.messages > 0) {
        throw errors.conflict('This template has been used. Switch it off instead of deleting it.');
      }
      await ctx.db.$transaction(async (tx) => {
        await messagesRepo.removeTemplate(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'communication.template.delete',
          entity: 'sms_template',
          entityId: id,
          before: templateAudit(t),
        });
      });
      return { ok: true as const };
    },

    /** `preview: true` counts and shows a sample; otherwise queues and starts sending. */
    async send(
      body: MessageCreateInput,
      meta: AuditRequestMeta,
    ): Promise<{ preview: MessagePreview; message: Message | null }> {
      requireFlag();
      await ctx.services.refresh();
      const schoolId = tenant.requireSchoolId();
      const plan = await ctx.messaging.plan(schoolId);
      const state = channelState(body.channel, plan);
      if (!state.available) throw errors.conflict(state.reason!);
      if (body.noticeId) {
        const n = await communicationRepo.find(ctx.db, body.noticeId);
        if (!n || n.status === 'draft') throw invalid('noticeId', 'Choose a published notice.');
      }
      const { template, sectionIds, list, preview } = await build(body);
      const units = list.reduce((n, d) => n + d.parts, 0);
      const metered = state.account === 'eakpustak' && plan;
      const cost = metered ? costOf(body.channel, units, plan) : null;
      const creditsLeft =
        metered && plan.mode === 'credits' ? await ctx.messaging.balance(schoolId) : null;
      preview.cost = cost ? { units, ...cost, creditsLeft } : null;
      if (body.preview) return { preview, message: null };
      if (!list.length) {
        throw errors.conflict(
          `Nobody in this audience has ${body.channel === 'sms' ? 'a mobile number' : 'an email address'}.`,
        );
      }
      // Credit packs: the credits are held first; not enough → nothing is sent (§13 (22)).
      const id = uuidv7();
      if (cost?.credits) {
        const left = await ctx.messaging.hold(schoolId, id, cost.credits);
        if (left === null) {
          throw errors.conflict(
            `This needs ${cost.credits} credits and your school has ${creditsLeft ?? 0} left. Ask EakPustak for more credits, or send to fewer people.`,
          );
        }
      }
      let m: { id: string };
      try {
        m = await ctx.db.$transaction(async (tx) => {
          const created = await messagesRepo.createMessage(
            tx,
            {
              id,
              channel: body.channel,
              noticeId: body.noticeId,
              templateId: template?.id ?? null,
              slots: template ? body.slots : [],
              subject: body.channel === 'email' ? body.subject! : null,
              body: template ? template.body : body.body!,
              audience: body.audience,
              audienceSections: body.audience === 'sections' ? sectionIds : [],
              recipients: body.recipients,
              account: state.account!,
              total: list.length,
              createdBy: meta.actorId,
            },
            list.map((d) => ({
              guardianId: d.guardianId,
              to: d.to,
              name: d.name,
              about: d.about.join(', '),
              text: d.text,
              parts: d.parts,
            })),
          );
          // What was sent and to how many; never the text, numbers or names.
          await ctx.audit.record(tx, meta, {
            action: 'communication.message.send',
            entity: 'message',
            entityId: created.id,
            after: {
              channel: body.channel,
              audience: body.audience,
              audienceSections: body.audience === 'sections' ? sectionIds : [],
              recipients: body.recipients,
              templateId: template?.id ?? null,
              slots: body.slots.map((s) => s.kind),
              noticeId: body.noticeId,
              account: state.account,
              total: list.length,
              units,
            },
          });
          return created;
        });
      } catch (err) {
        // Nothing was queued: give the held credits back.
        if (cost?.credits)
          await ctx.messaging.settle(schoolId, {
            messageId: id,
            channel: body.channel,
            createdAt: new Date(),
            units: 0,
          });
        throw err;
      }
      changed(m.id);
      kick();
      return { preview, message: await detail(m.id) };
    },

    async list(opts: { noticeId?: string; cursor?: string; limit: number }): Promise<MessageList> {
      requireFlag();
      const rows = await messagesRepo.list(ctx.db, opts);
      const hasMore = rows.length > opts.limit;
      const page = rows.slice(0, opts.limit);
      return {
        data: await summaries(page),
        page: { nextCursor: hasMore ? page[page.length - 1]!.id : null, hasMore },
      };
    },

    async detail(id: string) {
      requireFlag();
      return detail(id);
    },

    /** Failed deliveries are tried again (same text, same account rule). */
    async retry(id: string, meta: AuditRequestMeta): Promise<Message> {
      requireFlag();
      const m = await messagesRepo.message(ctx.db, id);
      if (!m) throw errors.notFound('Message');
      await ctx.services.refresh();
      const schoolId = tenant.requireSchoolId();
      const plan = await ctx.messaging.plan(schoolId);
      const state = channelState(m.channel, plan);
      if (!state.available) throw errors.conflict(state.reason!);
      if (state.account !== m.account) {
        throw errors.conflict(
          'The account this message was sent on has changed. Send a new message instead.',
        );
      }
      // Credits for the failed ones are held again before they go back in the queue.
      if (m.account === 'eakpustak' && plan?.mode === 'credits') {
        const need = (await messagesRepo.failedUnits(ctx.db, id)) * unitPrice(plan, m.channel);
        if (need && (await ctx.messaging.hold(schoolId, id, need)) === null) {
          throw errors.conflict(
            `Sending the failed ones again needs ${need} credits. Ask EakPustak for more credits.`,
          );
        }
      }
      const n = await ctx.db.$transaction(async (tx) => {
        const count = await messagesRepo.retry(tx, id);
        if (count) {
          await ctx.audit.record(tx, meta, {
            action: 'communication.message.retry',
            entity: 'message',
            entityId: id,
            after: { retried: count },
          });
        }
        return count;
      });
      if (!n) {
        if (m.account === 'eakpustak') await settleUsage(id);
        throw errors.conflict('Nothing failed in this message.');
      }
      changed(id);
      kick();
      return detail(id);
    },
  };
}

/** primary = the primary guardian, else the first one (§13 (14)); all = every guardian. */
function pickGuardians(c: ChildContacts, recipients: MessageRecipients) {
  return recipients === 'primary' ? c.guardians.slice(0, 1) : c.guardians;
}
