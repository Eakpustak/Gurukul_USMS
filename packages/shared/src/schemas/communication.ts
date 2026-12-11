import { z } from 'zod';
import { IsoDateSchema } from './settings.js';
import { todayIst } from './students.js';

export const COMMUNICATION_PERMISSIONS = {
  /** See notices addressed to you. */
  noticeRead: 'communication:notice:read',
  /** Write, publish and archive notices; see read receipts. */
  noticeManage: 'communication:notice:manage',
  /** Send SMS / email messages to parents; keep SMS templates; see the delivery log. */
  messageSend: 'communication:message:send',
} as const;

export const COMMUNICATION_FLAGS = {
  /** Messages to parents by SMS / email over the channels the school has set up. */
  messages: 'communication.messages',
} as const;

/** all/roles reach staff only; parents/sections reach parents with the parent app. */
export const NOTICE_AUDIENCES = ['all', 'roles', 'parents', 'sections'] as const;
export type NoticeAudience = (typeof NOTICE_AUDIENCES)[number];
export const PARENT_AUDIENCES: readonly NoticeAudience[] = ['parents', 'sections'];
export const NOTICE_AUDIENCE_LABEL: Record<NoticeAudience, string> = {
  all: 'All staff',
  roles: 'Chosen roles',
  parents: 'All parents',
  sections: 'Parents of chosen classes',
};
export const NOTICE_STATUSES = ['draft', 'published', 'archived'] as const;
export type NoticeStatus = (typeof NOTICE_STATUSES)[number];

export const NOTICE_TITLE_MAX = 150;
export const NOTICE_BODY_MAX = 5000;

/** A notice is shown in "For you" up to and including its last day (school date). */
export const noticeExpired = (expiresOn: string | null, today = todayIst()) =>
  expiresOn !== null && expiresOn < today;

/* ------------------------------------------------------------------ write */

const title = z
  .string()
  .trim()
  .min(1, 'Give the notice a title')
  .max(NOTICE_TITLE_MAX, `Keep the title under ${NOTICE_TITLE_MAX} characters`);
const body = z
  .string()
  .trim()
  .min(1, 'Write the notice')
  .max(NOTICE_BODY_MAX, `Keep it under ${NOTICE_BODY_MAX} characters`);
const roleKey = z.string().trim().min(1).max(64);

const audienceRule = (
  v: { audience?: NoticeAudience; audienceRoles?: string[]; audienceSections?: string[] },
  ctx: z.RefinementCtx,
) => {
  if (v.audience === 'roles' && !v.audienceRoles?.length) {
    ctx.addIssue({ code: 'custom', path: ['audienceRoles'], message: 'Choose at least one role' });
  }
  if (v.audience === 'sections' && !v.audienceSections?.length) {
    ctx.addIssue({
      code: 'custom',
      path: ['audienceSections'],
      message: 'Choose at least one class or section',
    });
  }
};

export const NoticeCreateSchema = z
  .object({
    title,
    body,
    audience: z.enum(NOTICE_AUDIENCES),
    audienceRoles: z.array(roleKey).max(30).default([]),
    audienceSections: z.array(z.uuid()).max(200).default([]),
    pinned: z.boolean().default(false),
    expiresOn: IsoDateSchema.nullable().default(null),
    /** true = publish straight away; otherwise saved as a draft. */
    publish: z.boolean().default(false),
  })
  .superRefine(audienceRule);
export type NoticeCreate = z.input<typeof NoticeCreateSchema>;

/** Drafts: any field. Published: only `pinned` and `expiresOn`. */
export const NoticeUpdateSchema = z
  .object({
    title: title.optional(),
    body: body.optional(),
    audience: z.enum(NOTICE_AUDIENCES).optional(),
    audienceRoles: z.array(roleKey).max(30).optional(),
    audienceSections: z.array(z.uuid()).max(200).optional(),
    pinned: z.boolean().optional(),
    expiresOn: IsoDateSchema.nullable().optional(),
  })
  // Lists may be left out (the draft keeps its own); an explicit empty list is refused.
  .superRefine((v, ctx) => {
    if (v.audience === 'roles' && v.audienceRoles !== undefined) audienceRule(v, ctx);
    if (v.audience === 'sections' && v.audienceSections !== undefined) audienceRule(v, ctx);
  });
