import {
  EVENTS_PERMISSIONS,
  todayIst,
  type EventAudience,
  type EventAudiences,
  type EventCategory,
  type EventInputSchema,
  type EventList,
  type SchoolEvent,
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
import { getSectionPlacement, listYearClasses } from '../../academics/index.js';
import { notify } from '../../core-notifications/index.js';
import { staffRoles, usersHolding } from '../../core-rbac/index.js';
import { academicYearOn, holidaysBetween } from '../../core-settings/index.js';
import { childSections, parentsInSections } from '../../students/index.js';
import { eventsRepo, fromDbDate, toDbDate, type EventRow } from '../repo/events.repo.js';

type EventBody = z.output<typeof EventInputSchema>;

const P = EVENTS_PERMISSIONS;
/** Default window when no range is asked for: today and the next 30 days. */
const DEFAULT_DAYS = 30;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });

const dayFmt = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const day = (iso: string) => dayFmt.format(new Date(`${iso}T00:00:00Z`));
/** "Thu, 3 Dec, 09:30" / "Mon, 7 Dec – Wed, 9 Dec" for the notification body. */
const when = (e: EventRow) => {
  const s = fromDbDate(e.startDate);
  const t = fromDbDate(e.endDate);
  return `${day(s)}${t !== s ? ` – ${day(t)}` : ''}${e.startTime ? `, ${e.startTime}` : ''}`;
};

/** What the audit log keeps: dates, kind and audience; never the description. */
const auditShape = (e: EventRow) => ({
  title: e.title,
  category: e.category,
  audience: e.audience,
  audienceSections: e.audienceSections,
  startDate: fromDbDate(e.startDate),
  endDate: fromDbDate(e.endDate),
  startTime: e.startTime,
  endTime: e.endTime,
});

const columns = (b: EventBody) => ({
  title: b.title,
  description: b.description,
  location: b.location,
  category: b.category,
  audience: b.audience,
  audienceSections: b.audienceSections,
  startDate: toDbDate(b.startDate),
  endDate: toDbDate(b.endDate),
  startTime: b.startTime,
  endTime: b.endTime,
});

/**
 * School events. Staff (read scope `all`) see every event; parents (scope `own-children`) see
 * events for everyone and those for their children's current sections. Holidays come from the
 * school calendar, read-only. Saving can tell the audience in the app (`notify`).
 */
