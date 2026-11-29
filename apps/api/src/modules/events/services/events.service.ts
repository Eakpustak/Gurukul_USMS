import {
  EVENTS_PERMISSIONS,
  todayIst,
  type EventAudience,
  type EventCategory,
  type EventInputSchema,
  type EventList,
  type SchoolEvent,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { scopeFor } from '../../../platform/auth/scopes.js';
import { errors } from '../../../platform/errors/index.js';
import { holidaysBetween } from '../../core-settings/index.js';
import { eventsRepo, fromDbDate, toDbDate, type EventRow } from '../repo/events.repo.js';

type EventBody = z.output<typeof EventInputSchema>;

/** Default window when no range is asked for: today and the next 30 days. */
const DEFAULT_DAYS = 30;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const shape = (e: EventRow): SchoolEvent => ({
  id: e.id,
  title: e.title,
  description: e.description,
  location: e.location,
  category: e.category as EventCategory,
  audience: e.audience as EventAudience,
  startDate: fromDbDate(e.startDate),
  endDate: fromDbDate(e.endDate),
  startTime: e.startTime,
  endTime: e.endTime,
  updatedAt: e.updatedAt.toISOString(),
});

/** What the audit log keeps: dates, kind and audience; never the description. */
const auditShape = (e: EventRow) => ({
  title: e.title,
  category: e.category,
  audience: e.audience,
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
  startDate: toDbDate(b.startDate),
  endDate: toDbDate(b.endDate),
  startTime: b.startTime,
  endTime: b.endTime,
});

/**
 * School events. Staff (read scope `all`) see every event; parents (scope `own-children`) see
 * only events for everyone. Holidays come from the school calendar, read-only.
 */
export function eventsService(ctx: PlatformContext) {
  const changed = (id: string) => ctx.sse.broadcast('events.changed', { id });
  const staffView = (who: Principal) => scopeFor(who, EVENTS_PERMISSIONS.read) === 'all';

  async function load(id: string) {
    const e = await eventsRepo.find(ctx.db, id);
    if (!e) throw errors.notFound('Event');
    return e;
  }

  return {
    async list(who: Principal, q: { from?: string; to?: string }): Promise<EventList> {
      const today = todayIst();
      const from = q.from ?? (q.to ? addDays(q.to, -DEFAULT_DAYS) : today);
      // Both given: the query schema caps the range; one given: a 31-day window.
      const to = q.to ?? addDays(from, DEFAULT_DAYS);
      const [events, holidays] = await Promise.all([
        eventsRepo.between(ctx.db, from, to, staffView(who) ? undefined : ['everyone']),
        holidaysBetween(ctx.db, from, to),
      ]);
      return {
        from,
        to,
        today,
        events: events.map(shape),
        holidays,
        canManage: scopeFor(who, EVENTS_PERMISSIONS.manage) !== null,
      };
    },

    async get(who: Principal, id: string): Promise<SchoolEvent> {
      const e = await load(id);
      // Parents never learn that a staff-only event exists.
      if (e.audience !== 'everyone' && !staffView(who)) throw errors.notFound('Event');
      return shape(e);
    },

    async create(body: EventBody, meta: AuditRequestMeta): Promise<SchoolEvent> {
      const e = await ctx.db.$transaction(async (tx) => {
        const created = await eventsRepo.create(tx, {
          ...columns(body),
          createdBy: meta.actorId,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'events.event.create',
          entity: 'event',
          entityId: created.id,
          after: auditShape(created),
        });
        return created;
      });
      changed(e.id);
      return shape(e);
    },

    async update(id: string, body: EventBody, meta: AuditRequestMeta): Promise<SchoolEvent> {
      const before = await load(id);
      const e = await ctx.db.$transaction(async (tx) => {
        const after = await eventsRepo.update(tx, id, {
          ...columns(body),
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'events.event.update',
          entity: 'event',
          entityId: id,
          before: auditShape(before),
          after: auditShape(after),
        });
        return after;
      });
      changed(id);
      return shape(e);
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