export type NoticeUpdate = z.input<typeof NoticeUpdateSchema>;

export const NoticeIdParamsSchema = z.object({ id: z.uuid() });

/* ------------------------------------------------------------------- read */

const person = z.object({ userId: z.uuid(), name: z.string() });

/** One line in "For you". */
export const NoticeInboxItemSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  /** First ~200 characters of the body. */
  excerpt: z.string(),
  pinned: z.boolean(),
  expiresOn: IsoDateSchema.nullable(),
  publishedAt: z.string(),
  publishedBy: z.string().nullable(),
  readAt: z.string().nullable(),
});
export const NoticeInboxSchema = z.object({
  data: z.array(NoticeInboxItemSchema),
  unread: z.number().int(),
});
export type NoticeInbox = z.infer<typeof NoticeInboxSchema>;

export const NoticeManageQuerySchema = z.object({
  status: z.enum(NOTICE_STATUSES).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const NoticeManageItemSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: z.enum(NOTICE_STATUSES),
  audience: z.enum(NOTICE_AUDIENCES),
  audienceRoles: z.array(z.string()),
  audienceSections: z.array(z.uuid()),
  pinned: z.boolean(),
  expiresOn: IsoDateSchema.nullable(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
  /** Drafts: null. */
  reads: z.object({ read: z.number().int(), total: z.number().int() }).nullable(),
});
export const NoticeManageListSchema = z.object({
  data: z.array(NoticeManageItemSchema),
  page: z.object({ nextCursor: z.uuid().nullable(), hasMore: z.boolean() }),
});
export type NoticeManageList = z.infer<typeof NoticeManageListSchema>;

export const NoticeSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  body: z.string(),
  status: z.enum(NOTICE_STATUSES),
  audience: z.enum(NOTICE_AUDIENCES),
  audienceRoles: z.array(z.string()),
  audienceSections: z.array(z.uuid()),
  pinned: z.boolean(),
  expiresOn: IsoDateSchema.nullable(),
  expired: z.boolean(),
  publishedAt: z.string().nullable(),
  publishedBy: z.string().nullable(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** The caller's own receipt. */
  readAt: z.string().nullable(),
  canManage: z.boolean(),
  /** Managers only, once published: today's audience split by read / not read. */
  receipts: z
    .object({
      total: z.number().int(),
      read: z.number().int(),
      readers: z.array(person.extend({ readAt: z.string() })),
      unread: z.array(person),
    })
    .nullable(),
});
export type Notice = z.infer<typeof NoticeSchema>;

