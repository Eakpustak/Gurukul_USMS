import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';
import { tenant } from '../../../platform/tenant.js';

type Q = Db | Tx;

export const settingsRepo = {
  findProfile(db: Q) {
    return db.schoolProfile.findFirst();
  },
  createProfile(db: Q, name: string) {
    return db.schoolProfile.upsert({
      where: { schoolId: tenant.requireSchoolId() },
      create: { name },
      update: {},
    });
  },
  updateProfile(tx: Tx, data: Record<string, string | null>, updatedBy: string | null) {
    return tx.schoolProfile.update({
      where: { schoolId: tenant.requireSchoolId() },
      data: { ...data, updatedBy },
    });
  },

  setLogo(tx: Tx, logoFileId: string | null, updatedBy: string | null) {
    return tx.schoolProfile.update({
      where: { schoolId: tenant.requireSchoolId() },
      data: { logoFileId, updatedBy },
    });
  },

  setupState(db: Q) {
    return db.schoolProfile.findFirst({ select: { setupHiddenAt: true, setupMarked: true } });
  },
  setSetup(tx: Tx, data: { setupHiddenAt?: Date | null; setupMarked?: string[] }) {
    return tx.schoolProfile.update({ where: { schoolId: tenant.requireSchoolId() }, data });
  },
  /** Setup guide: the profile has the contact details parents and receipts use. */
  async profileFilled(db: Q) {
    const p = await db.schoolProfile.findFirst({ select: { address: true, phone: true } });
    return Boolean(p?.address?.trim() && p.phone?.trim());
  },
  async hasCurrentYear(db: Q) {
    return (await db.academicYear.count({ where: { isCurrent: true } })) > 0;
  },

  listYears(db: Q) {
    return db.academicYear.findMany({ orderBy: { startDate: 'desc' } });
  },
  findYear(db: Q, id: string) {
    return db.academicYear.findUnique({ where: { id } });
  },
  findCurrentYear(db: Q) {
    return db.academicYear.findFirst({
      where: { isCurrent: true },
      select: { id: true, label: true },
    });
  },
  findYearByLabel(db: Q, label: string) {
    return db.academicYear.findFirst({ where: { label } });
  },
  /** Another year whose dates touch [start, end]. */
  findOverlap(db: Q, start: Date, end: Date, exceptId?: string) {
    return db.academicYear.findFirst({
      where: {
        startDate: { lte: end },
        endDate: { gte: start },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { label: true },
    });
  },
  createYear(
    tx: Tx,
    data: { label: string; startDate: Date; endDate: Date },
    actorId: string | null,
  ) {
    return tx.academicYear.create({ data: { ...data, createdBy: actorId, updatedBy: actorId } });
  },
  updateYear(
    tx: Tx,
    id: string,
    data: { label?: string; startDate?: Date; endDate?: Date },
    actorId: string | null,
  ) {
    return tx.academicYear.update({ where: { id }, data: { ...data, updatedBy: actorId } });
  },
  /** Clears the flag first so the partial unique index never sees two current years. */
  async setCurrentYear(tx: Tx, id: string, actorId: string | null) {
    await tx.academicYear.updateMany({
      where: { isCurrent: true, id: { not: id } },
      data: { isCurrent: false, updatedBy: actorId },
    });
    return tx.academicYear.update({ where: { id }, data: { isCurrent: true, updatedBy: actorId } });
  },

  /* ------------------------------------------------------------ numbering */

  findSeries(db: Q, key: string) {
    return db.numberSeries.findFirst({ where: { key } });
  },
  upsertSeries(
    tx: Tx,
    key: string,
    data: { pattern: string; reset: string },
    actorId: string | null,
  ) {
    return tx.numberSeries.upsert({
      where: { schoolId_key: { schoolId: tenant.requireSchoolId(), key } },
      create: { key, ...data, updatedBy: actorId },
      update: { ...data, updatedBy: actorId },
    });
  },
  async lastValue(db: Q, seriesKey: string, period: string) {
    const r = await db.numberCounter.findFirst({ where: { seriesKey, period } });
    return r?.lastValue ?? null;
  },
  setLastValue(tx: Tx, seriesKey: string, period: string, lastValue: number) {
    return tx.numberCounter.upsert({
      where: {
        schoolId_seriesKey_period: { schoolId: tenant.requireSchoolId(), seriesKey, period },
      },
      create: { seriesKey, period, lastValue },
      update: { lastValue },
    });
  },
  /** Atomic: concurrent callers always get different numbers. */
  async increment(tx: Tx, seriesKey: string, period: string, startAfter: number) {
    const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO number_counters (series_key, period, last_value)
      VALUES (${seriesKey}, ${period}, ${startAfter + 1})
      ON CONFLICT (school_id, series_key, period) DO UPDATE SET last_value = number_counters.last_value + 1
      RETURNING last_value`;
    return Number(rows[0]!.last_value);
  },
};