export function eventsService(ctx: PlatformContext) {
  const changed = (id: string) => ctx.sse.broadcast('events.changed', { id });
  const staffView = (who: Principal) => scopeFor(who, P.read) === 'all';

  async function load(id: string) {
    const e = await eventsRepo.find(ctx.db, id);
    if (!e) throw errors.notFound('Event');
    return e;
  }

  /** "Class 8 · A" per section id; a section that no longer exists is left out. */
  async function labels(ids: string[]) {
    const unique = [...new Set(ids)];
    const found = await Promise.all(unique.map((id) => getSectionPlacement(ctx.db, id)));
    return new Map(
      found
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .map((p) => [p.sectionId, `${p.classLabel} · ${p.sectionName}`]),
    );
  }

  const shape = (e: EventRow, names: Map<string, string>): SchoolEvent => ({
    id: e.id,
    title: e.title,
    description: e.description,
    location: e.location,
    category: e.category as EventCategory,
    audience: e.audience as EventAudience,
    audienceSections: e.audienceSections
      .filter((id) => names.has(id))
      .map((id) => ({ sectionId: id, label: names.get(id)! })),
    startDate: fromDbDate(e.startDate),
    endDate: fromDbDate(e.endDate),
    startTime: e.startTime,
    endTime: e.endTime,
    updatedAt: e.updatedAt.toISOString(),
  });
  const one = async (e: EventRow) => shape(e, await labels(e.audienceSections));

  /** Sections of the current year by class. */
  async function currentClasses() {
    const year = await academicYearOn(ctx.db, todayIst());
    if (!year) return { yearLabel: null, classes: [] };
    const classes = (await listYearClasses(ctx.db, year.id))
      .filter((c) => c.sections.length)
      .map((c) => ({
        classLabel: c.label,
        sections: c.sections.map((x) => ({ id: x.id, name: x.name })),
      }));
    return { yearLabel: year.label, classes };
  }

  /** Current-year sections only; an event keeps the sections it already had (older years). */
  async function checkSections(body: EventBody, kept: string[] = []) {
    if (body.audience !== 'sections') return;
    const known = new Set([
      ...kept,
      ...(await currentClasses()).classes.flatMap((c) => c.sections.map((x) => x.id)),
    ]);
    if (body.audienceSections.some((id) => !known.has(id)))
      throw invalid('audienceSections', 'Choose sections of the current academic year.');
  }

  /**
   * Today's audience, as login ids: staff who may read events (never parent-only logins), and
   * for everyone / sections the parents too. Section events reach those sections' parents and
   * class teachers, not every staff member's bell.
   */
  async function recipients(e: EventRow): Promise<string[]> {
    const staffKeys = (await staffRoles(ctx.db)).map((r) => r.key);
    const staff = async () => (await usersHolding(ctx.db, P.read, staffKeys)).map((u) => u.id);
    const parents = async () => (await usersHolding(ctx.db, P.read, ['parent'])).map((u) => u.id);
    switch (e.audience) {
      case 'staff':
        return staff();
      case 'everyone':
        return [...(await staff()), ...(await parents())];
      default: {
        const inSections = new Set(await parentsInSections(ctx.db, e.audienceSections));
        const teachers = await Promise.all(
          e.audienceSections.map((id) => ctx.scopes.classTeachersOf(id)),
        );
        const readers = new Set([...(await staff()), ...(await parents())]);
        return [...(await parents()).filter((id) => inSections.has(id)), ...teachers.flat()].filter(
          (id) => readers.has(id),
        );
      }
    }
  }

  /** Inside the saving transaction: one bell notification per save, not to the person saving. */
  async function announce(tx: Tx, e: EventRow, isNew: boolean, actorId: string | null) {
    const userIds = (await recipients(e)).filter((id) => id !== actorId);
    return notify(tx, {
      userIds,
      type: 'events.event.announced',
      title: `${isNew ? 'New event' : 'Event changed'}: ${e.title}`,
      body: when(e),
      link: `/events?month=${fromDbDate(e.startDate).slice(0, 7)}`,
      data: { eventId: e.id },
      dedupeKey: `events.event:${e.id}:${e.updatedAt.getTime()}`,
    });
  }

  return {
    async list(who: Principal, q: { from?: string; to?: string }): Promise<EventList> {
      const today = todayIst();
      const from = q.from ?? (q.to ? addDays(q.to, -DEFAULT_DAYS) : today);
      // Both given: the query schema caps the range; one given: a 31-day window.
      const to = q.to ?? addDays(from, DEFAULT_DAYS);
      const parentOf = staffView(who) ? undefined : await childSections(ctx.db, who.userId);
      const [events, holidays] = await Promise.all([
        eventsRepo.between(ctx.db, from, to, parentOf),
        holidaysBetween(ctx.db, from, to),
      ]);
      // Parents only learn the labels of their own children's sections.
      const names = await labels(
        events.flatMap((e) =>
          parentOf ? e.audienceSections.filter((id) => parentOf.includes(id)) : e.audienceSections,
        ),
      );
      return {
        from,
        to,
        today,
        events: events.map((e) => shape(e, names)),
        holidays,
        canManage: scopeFor(who, P.manage) !== null,
      };
    },

    async get(who: Principal, id: string): Promise<SchoolEvent> {
      const e = await load(id);
      if (staffView(who)) return one(e);
      // Parents never learn that an event not meant for them exists.
      const mine = await childSections(ctx.db, who.userId);
      const sections = e.audienceSections.filter((s) => mine.includes(s));
      const visible = e.audience === 'everyone' || (e.audience === 'sections' && sections.length);
      if (!visible) throw errors.notFound('Event');
      return shape(e, await labels(sections));
    },

    audiences: (): Promise<EventAudiences> => currentClasses(),

    async create(body: EventBody, meta: AuditRequestMeta): Promise<SchoolEvent> {
      await checkSections(body);
      const e = await ctx.db.$transaction(async (tx) => {
        const created = await eventsRepo.create(tx, {
          ...columns(body),
          createdBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        const told = body.notify ? await announce(tx, created, true, meta.actorId) : 0;
        await ctx.audit.record(tx, meta, {
          action: 'events.event.create',
          entity: 'event',
          entityId: created.id,
          after: { ...auditShape(created), notified: body.notify ? told : null },
        });
        return created;
      });
      changed(e.id);
      return one(e);
    },

    async update(id: string, body: EventBody, meta: AuditRequestMeta): Promise<SchoolEvent> {
      const before = await load(id);
      await checkSections(body, before.audienceSections);
      const e = await ctx.db.$transaction(async (tx) => {
        const after = await eventsRepo.update(tx, id, {
          ...columns(body),
          updatedBy: meta.actorId,
        });
        const told = body.notify ? await announce(tx, after, false, meta.actorId) : 0;
        await ctx.audit.record(tx, meta, {
          action: 'events.event.update',
          entity: 'event',
          entityId: id,
          before: auditShape(before),
          after: { ...auditShape(after), notified: body.notify ? told : null },
        });
        return after;
      });
      changed(id);
      return one(e);
    },

    async remove(id: string, meta: AuditRequestMeta) {
      const before = await load(id);
      await ctx.db.$transaction(async (tx) => {
        await eventsRepo.remove(tx, id);
        await ctx.audit.record(tx, meta, {
          action: 'events.event.delete',
          entity: 'event',
          entityId: id,
          before: auditShape(before),
        });
      });
      changed(id);
      return { ok: true as const };
    },
  };
}
