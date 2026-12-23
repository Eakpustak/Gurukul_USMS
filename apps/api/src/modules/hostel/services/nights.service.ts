import {
  HOSTEL_PERMISSIONS as P,
  todayIst,
  type ChildHostel,
  type HostelMark,
  type HostelOuting,
  type HostelOutingKind,
  type HostelOutingStatus,
  type HostelOutings,
  type HostelRollCall,
  type HostelOutingCreateSchema,
  type HostelRollCallSaveSchema,
  familyLink,
  type NotificationWords,
} from '@usms/shared';
import type { z } from 'zod';
import type { Prisma } from '../../../platform/db/index.js';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { errors } from '../../../platform/errors/index.js';
import { academicYearOn } from '../../core-settings/index.js';
import { notify, words } from '../../core-notifications/index.js';
import { usersWithPermission } from '../../core-rbac/index.js';
import {
  isGuardianOf,
  parentLogins,
  studentWithGuardians,
  studentsInYear,
} from '../../students/index.js';
import { pickupPeople } from '../../visitors/index.js';
import { hostelRepo as repo } from '../repo/hostel.repo.js';
import { invalid } from './setup.service.js';

type OutingRow = NonNullable<Awaited<ReturnType<typeof repo.outing>>>;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => ymd(new Date(day(s).getTime() + n * 86_400_000));
/** 9 pm IST on a date: when the night roll-call is taken. */
const nightOf = (d: string) => new Date(`${d}T15:30:00Z`);
const OPEN = ['requested', 'approved', 'out'];

