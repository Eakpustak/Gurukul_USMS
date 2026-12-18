import {
  HOSTEL_PERMISSIONS as P,
  bedLabel,
  todayIst,
  type HostelBlockKind,
  type HostelSetup,
  type HostelBlockInputSchema,
  type HostelRoomInputSchema,
  type HostelRoomPatchSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { academicYearOn } from '../../core-settings/index.js';
import { studentsInYear } from '../../students/index.js';
import { hostelRepo as repo } from '../repo/hostel.repo.js';

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
export const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const taken = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

/** Blocks, rooms, beds and room types with their monthly fee (hostel.md slice 1). */
export function setupService(ctx: PlatformContext) {
  const db = ctx.db;
  const changed = () => ctx.sse.broadcast('hostel.changed', {});
  const unique = (path: string, what: string) => (e: unknown) => {
    if (taken(e)) throw invalid(path, `There is already ${what} with this name.`);
    throw e;
  };

  return {
    async get(who: Principal): Promise<HostelSetup> {
      const today = todayIst();
      const [types, blocks, stays, year] = await Promise.all([
        repo.roomTypes(db),
        repo.blocks(db),
        repo.staysFrom(db, day(today)),
        academicYearOn(db, today),
      ]);
      // Each bed's occupant: whoever has it today, else the next to start.
      const byBed = new Map<string, (typeof stays)[number]>();
      for (const s of stays) {
        const cur = byBed.get(s.bedId);
        const covers = ymd(s.startsOn) <= today;
        if (!cur || (covers && ymd(cur.startsOn) > today)) byBed.set(s.bedId, s);
      }
      const names = year
        ? await studentsInYear(db, [...new Set(stays.map((s) => s.studentId))], year.id)
        : new Map();
      let beds = 0;
      let busy = 0;
      return {
        roomTypes: types.map((t) => ({
          id: t.id,
          name: t.name,
          monthlyFeePaise: t.monthlyFeePaise,
          rooms: t._count.rooms,
        })),
        blocks: blocks.map((b) => ({
          id: b.id,
          name: b.name,
          kind: b.kind as HostelBlockKind,
          active: b.active,
          rooms: b.rooms.map((r) => ({
            id: r.id,
            name: r.name,
            floor: r.floor,
            roomType: r.roomType,
            active: r.active,
            beds: r.beds.map((bed) => {
              const s = byBed.get(bed.id);
              const live = b.active && r.active && bed.active;
              if (live) beds++;
              if (live && s && ymd(s.startsOn) <= today) busy++;
              const n = s ? names.get(s.studentId) : null;
              return {
                id: bed.id,
                label: bed.label,
                active: bed.active,
                occupant: s
                  ? {
                      stayId: s.id,
                      studentId: s.studentId,
                      name: n?.name ?? 'Student',
                      classLabel: n?.placement
                        ? `${n.placement.classLabel} ${n.placement.sectionName}`
                        : null,
                      startsOn: ymd(s.startsOn),
                      endsOn: s.endsOn ? ymd(s.endsOn) : null,
                    }
                  : null,
              };
            }),
          })),
        })),
        totals: { beds, taken: busy, free: beds - busy },
        canManage: who.permissions.has(P.setupManage),
        canSetFees: who.permissions.has(P.feeManage),
        canAllot: who.permissions.has(P.stayManage),
      };
    },

    async createRoomType(name: string, meta: AuditRequestMeta) {
      await db
        .$transaction(async (tx) => {
          const t = await repo.createRoomType(tx, {
            name,
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          });
          await ctx.audit.record(tx, meta, {
            action: 'hostel.room_type.create',
            entity: 'hos_room_type',
            entityId: t.id,
            after: { name },
          });
        })
        .catch(unique('name', 'a room type'));
      changed();
    },

    async renameRoomType(id: string, name: string, meta: AuditRequestMeta) {
      const t = await repo.roomType(db, id);
      if (!t) throw errors.notFound('Room type');
      await db
        .$transaction(async (tx) => {
          await repo.updateRoomType(tx, id, { name, updatedBy: meta.actorId });
          await ctx.audit.record(tx, meta, {
            action: 'hostel.room_type.update',
            entity: 'hos_room_type',
            entityId: id,
            before: { name: t.name },
            after: { name },
          });
        })
        .catch(unique('name', 'a room type'));
      changed();
    },

    /** The monthly fee: charged for months from the next installment raised (§13 (2)). */
    async setFee(id: string, monthlyFeePaise: number | null, meta: AuditRequestMeta) {
      const t = await repo.roomType(db, id);
      if (!t) throw errors.notFound('Room type');
      await db.$transaction(async (tx) => {
        await repo.updateRoomType(tx, id, { monthlyFeePaise, updatedBy: meta.actorId });
        await ctx.audit.record(tx, meta, {
          action: 'hostel.room_type.fee',
          entity: 'hos_room_type',
          entityId: id,
          before: { monthlyFeePaise: t.monthlyFeePaise },
          after: { monthlyFeePaise },
        });
      });
      changed();
    },

    async saveBlock(
      id: string | null,
      b: z.output<typeof HostelBlockInputSchema>,
      meta: AuditRequestMeta,
    ) {
      const before = id ? await repo.block(db, id) : null;
      if (id && !before) throw errors.notFound('Block');
      await db
        .$transaction(async (tx) => {
          const row = id
            ? await repo.updateBlock(tx, id, {
                name: b.name,
                kind: b.kind,
                ...(b.active === undefined ? {} : { active: b.active }),
              })
            : await repo.createBlock(tx, { name: b.name, kind: b.kind });
          await ctx.audit.record(tx, meta, {
            action: id ? 'hostel.block.update' : 'hostel.block.create',
            entity: 'hos_block',
            entityId: row.id,
            before: before ? { name: before.name, kind: before.kind, active: before.active } : null,
            after: { name: row.name, kind: row.kind, active: row.active },
          });
        })
        .catch(unique('name', 'a block'));
      changed();
    },

    async createRoom(b: z.output<typeof HostelRoomInputSchema>, meta: AuditRequestMeta) {
      if (!(await repo.block(db, b.blockId))) throw invalid('blockId', 'Not one of the blocks');
      if (!(await repo.roomType(db, b.roomTypeId)))
        throw invalid('roomTypeId', 'Not one of the room types');
      await db
        .$transaction(async (tx) => {
          const r = await repo.createRoom(tx, {
            blockId: b.blockId,
            name: b.name,
            floor: b.floor ?? null,
            roomTypeId: b.roomTypeId,
          });
          await repo.createBeds(
            tx,
            Array.from({ length: b.beds }, (_, i) => ({ roomId: r.id, label: bedLabel(i) })),
          );
          await ctx.audit.record(tx, meta, {
            action: 'hostel.room.create',
            entity: 'hos_room',
            entityId: r.id,
            after: { name: b.name, blockId: b.blockId, roomTypeId: b.roomTypeId, beds: b.beds },
          });
        })
        .catch(unique('name', 'a room in this block'));
      changed();
    },

    async updateRoom(
      id: string,
      b: z.output<typeof HostelRoomPatchSchema>,
      meta: AuditRequestMeta,
    ) {
      const r = await repo.room(db, id);
      if (!r) throw errors.notFound('Room');
      if (!(await repo.roomType(db, b.roomTypeId)))
        throw invalid('roomTypeId', 'Not one of the room types');
      if (r.active && !b.active)
        await noneStaying(
          r.beds.map((x) => x.id),
          'room',
        );
      await db
        .$transaction(async (tx) => {
          await repo.updateRoom(tx, id, {
            name: b.name,
            floor: b.floor ?? null,
            roomTypeId: b.roomTypeId,
            active: b.active,
          });
          await ctx.audit.record(tx, meta, {
            action: 'hostel.room.update',
            entity: 'hos_room',
            entityId: id,
            before: { name: r.name, floor: r.floor, roomTypeId: r.roomTypeId, active: r.active },
            after: b,
          });
        })
        .catch(unique('name', 'a room in this block'));
      changed();
    },

    async addBed(roomId: string, meta: AuditRequestMeta) {
      const r = await repo.room(db, roomId);
      if (!r) throw errors.notFound('Room');
      const used = new Set(r.beds.map((b) => b.label));
      let i = 0;
      while (used.has(bedLabel(i))) i++;
      await db.$transaction(async (tx) => {
        await repo.createBeds(tx, [{ roomId, label: bedLabel(i) }]);
        await ctx.audit.record(tx, meta, {
          action: 'hostel.bed.create',
          entity: 'hos_room',
          entityId: roomId,
          after: { label: bedLabel(i) },
        });
      });
      changed();
    },

    async setBedActive(id: string, active: boolean, meta: AuditRequestMeta) {
      const b = await repo.bed(db, id);
      if (!b) throw errors.notFound('Bed');
      if (b.active && !active) await noneStaying([id], 'bed');
      await db.$transaction(async (tx) => {
        await repo.updateBed(tx, id, { active });
        await ctx.audit.record(tx, meta, {
          action: 'hostel.bed.update',
          entity: 'hos_bed',
          entityId: id,
          before: { active: b.active },
          after: { active },
        });
      });
      changed();
    },
  };

  /** A bed or room can't be switched off while someone has (or will have) a bed in it. */
  async function noneStaying(bedIds: string[], what: string) {
    const stays = await repo.staysFrom(db, day(todayIst()));
    if (stays.some((s) => bedIds.includes(s.bedId)))
      throw errors.conflict(`Someone has a bed in this ${what}; end or move their stay first.`);
  }
}
