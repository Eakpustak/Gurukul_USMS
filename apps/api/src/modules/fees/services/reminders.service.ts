import {
  FEES_FLAGS,
  REMINDER_GAP_DAYS,
  formatPaise,
  todayIst,
  type ReminderKind,
  type ReminderResult,
  type ReminderSkip,
  type FeeSettings,
} from '@usms/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { AuditRequestMeta, PlatformContext } from '../../../platform/context.js';
import { errors } from '../../../platform/errors/index.js';
import { listAcademicYears } from '../../core-settings/index.js';
import { notify } from '../../core-notifications/index.js';
import { parentLogins } from '../../students/index.js';
import { concessionRepo } from '../repo/concession.repo.js';
import { finesRepo, type DueForFines } from '../repo/fines.repo.js';
import { remindersRepo } from '../repo/reminders.repo.js';
import { dueOutstanding, fineOutstanding, fineRule, wouldBeFine } from './settle.js';

export const REMINDER_JOB = 'fees.reminders';
const PARENT_PAGE = '/family';
const DAY_MS = 86_400_000;

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return ymd(d);
};
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const show = (iso: string) => dayFmt.format(new Date(`${iso}T00:00:00Z`));

interface Owed {
  paise: number;
  text: string;
}

/**
 * Fee reminders to parents in the app (fees slice 10): sent by hand from the defaulters list,
 * and by a daily run (days before a due date; every N days while overdue). A family hears about
 * a child at most once in 7 days, only parents who use the app, and only with
 * `fees.parent_view` on (so the link opens).
 */