/** Night roll-call (slice 3) and outings (slice 4), hostel.md §13 (4)–(7). */
export function nightsService(ctx: PlatformContext) {
  const db = ctx.db;
  const changed = () => ctx.sse.broadcast('hostel.changed', {});

  /** Boarders with a bed in the block that night. */
  async function boardersOf(blockId: string, date: string) {
    return (await repo.stays(db, null, day(date))).filter((s) => s.bed.room.block.id === blockId);
  }

  /** Guardians "Name (Relation)" and the visitors pickup list, when Visitors is on. */
  async function pickupOf(studentId: string) {
    const s = await studentWithGuardians(db, studentId);
    const guardians = (s?.guardians ?? []).map((g) => `${g.name} (${g.relation})`);
    const more = ctx.registry.isEnabled('visitors') ? await pickupPeople(ctx, studentId) : [];
    return [...new Set([...guardians, ...more])];
  }

  async function views(rows: OutingRow[], withPickup: boolean): Promise<HostelOuting[]> {
    const year = await academicYearOn(db, todayIst());
    const kids = year
      ? await studentsInYear(db, [...new Set(rows.map((r) => r.studentId))], year.id)
      : new Map();
    const names = await repo.userNames(db, [
      ...new Set(rows.flatMap((r) => [r.askedBy, r.decidedBy]).filter((x): x is string => !!x)),
    ]);
    const now = Date.now();
    const out: HostelOuting[] = [];
    for (const r of rows) {
      const k = kids.get(r.studentId);
      out.push({
        id: r.id,
        student: {
          id: r.studentId,
          name: k?.name ?? 'Student',
          classLabel: k?.placement ? `${k.placement.classLabel} ${k.placement.sectionName}` : null,
        },
        kind: r.kind as HostelOutingKind,
        leavesAt: r.leavesAt.toISOString(),
        returnsBy: r.returnsBy.toISOString(),
        reason: r.reason,
        status: r.status as HostelOutingStatus,
        askedVia: r.askedVia as 'parent' | 'warden',
        askedBy: r.askedBy ? (names.get(r.askedBy) ?? null) : null,
        decidedBy: r.decidedBy ? (names.get(r.decidedBy) ?? null) : null,
        decisionNote: r.decisionNote,
        leftAt: r.leftAt?.toISOString() ?? null,
        handedTo: r.handedTo,
        returnedAt: r.returnedAt?.toISOString() ?? null,
        late:
          r.status === 'returned'
            ? r.returnedAt!.getTime() > r.returnsBy.getTime()
            : r.status === 'out' && now > r.returnsBy.getTime(),
        pickup: withPickup && r.status === 'approved' ? await pickupOf(r.studentId) : [],
      });
    }
    return out;
  }
  const one = async (id: string) => {
    const r = await repo.outing(db, id);
    if (!r) throw errors.notFound('Outing');
    return (await views([r], true))[0]!;
  };

  async function tellParents(
    tx: Prisma.TransactionClient,
    studentId: string,
    type: string,
    title: (firstName: string) => NotificationWords,
    body: string | NotificationWords | null,
    dedupeKey: string,
  ) {
    const [p] = await parentLogins(db, [studentId]);
    if (!p?.userIds.length) return;
    await notify(tx, {
      userIds: p.userIds,
      type,
      title: title(p.firstName),
      body,
      link: familyLink('hostel.child', studentId),
      dedupeKey,
    });
  }

  const when = (d: Date) =>
    new Intl.DateTimeFormat('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'Asia/Kolkata',
    }).format(d);

  return {
    // ---------- roll-call ----------
    async rollCall(who: Principal, blockId: string, date = todayIst()): Promise<HostelRollCall> {
      const block = await repo.block(db, blockId);
      if (!block) throw errors.notFound('Block');
      const [stays, rc, year] = await Promise.all([
        boardersOf(blockId, date),
        repo.findRollCall(db, blockId, day(date)),
        academicYearOn(db, date),
      ]);
      const ids = stays.map((s) => s.studentId);
      const [kids, away] = await Promise.all([
        year ? studentsInYear(db, ids, year.id) : Promise.resolve(new Map()),
        repo.outAt(db, ids, nightOf(date)),
      ]);
      const out = new Set(away.map((a) => a.studentId));
      const marks = new Map((rc?.marks ?? []).map((m) => [m.studentId, m]));
      const names = rc?.takenBy ? await repo.userNames(db, [rc.takenBy]) : new Map();
      return {
        block: { id: block.id, name: block.name },
        date,
        taken: !!rc,
        takenBy: rc?.takenBy ? (names.get(rc.takenBy) ?? null) : null,
        takenAt: rc?.updatedAt.toISOString() ?? null,
        boarders: stays
          .map((s) => {
            const k = kids.get(s.studentId);
            const m = marks.get(s.studentId);
            return {
              studentId: s.studentId,
              name: k?.name ?? 'Student',
              classLabel: k?.placement
                ? `${k.placement.classLabel} ${k.placement.sectionName}`
                : null,
              room: s.bed.room.name,
              bed: s.bed.label,
              outing: out.has(s.studentId),
              mark: (m?.status as HostelMark | undefined) ?? null,
              note: m?.note ?? null,
            };
          })
          .sort(
            (a, b) =>
              a.room.localeCompare(b.room, undefined, { numeric: true }) ||
              a.bed.localeCompare(b.bed),
          ),
        canTake: who.permissions.has(P.rollCallTake),
      };
    },

    /**
     * Saves tonight's (or last night's) roll-call. A boarder newly marked absent is flagged to
     * the principal and their parents, once (§13 (4)).
     */
    async saveRollCall(
      who: Principal,
      b: z.output<typeof HostelRollCallSaveSchema>,
      meta: AuditRequestMeta,
    ) {
      const today = todayIst();
      if (b.date > today || b.date < addDays(today, -1))
        throw invalid('date', 'Tonight’s or last night’s roll-call only');
      const block = await repo.block(db, b.blockId);
      if (!block) throw errors.notFound('Block');
      const boarders = new Set((await boardersOf(b.blockId, b.date)).map((s) => s.studentId));
      b.marks.forEach((m, i) => {
        if (!boarders.has(m.studentId))
          throw invalid(`marks.${i}.studentId`, 'Not a boarder of this block that night');
      });
      const absent: string[] = [];
      await db.$transaction(async (tx) => {
        const found = await repo.findRollCall(tx, b.blockId, day(b.date));
        const rc = found ?? (await repo.createRollCall(tx, b.blockId, day(b.date), meta.actorId));
        await repo.touchRollCall(tx, rc.id, meta.actorId);
        const had = new Map((found?.marks ?? []).map((m) => [m.studentId, m]));
        const alert: string[] = [];
        for (const m of b.marks) {
          const prev = had.get(m.studentId);
          const data = { status: m.mark, note: m.note ?? null };
          const row = prev
            ? await repo.updateMark(tx, prev.id, data)
            : await repo.createMark(tx, { rollCallId: rc.id, studentId: m.studentId, ...data });
          if (m.mark === 'absent' && !row.alertedAt) {
            alert.push(row.id);
            absent.push(m.studentId);
          }
        }
        if (alert.length) await repo.markAlerted(tx, alert);
        await ctx.audit.record(tx, meta, {
          action: 'hostel.rollcall.save',
          entity: 'hos_roll_call',
          entityId: rc.id,
          after: {
            blockId: b.blockId,
            date: b.date,
            present: b.marks.filter((m) => m.mark === 'present').length,
            absent: b.marks.filter((m) => m.mark === 'absent').map((m) => m.studentId),
            outing: b.marks.filter((m) => m.mark === 'outing').length,
          },
        });
        if (absent.length) {
          const year = await academicYearOn(db, b.date);
          const kids = year ? await studentsInYear(db, absent, year.id) : new Map();
          const heads = (await usersWithPermission(tx, P.rollCallAlert)).filter(
            (u) => u !== who.userId,
          );
          const list = absent.map((id) => kids.get(id)?.name ?? 'A boarder').join(', ');
          if (heads.length)
            await notify(tx, {
              userIds: heads,
              type: 'hostel.rollcall.absent',
              title: `Missing at ${block.name} roll-call: ${list}`,
              body: `Night of ${b.date}.`,
              link: `/hostel/roll-call?blockId=${b.blockId}&date=${b.date}`,
              dedupeKey: `hostel.rollcall.absent:${rc.id}:${absent.join(',')}`,
            });
          for (const id of absent)
            await tellParents(
              tx,
              id,
              'hostel.rollcall.absent',
              (n) => words('{name} was not at the hostel roll-call tonight', { name: n }),
              words(
                'The warden is looking into it. Please call the school if you know where your child is.',
              ),
              `hostel.rollcall.absent:${rc.id}:${id}`,
            );
        }
      });
      changed();
      return this.rollCall(who, b.blockId, b.date);
    },

    // ---------- outings ----------
    async outings(
      who: Principal,
      view: 'waiting' | 'today' | 'out' | 'all',
    ): Promise<HostelOutings> {
      const today = todayIst();
      const where: Prisma.HostelOutingWhereInput =
        view === 'waiting'
          ? { status: 'requested' }
          : view === 'out'
            ? { status: 'out' }
            : view === 'today'
              ? {
                  OR: [
                    {
                      status: { in: ['approved', 'out'] },
                      leavesAt: { lt: nightOf(addDays(today, 1)) },
                    },
                    { returnedAt: { gte: day(today) } },
                  ],
                }
              : {};
      const [rows, waiting, out, late] = await Promise.all([
        repo.outings(db, where),
        repo.countOutings(db, { status: 'requested' }),
        repo.countOutings(db, { status: 'out' }),
        repo.countOutings(db, { status: 'out', returnsBy: { lt: new Date() } }),
      ]);
      return {
        data: await views(rows, true),
        counts: { waiting, out, late },
        canApprove: who.permissions.has(P.outingApprove),
        canGate: who.permissions.has(P.outingGate),
      };
    },

    /**
     * A parent asks (waits for the warden), or the warden enters one (approved at once,
     * parents told). One open outing per child; the child must have a bed then.
     */
    async createOuting(
      who: Principal,
      b: z.output<typeof HostelOutingCreateSchema>,
      meta: AuditRequestMeta,
    ) {
      const warden = who.permissions.has(P.outingApprove);
      if (!warden) {
        if (!who.permissions.has(P.outingRequest)) throw errors.forbidden(P.outingRequest);
        if (!(await isGuardianOf(db, who.userId, b.studentId))) throw errors.notFound('Student');
      }
      const leaves = new Date(b.leavesAt);
      const returns = new Date(b.returnsBy);
      if (returns.getTime() < Date.now()) throw invalid('returnsBy', 'Already past');
      const on = ymd(new Date(leaves.getTime() + 5.5 * 3600_000));
      const stay = (await repo.staysOfStudent(db, b.studentId)).find(
        (s) => ymd(s.startsOn) <= on && (s.endsOn === null || ymd(s.endsOn) >= on),
      );
      if (!stay) throw invalid('studentId', 'This child has no hostel bed then');
      const id = await db.$transaction(async (tx) => {
        await repo.lockStays(tx);
        const open = await repo.outings(tx, { studentId: b.studentId, status: { in: OPEN } }, 1);
        if (open.length)
          throw errors.conflict('This child already has an outing asked for or under way.');
        const row = await repo.createOuting(tx, {
          studentId: b.studentId,
          kind: b.kind,
          leavesAt: leaves,
          returnsBy: returns,
          reason: b.reason,
          status: warden ? 'approved' : 'requested',
          askedVia: warden ? 'warden' : 'parent',
          askedBy: meta.actorId,
          ...(warden ? { decidedBy: meta.actorId, decidedAt: new Date() } : {}),
        });
        await ctx.audit.record(tx, meta, {
          action: 'hostel.outing.create',
          entity: 'hos_outing',
          entityId: row.id,
          after: {
            studentId: b.studentId,
            kind: b.kind,
            leavesAt: b.leavesAt,
            returnsBy: b.returnsBy,
            status: row.status,
          },
        });
        if (warden)
          await tellParents(
            tx,
            b.studentId,
            'hostel.outing.approved',
            (n) =>
              words(
                b.kind === 'home'
                  ? "{name}'s home visit is approved"
                  : "{name}'s outing is approved",
                { name: n },
              ),
            `Leaves ${when(leaves)}, back by ${when(returns)}. Only people on your child's pickup list can take them.`,
            `hostel.outing.approved:${row.id}`,
          );
        else {
          const wardens = await usersWithPermission(tx, P.outingApprove);
          if (wardens.length)
            await notify(tx, {
              userIds: wardens,
              type: 'hostel.outing.requested',
              title: `${b.kind === 'home' ? 'Home visit' : 'Outing'} asked for`,
              body: `${when(leaves)} to ${when(returns)}: ${b.reason}`,
              link: '/hostel/outings',
              dedupeKey: `hostel.outing.requested:${row.id}`,
            });
        }
        return row.id;
      });
      changed();
      return one(id);
    },

    async decide(
      id: string,
      decision: 'approve' | 'reject',
      note: string | null,
      meta: AuditRequestMeta,
    ) {
      const r = await repo.outing(db, id);
      if (!r) throw errors.notFound('Outing');
      const status = decision === 'approve' ? 'approved' : 'rejected';
      await db.$transaction(async (tx) => {
        if (
          !(await repo.moveOuting(tx, id, ['requested'], {
            status,
            decidedBy: meta.actorId,
            decidedAt: new Date(),
            decisionNote: note,
          }))
        )
          throw errors.conflict('This has already been decided or cancelled.');
        await ctx.audit.record(tx, meta, {
          action: `hostel.outing.${decision}`,
          entity: 'hos_outing',
          entityId: id,
          after: { status, note },
        });
        await tellParents(
          tx,
          r.studentId,
          `hostel.outing.${status}`,
          (n) =>
            words(
              r.kind === 'home'
                ? status === 'approved'
                  ? "{name}'s home visit is approved"
                  : "{name}'s home visit was not approved"
                : status === 'approved'
                  ? "{name}'s outing is approved"
                  : "{name}'s outing was not approved",
              { name: n },
            ),
          status === 'approved'
            ? `Leaves ${when(r.leavesAt)}, back by ${when(r.returnsBy)}.${note ? ` ${note}` : ''}`
            : note,
          `hostel.outing.decided:${id}`,
        );
      });
      changed();
      return one(id);
    },

    /** Whoever asked (parent) or the warden, before the child leaves. */
    async cancel(who: Principal, id: string, meta: AuditRequestMeta) {
      const r = await repo.outing(db, id);
      if (!r) throw errors.notFound('Outing');
      if (!who.permissions.has(P.outingApprove) && r.askedBy !== who.userId)
        throw errors.notFound('Outing');
      await db.$transaction(async (tx) => {
        if (!(await repo.moveOuting(tx, id, ['requested', 'approved'], { status: 'cancelled' })))
          throw errors.conflict('This outing can no longer be cancelled.');
        await ctx.audit.record(tx, meta, {
          action: 'hostel.outing.cancel',
          entity: 'hos_outing',
          entityId: id,
          after: { status: 'cancelled' },
        });
      });
      changed();
      return one(id);
    },

    /** The gate hands the child to someone on their pickup list (§13 (6)). */
    async handOver(id: string, handedTo: string, meta: AuditRequestMeta) {
      const r = await repo.outing(db, id);
      if (!r) throw errors.notFound('Outing');
      if (r.status !== 'approved') throw errors.conflict('Only an approved outing can start.');
      if (!(await pickupOf(r.studentId)).includes(handedTo))
        throw invalid('handedTo', 'Not on this child’s pickup list');
      await db.$transaction(async (tx) => {
        if (
          !(await repo.moveOuting(tx, id, ['approved'], {
            status: 'out',
            leftAt: new Date(),
            handedTo,
            handedBy: meta.actorId,
          }))
        )
          throw errors.conflict('This outing just changed; reload.');
        await ctx.audit.record(tx, meta, {
          action: 'hostel.outing.out',
          entity: 'hos_outing',
          entityId: id,
          after: { handedTo },
        });
        await tellParents(
          tx,
          r.studentId,
          'hostel.outing.out',
          (n) => words('{name} has left the hostel with {person}', { name: n, person: handedTo }),
          `Back by ${when(r.returnsBy)}.`,
          `hostel.outing.out:${id}`,
        );
      });
      changed();
      return one(id);
    },

    /** Back in the hostel; late when after the time agreed (§13 (7)). */
    async back(id: string, meta: AuditRequestMeta) {
      const r = await repo.outing(db, id);
      if (!r) throw errors.notFound('Outing');
      const now = new Date();
      const late = now.getTime() > r.returnsBy.getTime();
      await db.$transaction(async (tx) => {
        if (
          !(await repo.moveOuting(tx, id, ['out'], {
            status: 'returned',
            returnedAt: now,
            returnNotedBy: meta.actorId,
          }))
        )
          throw errors.conflict('This child isn’t out on this outing.');
        await ctx.audit.record(tx, meta, {
          action: 'hostel.outing.return',
          entity: 'hos_outing',
          entityId: id,
          after: { late },
        });
        await tellParents(
          tx,
          r.studentId,
          'hostel.outing.returned',
          (n) =>
            words(late ? '{name} is back in the hostel (late)' : '{name} is back in the hostel', {
              name: n,
            }),
          null,
          `hostel.outing.returned:${id}`,
        );
      });
      changed();
      return one(id);
    },

    /** Parents: their child's bed and outings (own children). */
    async child(who: Principal, studentId: string): Promise<ChildHostel> {
      if (!(await isGuardianOf(db, who.userId, studentId))) throw errors.notFound('Student');
      const today = todayIst();
      const stays = await repo.staysOfStudent(db, studentId);
      const s =
        stays.find(
          (x) => ymd(x.startsOn) <= today && (x.endsOn === null || ymd(x.endsOn) >= today),
        ) ?? stays.find((x) => ymd(x.startsOn) > today);
      const rows = await repo.outings(db, { studentId }, 10);
      return {
        stay: s
          ? {
              block: s.bed.room.block.name,
              room: s.bed.room.name,
              bed: s.bed.label,
              since: ymd(s.startsOn),
              endsOn: s.endsOn ? ymd(s.endsOn) : null,
            }
          : null,
        outings: await views(rows, false),
      };
    },
  };
}