export const NoticeAudienceRoleSchema = z.object({ key: z.string(), name: z.string() });
/** Sections of the current year, grouped by class for the picker. */
export const NoticeAudienceClassSchema = z.object({
  classLabel: z.string(),
  sections: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export const NoticeAudiencesSchema = z.object({
  roles: z.array(NoticeAudienceRoleSchema),
  classes: z.array(NoticeAudienceClassSchema),
});
export type NoticeAudiences = z.infer<typeof NoticeAudiencesSchema>;

/* --------------------------------------------------- messages (slice 3) */

/** WhatsApp comes later as another channel with its own approved templates. */
export const MESSAGE_CHANNELS = ['sms', 'email'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];
export const MESSAGE_CHANNEL_LABEL: Record<MessageChannel, string> = {
  sms: 'SMS',
  email: 'Email',
};

/** Parent audiences only (staff use notices). Same keys as notices. */
export const MESSAGE_AUDIENCES = ['parents', 'sections'] as const;
export type MessageAudience = (typeof MESSAGE_AUDIENCES)[number];

/** primary = one guardian per child (the primary one, else the first); all = every guardian. */
export const MESSAGE_RECIPIENTS = ['primary', 'all'] as const;
export type MessageRecipients = (typeof MESSAGE_RECIPIENTS)[number];

/**
 * Whose provider account sends: the school's own (console), EakPustak's (on the school's
 * messaging plan: billed or credit packs), or the server's own in development.
 */
export const MESSAGE_ACCOUNTS = ['school', 'eakpustak', 'env'] as const;
export type MessageAccount = (typeof MESSAGE_ACCOUNTS)[number];

export const DELIVERY_STATUSES = ['queued', 'sending', 'sent', 'failed'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
/** What an SMS provider reports after accepting a message (slice 6). */
export const DELIVERY_REPORTS = ['delivered', 'undelivered'] as const;
export type DeliveryReport = (typeof DELIVERY_REPORTS)[number];
/** Body of `POST <callbackUrl>` from the SMS gateway. */
export const DeliveryReportBodySchema = z.object({
  status: z.enum(DELIVERY_REPORTS),
  /** The provider's short reason when not delivered (never the text). */
  error: z.string().trim().max(200).optional(),
});

/** The variable marker of a DLT template, exactly as registered. */
export const DLT_VAR = '{#var#}';
/** DLT allows up to 30 characters per variable. */
export const DLT_VAR_MAX = 30;
export const SMS_TEMPLATE_BODY_MAX = 1000;
export const SMS_TEMPLATE_SLOTS_MAX = 10;

/** How many `{#var#}` slots a template has. */
export const dltSlots = (body: string) => body.split(DLT_VAR).length - 1;

/** What fills one slot: fixed text, or a value per child / for the school. */
export const SLOT_KINDS = ['text', 'child_name', 'class_section', 'school_name'] as const;
export type SlotKind = (typeof SLOT_KINDS)[number];
export const SLOT_KIND_LABEL: Record<SlotKind, string> = {
  text: 'Fixed text',
  child_name: "Child's first name",
  class_section: 'Class and section',
  school_name: 'School name',
};

export const SlotFillSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text'),
    value: z
      .string()
      .trim()
      .min(1, 'Fill in the slot')
      .max(DLT_VAR_MAX, `At most ${DLT_VAR_MAX} characters per slot`),
  }),
  z.object({ kind: z.literal('child_name') }),
  z.object({ kind: z.literal('class_section') }),
  z.object({ kind: z.literal('school_name') }),
]);
export type SlotFill = z.infer<typeof SlotFillSchema>;

/** Fills a template's slots in order; values are cut to DLT's 30 characters. */
export const fillTemplate = (body: string, values: string[]) => {
  const parts = body.split(DLT_VAR);
  return parts.reduce(
    (out, part, i) => (i === 0 ? part : out + (values[i - 1] ?? '').slice(0, DLT_VAR_MAX) + part),
    '',
  );
};

const GSM_7 =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà^{}\\[~]|€';

/** SMS parts a text takes: 160 / 153 plain characters, or 70 / 67 with Hindi, Odia or emoji. */
export const smsParts = (text: string) => {
  const chars = [...text];
  const unicode = chars.some((c) => !GSM_7.includes(c));
  const extended = unicode ? 0 : chars.filter((c) => '^{}\\[~]|€'.includes(c)).length;
  const length = chars.length + extended;
  const [one, many] = unicode ? [70, 67] : [160, 153];
  return length <= one ? 1 : Math.ceil(length / many);
};

const templateName = z
  .string()
  .trim()
  .min(1, 'Name the template')
  .max(60, 'Keep the name under 60 characters');
const dltTemplateId = z
  .string()
  .trim()
  .regex(/^\d{10,30}$/, 'The DLT template id is a long number (from your DLT portal)');
