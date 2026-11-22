import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';

type Q = Db | Tx;

export const calendarRepo = {
  year(db: Q, id: string) {
    return db.academicYear.findUnique({ where: { id } });
  },
  yearOn(db: Q, date: Date) {
    return db.academicYear.findFirst({
      where: { startDate: { lte: date }, endDate: { gte: date } },
    });
  },
  terms(db: Q, yearId: string) {
    return db.term.findMany({ where: { academicYearId: yearId }, orderBy: { startDate: 'asc' } });
  },
  holidays(db: Q, yearId: string) {
    return db.holiday.findMany({
      where: { academicYearId: yearId },
      orderBy: [{ startDate: 'asc' }, { title: 'asc' }],
    });
  },
  /** Holidays touching [from, to] (any year). */
  holidaysBetween(db: Q, from: Date, to: Date) {
    return db.holiday.findMany({ where: { startDate: { lte: to }, endDate: { gte: from } } });
  },
  findHoliday(db: Q, id: string) {
    return db.holiday.findUnique({ where: { id } });
  },
  sameHoliday(db: Q, yearId: string, title: string, start: Date, exceptId?: string) {
    return db.holiday.findFirst({
      where: {
        academicYearId: yearId,
        startDate: start,
        title: { equals: title, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
  },
  setWeek(tx: Tx, id: string, weeklyOff: number[], offSaturdays: number[], by: string | null) {
    return tx.academicYear.update({
      where: { id },
      data: { weeklyOff, offSaturdays, updatedBy: by },
    });
  },
  async replaceTerms(
    tx: Tx,
    yearId: string,
    terms: Array<{ name: string; startDate: Date; endDate: Date }>,
    by: string | null,
  ) {
    await tx.term.deleteMany({ where: { academicYearId: yearId } });
    await tx.term.createMany({
      data: terms.map((t) => ({ ...t, academicYearId: yearId, createdBy: by })),
    });
  },
  createHoliday(
    tx: Tx,
    data: { academicYearId: string; title: string; startDate: Date; endDate: Date; type: string },
    by: string | null,
  ) {
    return tx.holiday.create({ data: { ...data, createdBy: by, updatedBy: by } });
  },
  updateHoliday(
    tx: Tx,
    id: string,
    data: { title: string; startDate: Date; endDate: Date; type: string },
    by: string | null,
  ) {
    return tx.holiday.update({ where: { id }, data: { ...data, updatedBy: by } });
  },
  deleteHoliday(tx: Tx, id: string) {
    return tx.holiday.delete({ where: { id } });
  },
  /** Terms/holidays that would fall outside [start, end] if the year were re-dated. */
  async outside(db: Q, yearId: string, start: Date, end: Date) {
    const out = { OR: [{ startDate: { lt: start } }, { endDate: { gt: end } }] };
    const [terms, holidays] = await Promise.all([
      db.term.count({ where: { academicYearId: yearId, ...out } }),
      db.holiday.count({ where: { academicYearId: yearId, ...out } }),
    ]);
    return { terms, holidays };
  },
};
