import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;

const stayInclude = {
  bed: {
    select: {
      id: true,
      label: true,
      room: {
        select: {
          id: true,
          name: true,
          block: { select: { id: true, name: true } },
          roomType: { select: { id: true, name: true, monthlyFeePaise: true } },
        },
      },
    },
  },
} as const;

/** Prisma queries for the hostel's own tables (`hos_*`). */
export const hostelRepo = {
  async userNames(db: Q, ids: string[]) {
    const rows = ids.length
      ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : [];
    return new Map(rows.map((u) => [u.id, u.name]));
  },
  // ---------- setup ----------
  roomTypes(db: Q) {
    return db.hostelRoomType.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { rooms: true } } },
    });
  },
  roomType(db: Q, id: string) {
    return db.hostelRoomType.findUnique({ where: { id } });
  },
  createRoomType(tx: Q, data: Prisma.HostelRoomTypeUncheckedCreateInput) {
    return tx.hostelRoomType.create({ data });
  },
  updateRoomType(tx: Q, id: string, data: Prisma.HostelRoomTypeUncheckedUpdateInput) {
    return tx.hostelRoomType.update({ where: { id }, data });
  },
  blocks(db: Q) {
    return db.hostelBlock.findMany({
      orderBy: { name: 'asc' },
      include: {
        rooms: {
          orderBy: { name: 'asc' },
          include: {
            roomType: { select: { id: true, name: true } },
            beds: { orderBy: { label: 'asc' } },
          },
        },
      },
    });
  },
  block(db: Q, id: string) {
    return db.hostelBlock.findUnique({ where: { id } });
  },
  createBlock(tx: Q, data: Prisma.HostelBlockUncheckedCreateInput) {
    return tx.hostelBlock.create({ data });
  },
  updateBlock(tx: Q, id: string, data: Prisma.HostelBlockUncheckedUpdateInput) {
    return tx.hostelBlock.update({ where: { id }, data });
  },
  room(db: Q, id: string) {
    return db.hostelRoom.findUnique({ where: { id }, include: { beds: true } });
  },
  createRoom(tx: Q, data: Prisma.HostelRoomUncheckedCreateInput) {
    return tx.hostelRoom.create({ data });
  },
  updateRoom(tx: Q, id: string, data: Prisma.HostelRoomUncheckedUpdateInput) {
    return tx.hostelRoom.update({ where: { id }, data });
  },
  createBeds(tx: Q, data: Prisma.HostelBedCreateManyInput[]) {
    return tx.hostelBed.createMany({ data });
  },
  bed(db: Q, id: string) {
    return db.hostelBed.findUnique({
      where: { id },
      include: { room: { include: { block: true, roomType: true } } },
    });
  },
  updateBed(tx: Q, id: string, data: Prisma.HostelBedUncheckedUpdateInput) {
    return tx.hostelBed.update({ where: { id }, data });
  },

  // ---------- stays ----------
  /** Serialises bed changes per school. */
  async lockStays(tx: Q) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('hos:' || app_school_id()::text))`;
  },
  stay(db: Q, id: string) {
    return db.hostelStay.findUnique({ where: { id }, include: stayInclude });
  },
  /** Stays of a year (all or those covering `on`). */
  stays(db: Q, yearId: string | null, on?: Date) {
    return db.hostelStay.findMany({
      where: {
        ...(yearId ? { yearId } : {}),
        ...(on ? { startsOn: { lte: on }, OR: [{ endsOn: null }, { endsOn: { gte: on } }] } : {}),
      },
      include: stayInclude,
      orderBy: [{ startsOn: 'asc' }, { id: 'asc' }],
    });
  },
  staysOfStudent(db: Q, studentId: string, yearId?: string) {
    return db.hostelStay.findMany({
      where: { studentId, ...(yearId ? { yearId } : {}) },
      include: stayInclude,
      orderBy: { startsOn: 'asc' },
    });
  },
  staysOfBed(db: Q, bedId: string) {
    return db.hostelStay.findMany({ where: { bedId }, orderBy: { startsOn: 'asc' } });
  },
  /** Stays from today on (current and coming), for the beds' occupants. */
  staysFrom(db: Q, on: Date) {
    return db.hostelStay.findMany({
      where: { OR: [{ endsOn: null }, { endsOn: { gte: on } }] },
      orderBy: { startsOn: 'asc' },
    });
  },
  createStay(tx: Q, data: Prisma.HostelStayUncheckedCreateInput) {
    return tx.hostelStay.create({ data });
  },
  /** Ends a stay still open (or ending later); false when it changed meanwhile. */
  async endStay(
    tx: Q,
    id: string,
    data: { endsOn: Date; endReason: string | null; endedBy: string | null },
  ) {
    const n = await tx.hostelStay.updateMany({
      where: { id, OR: [{ endsOn: null }, { endsOn: { gt: data.endsOn } }] },
      data,
    });
    return n.count === 1;
  },
  /** For fees: stays of a year with the room type's fee. */
  forFees(db: Q, yearId: string, studentIds?: string[]) {
    return db.hostelStay.findMany({
      where: { yearId, ...(studentIds ? { studentId: { in: studentIds } } : {}) },
      select: {
        studentId: true,
        startsOn: true,
        endsOn: true,
        bed: { select: { room: { select: { roomType: { select: { monthlyFeePaise: true } } } } } },
      },
    });
  },

  // ---------- roll-call ----------
  findRollCall(db: Q, blockId: string, onDate: Date) {
    return db.hostelRollCall.findFirst({ where: { blockId, onDate }, include: { marks: true } });
  },
  createRollCall(tx: Q, blockId: string, onDate: Date, takenBy: string | null) {
    return tx.hostelRollCall.create({ data: { blockId, onDate, takenBy } });
  },
  touchRollCall(tx: Q, id: string, takenBy: string | null) {
    return tx.hostelRollCall.update({ where: { id }, data: { takenBy } });
  },
  createMark(
    tx: Q,
    data: { rollCallId: string; studentId: string; status: string; note: string | null },
  ) {
    return tx.hostelRollCallMark.create({ data });
  },
  updateMark(tx: Q, id: string, data: { status: string; note: string | null }) {
    return tx.hostelRollCallMark.update({ where: { id }, data });
  },
  markAlerted(tx: Q, ids: string[]) {
    return tx.hostelRollCallMark.updateMany({
      where: { id: { in: ids }, alertedAt: null },
      data: { alertedAt: new Date() },
    });
  },

  // ---------- outings ----------
  outing(db: Q, id: string) {
    return db.hostelOuting.findUnique({ where: { id } });
  },
  outings(db: Q, where: Prisma.HostelOutingWhereInput, take = 200) {
    return db.hostelOuting.findMany({ where, orderBy: [{ leavesAt: 'desc' }], take });
  },
  countOutings(db: Q, where: Prisma.HostelOutingWhereInput) {
    return db.hostelOuting.count({ where });
  },
  createOuting(tx: Q, data: Prisma.HostelOutingUncheckedCreateInput) {
    return tx.hostelOuting.create({ data });
  },
  /** Moves an outing on from one of `from`; false when it changed meanwhile. */
  async moveOuting(
    tx: Q,
    id: string,
    from: string[],
    data: Prisma.HostelOutingUncheckedUpdateInput,
  ) {
    const n = await tx.hostelOuting.updateMany({ where: { id, status: { in: from } }, data });
    return n.count === 1;
  },
  /** Students out on an outing at `at` (left, not back), or approved to be out then. */
  outAt(db: Q, studentIds: string[], at: Date) {
    return db.hostelOuting.findMany({
      where: {
        studentId: { in: studentIds },
        OR: [
          { status: 'out' },
          { status: 'approved', leavesAt: { lte: at }, returnsBy: { gt: at } },
        ],
      },
      select: { studentId: true },
    });
  },
};