const dltSenderId = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6}$/, 'The sender id (header) has 6 letters or digits, e.g. EKPSTK');
const templateBody = z
  .string()
  .trim()
  .min(1, 'Paste the template text exactly as approved')
  .max(SMS_TEMPLATE_BODY_MAX, `Keep it under ${SMS_TEMPLATE_BODY_MAX} characters`)
  .refine(
    (b) => dltSlots(b) <= SMS_TEMPLATE_SLOTS_MAX,
    `At most ${SMS_TEMPLATE_SLOTS_MAX} ${DLT_VAR} slots`,
  );

export const SmsTemplateCreateSchema = z.object({
  name: templateName,
  dltTemplateId,
  senderId: dltSenderId,
  body: templateBody,
});
export type SmsTemplateCreate = z.input<typeof SmsTemplateCreateSchema>;

/** Before first use: any field. Once used: name and active only (the log refers to it). */
export const SmsTemplateUpdateSchema = z.object({
  name: templateName.optional(),
  dltTemplateId: dltTemplateId.optional(),
  senderId: dltSenderId.optional(),
  body: templateBody.optional(),
  active: z.boolean().optional(),
});
export type SmsTemplateUpdate = z.input<typeof SmsTemplateUpdateSchema>;

export const SmsTemplateSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  dltTemplateId: z.string(),
  senderId: z.string(),
  body: z.string(),
  slots: z.number().int(),
  active: z.boolean(),
  /** Used by a message: only name and active can change, and it can't be deleted. */
  used: z.boolean(),
  createdAt: z.string(),
});
export type SmsTemplate = z.infer<typeof SmsTemplateSchema>;
export const SmsTemplateListSchema = z.object({ data: z.array(SmsTemplateSchema) });

const channelState = z.object({
  available: z.boolean(),
  account: z.enum(MESSAGE_ACCOUNTS).nullable(),
  /** Why it can't be used, in words for the office. */
  reason: z.string().nullable(),
});
const usageSchema = z.object({
  units: z.number().int(),
  amountPaise: z.number().int(),
  credits: z.number().int(),
});

/** The school's plan for messages on EakPustak's account, and this month's use. */
export const MessagingPlanInfoSchema = z.object({
  mode: z.enum(['billed', 'credits']),
  /** billed: paise per SMS part / per email, before GST. */
  smsPartPaise: z.number().int(),
  emailPaise: z.number().int(),
  /** credits: per email (an SMS part is 1 credit). */
  emailCredits: z.number().int(),
  /** credits: what's left; billed: null. */
  creditsLeft: z.number().int().nullable(),
  month: z.object({ month: z.string(), sms: usageSchema, email: usageSchema }),
});
export type MessagingPlanInfo = z.infer<typeof MessagingPlanInfoSchema>;

export const MessageChannelsSchema = z.object({
  /** The `communication.messages` flag is on. */
  enabled: z.boolean(),
  sms: channelState,
  email: channelState,
  plan: MessagingPlanInfoSchema.nullable(),
});
export type MessageChannels = z.infer<typeof MessageChannelsSchema>;

export const MessageCreateSchema = z
  .object({
    channel: z.enum(MESSAGE_CHANNELS),
    audience: z.enum(MESSAGE_AUDIENCES),
    audienceSections: z.array(z.uuid()).max(200).default([]),
    recipients: z.enum(MESSAGE_RECIPIENTS).default('primary'),
    /** Sent about this notice (shown in the log and on the notice). */
    noticeId: z.uuid().nullable().default(null),
    /** SMS: an active template and one fill per slot. */
    templateId: z.uuid().optional(),
    slots: z.array(SlotFillSchema).max(SMS_TEMPLATE_SLOTS_MAX).default([]),
    /** Email: subject and plain-text body. */
    subject: z.string().trim().min(1, 'Write a subject').max(150).optional(),
    body: z.string().trim().min(1, 'Write the message').max(NOTICE_BODY_MAX).optional(),
    /** true = count and show a sample only; nothing is sent. */
    preview: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.audience === 'sections' && !v.audienceSections.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['audienceSections'],
        message: 'Choose at least one class or section',
      });
    }
    if (v.channel === 'sms' && !v.templateId) {
      ctx.addIssue({ code: 'custom', path: ['templateId'], message: 'Choose an SMS template' });
    }
    if (v.channel === 'email') {
      if (!v.subject)
        ctx.addIssue({ code: 'custom', path: ['subject'], message: 'Write a subject' });
      if (!v.body) ctx.addIssue({ code: 'custom', path: ['body'], message: 'Write the message' });
    }
  });
