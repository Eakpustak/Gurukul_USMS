import {
  COMMUNICATION_PERMISSIONS,
  isStaffRole,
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
import { markReadByKey, notify, words } from '../../core-notifications/index.js';
import { listYearClasses } from '../../academics/index.js';
import { academicYearOn } from '../../core-settings/index.js';
import { staffRoles, usersHolding } from '../../core-rbac/index.js';
import { childSections, parentsInSections } from '../../students/index.js';
import {
  communicationRepo,
  fromDbDate,
  type InboxAudience,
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

type Audience = Pick<NoticeRow, 'audience' | 'audienceRoles' | 'audienceSections'>;

/** Is this published notice addressed to the caller? */
const addressedTo = (n: Audience, to: InboxAudience) => {
  switch (n.audience) {
    case 'all':
      return to.staff;
    case 'roles':
      return n.audienceRoles.some((r) => to.roleKeys.includes(r));
    case 'parents':
      return to.parent;
    case 'sections':
      return n.audienceSections.some((id) => to.sectionIds.includes(id));
  }
};

export function communicationService(ctx: PlatformContext) {
  const changed = (id: string) => ctx.sse.broadcast('communication.changed', { id });

  /** Who the caller is for matching notices: staff roles, and (parents) their children's sections. */
  async function audienceOfCaller(who: Principal): Promise<InboxAudience> {
    const parent = who.roles.includes('parent');
    return {
      staff: who.roles.some(isStaffRole),
      roleKeys: who.roles.filter(isStaffRole),
      parent,
      sectionIds: parent ? await childSections(ctx.db, who.userId) : [],
    };
  }

  /**
   * Today's audience of a notice: active users who may read notices and match it. Staff
   * audiences never include parent-only logins, and parent audiences only parents.
   */
  async function recipients(n: {
    audience: NoticeAudience;
    audienceRoles: string[];
    audienceSections: string[];
  }) {
    switch (n.audience) {
      case 'all':
        return usersHolding(
          ctx.db,
          P.noticeRead,
          (await staffRoles(ctx.db)).map((r) => r.key),
        );
      case 'roles':
        return usersHolding(ctx.db, P.noticeRead, n.audienceRoles);
      case 'parents':
        return usersHolding(ctx.db, P.noticeRead, ['parent']);
      case 'sections': {
        const ids = new Set(await parentsInSections(ctx.db, n.audienceSections));
        const parents = await usersHolding(ctx.db, P.noticeRead, ['parent']);
        return parents.filter((p) => ids.has(p.id));
      }
    }
  }

  /** Sections of the current year, by class (for the picker and for checking a choice). */
  async function currentClasses() {
    const year = await academicYearOn(ctx.db, todayIst());
    if (!year) return [];
    return (await listYearClasses(ctx.db, year.id))
      .filter((c) => c.sections.length)
      .map((c) => ({
        classLabel: c.label,
        sections: c.sections.map((x) => ({ id: x.id, name: x.name })),
      }));
  }

  /** Sections of the current year, de-duplicated; refuses anything else. */
  async function checkSections(ids: string[]): Promise<string[]> {
    const unique = [...new Set(ids)];
    const known = new Set((await currentClasses()).flatMap((c) => c.sections.map((x) => x.id)));
    if (unique.some((id) => !known.has(id))) {
      throw invalid('audienceSections', 'Choose sections of the current academic year.');
    }
    return unique;
  }

  /** Known, non-portal role keys, de-duplicated; refuses anything else. */
  async function checkRoles(keys: string[]): Promise<string[]> {
    const unique = [...new Set(keys)];
    const known = new Set((await staffRoles(ctx.db)).map((r) => r.key));
    const bad = unique.filter((k) => !known.has(k));
    if (bad.length) {
      throw invalid(
        'audienceRoles',
        `Choose staff roles only (not: ${bad.join(', ')}). For parents, pick "All parents" or classes.`,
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
    audienceSections: n.audienceSections,
    pinned: n.pinned,
    expiresOn: fromDbDate(n.expiresOn),
  });

  /** Inside the publishing transaction: tell today's audience (not the publisher). */
  async function announce(tx: Tx, n: NoticeRow, actorId: string | null) {
    const people = await recipients(n);
    await notify(tx, {
      userIds: people.map((p) => p.id).filter((id) => id !== actorId),
      type: 'communication.notice.published',
      title: words('New notice: {title}', { title: n.title }),
      link: `/notices/${n.id}`,
      data: { noticeId: n.id },
      dedupeKey: notificationKey(n.id),
    });
    await ctx.events.publish(tx, 'communication.notice.published', {
      noticeId: n.id,
      audience: n.audience,
      audienceRoles: n.audienceRoles,
      audienceSections: n.audienceSections,
    });
  }

  async function detail(who: Principal, id: string): Promise<Notice> {
    const n = await load(id);
    const manager = isManager(who);
    const visible = n.status === 'published' && addressedTo(n, await audienceOfCaller(who));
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
      audienceSections: n.audienceSections,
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
        await audienceOfCaller(who),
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
        const list = n.audience === 'roles' ? n.audienceRoles : n.audienceSections;
        const key = `${n.audience}:${[...list].sort().join(',')}`;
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
            audienceSections: n.audienceSections,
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
      const [roles, classes] = await Promise.all([staffRoles(ctx.db), currentClasses()]);
      return { roles, classes };
    },

    detail,

    async create(who: Principal, body: NoticeCreateInput, meta: AuditRequestMeta): Promise<Notice> {
      const audienceRoles = body.audience === 'roles' ? await checkRoles(body.audienceRoles) : [];
      const audienceSections =
        body.audience === 'sections' ? await checkSections(body.audienceSections) : [];
      if (body.publish) checkLastDay(body.expiresOn);
      const now = new Date();
      const n = await ctx.db.$transaction(async (tx) => {
        const created = await communicationRepo.create(tx, {
          title: body.title,
          body: body.body,
          audience: body.audience,
          audienceRoles,
          audienceSections,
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
      const content = (
        ['title', 'body', 'audience', 'audienceRoles', 'audienceSections'] as const
      ).filter((k) => body[k] !== undefined);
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
      if (
        body.audience !== undefined ||
        body.audienceRoles !== undefined ||
        body.audienceSections !== undefined
      ) {
        const audience = body.audience ?? n.audience;
        const roles =
          audience === 'roles' ? await checkRoles(body.audienceRoles ?? n.audienceRoles) : [];
        if (audience === 'roles' && !roles.length) {
          throw invalid('audienceRoles', 'Choose at least one role');
        }
        const sections =
          audience === 'sections'
            ? await checkSections(body.audienceSections ?? n.audienceSections)
            : [];
        if (audience === 'sections' && !sections.length) {
          throw invalid('audienceSections', 'Choose at least one class or section');
        }
        if (audience !== n.audience) fields.push('audience');
        if (roles.join() !== n.audienceRoles.join()) fields.push('audienceRoles');
        if (sections.join() !== n.audienceSections.join()) fields.push('audienceSections');
        data.audience = audience;
        data.audienceRoles = roles;
        data.audienceSections = sections;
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
      // A draft from last year may point at old sections: publishing needs this year's.
      if (n.audience === 'sections') await checkSections(n.audienceSections);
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
      const visible = n.status === 'published' && addressedTo(n, await audienceOfCaller(who));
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
