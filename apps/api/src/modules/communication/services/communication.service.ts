import {
  COMMUNICATION_PERMISSIONS,
  noticeExpired,
  todayIst,
  type Notice,
  type NoticeAudience,
  type NoticeAudiences,
  type NoticeInbox,
  type NoticeManageList,
  type NoticeStatus,
  type NoticeUpdate,
  type NoticeCreateSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type {
  AuditRequestMeta,
  PlatformContext,
  Principal,
  Tx,
} from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { markReadByKey, notify } from '../../core-notifications/index.js';
import { staffRoles, usersHolding } from '../../core-rbac/index.js';
import {
  communicationRepo,
  fromDbDate,
  toDbDate,
  type NoticeRow,
} from '../repo/communication.repo.js';

const P = COMMUNICATION_PERMISSIONS;
const INBOX_LIMIT = 100;

type NoticeCreateInput = z.output<typeof NoticeCreateSchema>;

/** The notification of a notice, per user: opening the notice clears it. */
const notificationKey = (noticeId: string) => `communication.notice:${noticeId}`;

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

const excerpt = (body: string) => {
  const flat = body.replace(/\s+/g, ' ').trim();
  return flat.length > 200 ? `${flat.slice(0, 199)}…` : flat;
};

const isManager = (who: Principal) => scopeFor(who, P.noticeManage) !== null;

/** Is this published notice addressed to the caller (by role)? */
const addressedTo = (n: Pick<NoticeRow, 'audience' | 'audienceRoles'>, who: Principal) =>
  n.audience === 'all' || n.audienceRoles.some((r) => who.roles.includes(r));

export function communicationService(ctx: PlatformContext) {
  const changed = (id: string) => ctx.sse.broadcast('communication.changed', { id });

  /** Today's audience of a notice: active users who may read notices and match its roles. */
  const recipients = (n: { audience: NoticeAudience; audienceRoles: string[] }) =>
    usersHolding(ctx.db, P.noticeRead, n.audience === 'roles' ? n.audienceRoles : undefined);

  /** Known, non-portal role keys, de-duplicated; refuses anything else. */
  async function checkRoles(keys: string[]): Promise<string[]> {
    const unique = [...new Set(keys)];
    const known = new Set((await staffRoles(ctx.db)).map((r) => r.key));
    const bad = unique.filter((k) => !known.has(k));
    if (bad.length) {
      throw invalid(
        'audienceRoles',
        `Notices can go to staff roles only (not: ${bad.join(', ')}). Parents and students come with the portals.`,
      );
    }
    return unique;
  }

  const checkLastDay = (expiresOn: string | null) => {
    if (noticeExpired(expiresOn)) throw invalid('expiresOn', "The last day can't be in the past.");
  };

  async function load(id: string) {
    const n = await communicationRepo.find(ctx.db, id);
    if (!n) throw errors.notFound('Notice');
    return n;
  }

  /** What the audit log keeps: settings and field names, never the title or body text. */
  const auditShape = (n: NoticeRow) => ({
    status: n.status,
    audience: n.audience,
    audienceRoles: n.audienceRoles,
    pinned: n.pinned,
    expiresOn: fromDbDate(n.expiresOn),
  });

  /** Inside the publishing transaction: tell today's audience (not the publisher). */
  async function announce(tx: Tx, n: NoticeRow, actorId: string | null) {
    const people = await recipients(n);
    await notify(tx, {
      userIds: people.map((p) => p.id).filter((id) => id !== actorId),
      type: 'communication.notice.published',
      title: `New notice: ${n.title}`,
      link: `/notices/${n.id}`,
      data: { noticeId: n.id },
      dedupeKey: notificationKey(n.id),
    });
    await ctx.events.publish(tx, 'communication.notice.published', {
      noticeId: n.id,
      audience: n.audience,
      audienceRoles: n.audienceRoles,
    });
  }

  async function detail(who: Principal, id: string): Promise<Notice> {
    const n = await load(id);
    const manager = isManager(who);
    const visible = n.status === 'published' && addressedTo(n, who);
    // Not addressed to you looks the same as not existing (no leaking what others were told).
    if (!manager && !visible) throw errors.notFound('Notice');

    const [reads, names, people] = await Promise.all([
      communicationRepo.reads(ctx.db, [n.id]),
      communicationRepo.names(ctx.db, n.publishedBy ? [n.publishedBy] : []),
      manager && n.status !== 'draft' ? recipients(n) : Promise.resolve(null),
    ]);
    const byUser = reads.get(n.id) ?? new Map<string, Date>();
    const expiresOn = fromDbDate(n.expiresOn);
    return {
      id: n.id,
      title: n.title,
      body: n.body,
      status: n.status,
      audience: n.audience,
      audienceRoles: n.audienceRoles,
      pinned: n.pinned,
      expiresOn,
      expired: noticeExpired(expiresOn),
      publishedAt: n.publishedAt?.toISOString() ?? null,
      publishedBy: n.publishedBy ? (names.get(n.publishedBy) ?? null) : null,
      archivedAt: n.archivedAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
      readAt: byUser.get(who.userId)?.toISOString() ?? null,
      canManage: manager,
      receipts: people
        ? {
            total: people.length,
            read: people.filter((p) => byUser.has(p.id)).length,
            readers: people
              .filter((p) => byUser.has(p.id))
              .map((p) => ({ userId: p.id, name: p.name, readAt: byUser.get(p.id)!.toISOString() }))
              .sort((a, b) => a.readAt.localeCompare(b.readAt)),
            unread: people
              .filter((p) => !byUser.has(p.id))
              .map((p) => ({ userId: p.id, name: p.name })),
          }
        : null,
    };
  }

  return {
    async inbox(who: Principal): Promise<NoticeInbox> {
      const rows = await communicationRepo.inbox(
        ctx.db,
        who.userId,
        who.roles,
        todayIst(),
        INBOX_LIMIT,
      );
      const names = await communicationRepo.names(
        ctx.db,
        rows.flatMap((n) => (n.publishedBy ? [n.publishedBy] : [])),
      );
      const data = rows.map((n) => ({
        id: n.id,
        title: n.title,
        excerpt: excerpt(n.body),
        pinned: n.pinned,
        expiresOn: fromDbDate(n.expiresOn),
        publishedAt: n.publishedAt!.toISOString(),
        publishedBy: n.publishedBy ? (names.get(n.publishedBy) ?? null) : null,
        readAt: n.reads[0]?.readAt.toISOString() ?? null,
      }));
      return { data, unread: data.filter((n) => !n.readAt).length };
    },

    async manage(opts: {
      status?: NoticeStatus;
      cursor?: string;
      limit: number;
    }): Promise<NoticeManageList> {
      const rows = await communicationRepo.list(ctx.db, opts);
      const hasMore = rows.length > opts.limit;
      const page = rows.slice(0, opts.limit);
      const sent = page.filter((n) => n.status !== 'draft');
      const reads = await communicationRepo.reads(
        ctx.db,
        sent.map((n) => n.id),
      );
      // Notices often share an audience; look each one up once.
      const audiences = new Map<string, Promise<Set<string>>>();
      const audienceOf = (n: NoticeRow) => {
        const key = n.audience === 'all' ? 'all' : [...n.audienceRoles].sort().join(',');
        if (!audiences.has(key)) {
          audiences.set(
            key,
            recipients(n).then((ps) => new Set(ps.map((p) => p.id))),
          );
        }
        return audiences.get(key)!;
      };
      const data = await Promise.all(
        page.map(async (n) => {
          let counts: { read: number; total: number } | null = null;
          if (n.status !== 'draft') {
            const people = await audienceOf(n);
            const byUser = reads.get(n.id);
            const read = byUser ? [...byUser.keys()].filter((u) => people.has(u)).length : 0;
            counts = { read, total: people.size };
          }
          return {
            id: n.id,
            title: n.title,
            status: n.status,
            audience: n.audience,
            audienceRoles: n.audienceRoles,
            pinned: n.pinned,
            expiresOn: fromDbDate(n.expiresOn),
            publishedAt: n.publishedAt?.toISOString() ?? null,
            updatedAt: n.updatedAt.toISOString(),
            reads: counts,
          };
        }),
      );
      return { data, page: { nextCursor: hasMore ? page[page.length - 1]!.id : null, hasMore } };
    },

    async audiences(): Promise<NoticeAudiences> {
      return { roles: await staffRoles(ctx.db) };
    },

    detail,

    async create(who: Principal, body: NoticeCreateInput, meta: AuditRequestMeta): Promise<Notice> {
      const audienceRoles = body.audience === 'roles' ? await checkRoles(body.audienceRoles) : [];
      if (body.publish) checkLastDay(body.expiresOn);
      const now = new Date();
      const n = await ctx.db.$transaction(async (tx) => {
        const created = await communicationRepo.create(tx, {
          title: body.title,
          body: body.body,
          audience: body.audience,
          audienceRoles,
          pinned: body.pinned,
          expiresOn: body.expiresOn ? toDbDate(body.expiresOn) : null,
          status: body.publish ? 'published' : 'draft',
          publishedAt: body.publish ? now : null,
          publishedBy: body.publish ? meta.actorId : null,
          createdBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: body.publish ? 'communication.notice.publish' : 'communication.notice.create',
          entity: 'notice',
          entityId: created.id,
          after: auditShape(created),
        });
        if (body.publish) await announce(tx, created, meta.actorId);
        return created;
      });
      changed(n.id);
      return detail(who, n.id);
    },

    /** Drafts: any field. Published: pin and last day only (text is locked). Archived: nothing. */
    async update(
      who: Principal,
      id: string,
      body: NoticeUpdate,
      meta: AuditRequestMeta,
    ): Promise<Notice> {
      const n = await load(id);
      if (n.status === 'archived') throw errors.conflict("Archived notices can't be changed.");
      const content = (['title', 'body', 'audience', 'audienceRoles'] as const).filter(
        (k) => body[k] !== undefined,
      );
      if (n.status === 'published' && content.length) {
        throw errors.conflict(
          "A published notice's text and audience can't change, so read receipts stay true. Archive it and publish a new one.",
        );
      }
      const data: Parameters<typeof communicationRepo.update>[2] = { updatedBy: meta.actorId };
      const fields: string[] = [];
      if (body.title !== undefined && body.title !== n.title) {
        data.title = body.title;
        fields.push('title');
      }
      if (body.body !== undefined && body.body !== n.body) {
        data.body = body.body;
        fields.push('body');
      }
      if (body.audience !== undefined || body.audienceRoles !== undefined) {
        const audience = body.audience ?? n.audience;
        const roles =
          audience === 'roles' ? await checkRoles(body.audienceRoles ?? n.audienceRoles) : [];
        if (audience === 'roles' && !roles.length) {
          throw invalid('audienceRoles', 'Choose at least one role');
        }
        if (audience !== n.audience) fields.push('audience');
        if (roles.join() !== n.audienceRoles.join()) fields.push('audienceRoles');
        data.audience = audience;
        data.audienceRoles = roles;
      }
      if (body.pinned !== undefined && body.pinned !== n.pinned) {
        data.pinned = body.pinned;
        fields.push('pinned');
      }
      if (body.expiresOn !== undefined && body.expiresOn !== fromDbDate(n.expiresOn)) {
        if (n.status === 'published') checkLastDay(body.expiresOn);
        data.expiresOn = body.expiresOn ? toDbDate(body.expiresOn) : null;
        fields.push('expiresOn');
      }
      if (!fields.length) return detail(who, id);

      await ctx.db.$transaction(async (tx) => {
        const after = await communicationRepo.update(tx, id, data);
        await ctx.audit.record(tx, meta, {
          action: 'communication.notice.update',
          entity: 'notice',
          entityId: id,
          before: auditShape(n),
          after: { ...auditShape(after), fields },
        });
      });
      changed(id);
      return detail(who, id);
    },

    async publish(who: Principal, id: string, meta: AuditRequestMeta): Promise<Notice> {
      const n = await load(id);
      if (n.status !== 'draft') throw errors.conflict('Only drafts can be published.');
      checkLastDay(fromDbDate(n.expiresOn));
      if (n.audience === 'roles') await checkRoles(n.audienceRoles);
      await ctx.db.$transaction(async (tx) => {
        const after = await communicationRepo.update(tx, id, {
          status: 'published',
          publishedAt: new Date(),
          publishedBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'communication.notice.publish',
          entity: 'notice',
          entityId: id,
          before: auditShape(n),
          after: auditShape(after),
        });
        await announce(tx, after, meta.actorId);
      });
      changed(id);
      return detail(who, id);
    },

    async archive(who: Principal, id: string, meta: AuditRequestMeta): Promise<Notice> {
      const n = await load(id);
      if (n.status !== 'published')
        throw errors.conflict('Only published notices can be archived.');
      await ctx.db.$transaction(async (tx) => {
        const after = await communicationRepo.update(tx, id, {
          status: 'archived',
          archivedAt: new Date(),
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'communication.notice.archive',
          entity: 'notice',
          entityId: id,
          before: auditShape(n),
          after: auditShape(after),
        });
      });
      changed(id);
      return detail(who, id);
    },

    async remove(id: string, meta: AuditRequestMeta) {
      const n = await load(id);
      if (n.status !== 'draft') {
        throw errors.conflict('Only drafts can be deleted. Archive a published notice instead.');
      }
      await ctx.db.$transaction(async (tx) => {
        await communicationRepo.remove(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'communication.notice.delete',
          entity: 'notice',
          entityId: id,
          before: auditShape(n),
        });
      });
      changed(id);
      return { ok: true as const };
    },

    /**
     * Records the caller's receipt (first open wins) and clears the matching notification.
     * Managers outside the audience can open a notice, but their opening isn't a receipt.
     */
    async markRead(who: Principal, id: string) {
      const n = await load(id);
      const visible = n.status === 'published' && addressedTo(n, who);
      if (!visible) {
        if (!isManager(who)) throw errors.notFound('Notice');
        return { readAt: null };
      }
      const readAt = await ctx.db.$transaction(async (tx) => {
        const at = await communicationRepo.markRead(tx, id, who.userId);
        await markReadByKey(tx, who.userId, notificationKey(id));
        return at;
      });
      // No school-wide broadcast per read (it would refetch every open tab); managers' views
      // pick receipts up on their next fetch. The reader's bell refreshes itself.
      return { readAt: readAt.toISOString() };
    },
  };
}