export type MessageCreate = z.input<typeof MessageCreateSchema>;

export const MessagePreviewSchema = z.object({
  /** Messages that would go out (one per phone / email, per child when a slot is per child). */
  messages: z.number().int(),
  /** Children in the audience. */
  children: z.number().int(),
  /** Guardians chosen who have no mobile number / email. */
  noContact: z.number().int(),
  /** SMS parts in the longest message (cost hint); email: 0. */
  smsParts: z.number().int(),
  /** The first message as it will read. */
  sample: z.string().nullable(),
  /** What it costs on EakPustak's account (null on the school's own account). */
  cost: z
    .object({
      /** SMS parts or emails. */
      units: z.number().int(),
      /** billed: paise before GST; credits: null. */
      amountPaise: z.number().int().nullable(),
      /** credits: credits needed and left now; billed: null. */
      credits: z.number().int().nullable(),
      creditsLeft: z.number().int().nullable(),
    })
    .nullable(),
});
export type MessagePreview = z.infer<typeof MessagePreviewSchema>;

const deliveryCounts = z.object({
  total: z.number().int(),
  queued: z.number().int(),
  sent: z.number().int(),
  failed: z.number().int(),
  /** Of the sent ones, what the provider reported back (slice 6); the rest have no report yet. */
  delivered: z.number().int(),
  undelivered: z.number().int(),
});

export const MessageSummarySchema = z.object({
  id: z.uuid(),
  channel: z.enum(MESSAGE_CHANNELS),
  audience: z.enum(MESSAGE_AUDIENCES),
  audienceSections: z.array(z.uuid()),
  recipients: z.enum(MESSAGE_RECIPIENTS),
  account: z.enum(MESSAGE_ACCOUNTS),
  /** SMS: the template's name; email: the subject. */
  title: z.string(),
  noticeId: z.uuid().nullable(),
  status: z.enum(['sending', 'done']),
  counts: deliveryCounts,
  createdBy: z.string().nullable(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type MessageSummary = z.infer<typeof MessageSummarySchema>;

export const MessageListQuerySchema = z.object({
  noticeId: z.uuid().optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const MessageListSchema = z.object({
  data: z.array(MessageSummarySchema),
  page: z.object({ nextCursor: z.uuid().nullable(), hasMore: z.boolean() }),
});
export type MessageList = z.infer<typeof MessageListSchema>;

export const MessageDeliverySchema = z.object({
  id: z.uuid(),
  to: z.string(),
  name: z.string(),
  /** The child / children it is about, e.g. "Aarav (8-A)". */
  about: z.string(),
  status: z.enum(DELIVERY_STATUSES),
  error: z.string().nullable(),
  sentAt: z.string().nullable(),
  /** The provider's delivery report for a sent SMS, when one came (slice 6). */
  report: z.enum(DELIVERY_REPORTS).nullable(),
  reportedAt: z.string().nullable(),
});
export const MessageSchema = MessageSummarySchema.extend({
  /** SMS: the template text; email: the body. */
  body: z.string(),
  subject: z.string().nullable(),
  noticeTitle: z.string().nullable(),
  deliveries: z.array(MessageDeliverySchema),
});
export type Message = z.infer<typeof MessageSchema>;
export const MessageIdParamsSchema = z.object({ id: z.uuid() });