export function remindersService(ctx: PlatformContext) {
  async function currentYear() {
    return (await listAcademicYears(ctx.db)).find((y) => y.isCurrent) ?? null;
  }

  /** Each student's dues of the year, grouped. */
  async function duesByStudent(yearId: string) {
    const out = new Map<string, Array<DueForFines & { studentId: string }>>();
    for (const d of await finesRepo.duesOfYear(ctx.db, yearId))
      out.set(d.studentId, [...(out.get(d.studentId) ?? []), d]);
    return out;
  }

  /** What is overdue today for a student (dues + late fines), and the words for it. */
  function overdue(
    dues: DueForFines[],
    rule: FeeSettings['lateFine'],
    exempt: boolean,
    today: string,
  ): Owed {
    const late = dues.filter((d) => ymd(d.installment.dueOn) < today && dueOutstanding(d) > 0);
    const duesPaise = late.reduce((t, d) => t + dueOutstanding(d), 0);
    const charged = dues.reduce((t, d) => t + (d.fines.length ? fineOutstanding(d) : 0), 0);
    const running =
      rule && !exempt
        ? late.reduce(
            (t, d) => t + (d.fines.length ? 0 : (wouldBeFine(d, rule, today)?.net ?? 0)),
            0,
          )
        : 0;
    const fine = charged + running;
    const names = late.map((d) => `${d.installment.name}, due ${show(ymd(d.installment.dueOn))}`);
    return {
      paise: duesPaise + fine,
      text: duesPaise
        ? `${formatPaise(duesPaise)} is overdue (${names.join('; ')})${fine ? `, plus a late fine of ${formatPaise(fine)} so far` : ''}.`
        : fine
          ? `A late fine of ${formatPaise(fine)} is still to pay.`
          : '',
    };
  }

  /** What falls due on `on` for a student. */
  function upcoming(dues: DueForFines[], on: string): Owed {
    const soon = dues.filter((d) => ymd(d.installment.dueOn) === on && dueOutstanding(d) > 0);
    const paise = soon.reduce((t, d) => t + dueOutstanding(d), 0);
    return {
      paise,
      text: paise
        ? `${formatPaise(paise)} for ${soon.map((d) => d.installment.name).join(', ')} is due on ${show(on)}.`
        : '',
    };
  }

  /** Sends one reminder per student (in its own transaction), honouring the 7-day gap. */
  async function send(
    items: Array<{ studentId: string; owed: Owed }>,
    kind: ReminderKind,
    actorId: string | null,
  ): Promise<ReminderResult> {
    const skipped: ReminderResult['skipped'] = [];
    const logins = new Map(
      (
        await parentLogins(
          ctx.db,
          items.map((i) => i.studentId),
        )
      ).map((p) => [p.studentId, p]),
    );
    const since = new Date(Date.now() - REMINDER_GAP_DAYS * DAY_MS);
    let sent = 0;
    for (const { studentId, owed } of items) {
      const skip = (reason: ReminderSkip) => skipped.push({ studentId, reason });
      if (owed.paise <= 0) {
        skip('nothing_owed');
        continue;
      }
      const p = logins.get(studentId);
      if (!p || !p.userIds.length) {
        skip('no_parent_app');
        continue;
      }
      const ok = await ctx.db.$transaction(async (tx) => {
        await remindersRepo.lockStudent(tx, studentId);
        const last = (await remindersRepo.lastSent(tx, [studentId])).get(studentId);
        if (last && last > since) return false;
        await remindersRepo.add(tx, {
          studentId,
          kind,
          amountPaise: owed.paise,
          text: owed.text,
          recipients: p.userIds.length,
          sentBy: actorId,
        });
        await notify(tx, {
          userIds: p.userIds,
          type: 'fees.reminder',
          title: `Fee reminder for ${p.firstName}`,
          body: owed.text,
          link: PARENT_PAGE,
          dedupeKey: `fees.reminder:${studentId}:${todayIst()}`,
        });
        return true;
      });
      if (ok) sent++;
      else skip('recent');
    }
    return { sent, skipped };
  }

  return {
    /** By hand (accountant), for students on the defaulters list: what is overdue today. */
    async sendNow(studentIds: string[], meta: AuditRequestMeta): Promise<ReminderResult> {
      if (!ctx.registry.flag(FEES_FLAGS.parentView))
        throw errors.conflict(
          "Parents can't see fees in the app yet (fees.parent_view is off), so reminders aren't sent.",
        );
      const year = await currentYear();
      if (!year) throw errors.notFound('Academic year');
      const today = todayIst();
      const rule = await fineRule(ctx, ctx.db);
      const kinds = rule ? await finesRepo.approvedKindsOfYear(ctx.db, year.id) : new Map();
      const dues = await duesByStudent(year.id);
      const ids = [...new Set(studentIds)];
      const result = await send(
        ids.map((studentId) => ({
          studentId,
          owed: overdue(
            dues.get(studentId) ?? [],
            rule,
            !rule || rule.exemptKinds.some((k) => kinds.get(studentId)?.has(k)),
            today,
          ),
        })),
        'manual',
        meta.actorId,
      );
      await ctx.db.$transaction((tx) =>
        ctx.audit.record(tx, meta, {
          action: 'fees.reminder.send',
          entity: 'fee_reminder',
          entityId: null,
          after: { asked: ids.length, sent: result.sent, skipped: result.skipped.length },
        }),
      );
      return result;
    },

    /**
     * The daily run (scheduler, once per school and day): reminders `beforeDays` before a due
     * date, and every `overdueEveryDays` while overdue. Off unless the school set a schedule
     * and turned on `fees.parent_view`.
     */
    async daily(log?: FastifyBaseLogger) {
      if (!ctx.registry.flag(FEES_FLAGS.parentView)) return;
      const settings = await concessionRepo.settings(ctx.db);
      const schedule = (settings?.reminders as FeeSettings['reminders'] | null) ?? null;
      if (!schedule) return;
      const year = await currentYear();
      if (!year) return;
      const today = todayIst();
      const rule = await fineRule(ctx, ctx.db);
      const kinds = rule ? await finesRepo.approvedKindsOfYear(ctx.db, year.id) : new Map();
      const dues = await duesByStudent(year.id);
      const last = await remindersRepo.lastSent(ctx.db, [...dues.keys()]);

      const before: Array<{ studentId: string; owed: Owed }> = [];
      const late: Array<{ studentId: string; owed: Owed }> = [];
      for (const [studentId, list] of dues) {
        if (schedule.beforeDays) {
          const owed = upcoming(list, addDays(today, schedule.beforeDays));
          if (owed.paise > 0) {
            before.push({ studentId, owed });
            continue;
          }
        }
        if (schedule.overdueEveryDays) {
          const prev = last.get(studentId);
          if (prev && prev.getTime() > Date.now() - schedule.overdueEveryDays * DAY_MS) continue;
          const exempt = !rule || rule.exemptKinds.some((k) => kinds.get(studentId)?.has(k));
          const owed = overdue(list, rule, exempt, today);
          if (owed.paise > 0) late.push({ studentId, owed });
        }
      }
      const a = await send(before, 'before_due', null);
      const b = await send(late, 'overdue', null);
      log?.info({ job: REMINDER_JOB, beforeDue: a.sent, overdue: b.sent }, 'fee reminders sent');
    },
  };
}
