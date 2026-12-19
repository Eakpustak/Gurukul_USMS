import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;
type LineData = { headId: string; amountPaise: number | null; percentBp: number | null };

const lineInclude = {
  lines: {
    include: { head: true },
    orderBy: [{ head: { sort: 'asc' } }, { head: { name: 'asc' } }],
  },
} satisfies Prisma.PaySalaryInclude & Prisma.PayTemplateInclude;

/** Prisma queries for pay heads, templates and salaries (`pay_*`). */
export const payrollRepo = {
  /** Serialises Basic creation and salary saves per school. */
  async lock(tx: Q) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pay:' || app_school_id()::text))`;
  },
  async userNames(db: Q, ids: string[]) {
    const rows = ids.length
      ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : [];
    return new Map(rows.map((u) => [u.id, u.name]));
  },

  // ---------- heads ----------
  heads(db: Q) {
    return db.payHead.findMany({
      orderBy: [{ isBasic: 'desc' }, { sort: 'asc' }, { name: 'asc' }],
    });
  },
  head(db: Q, id: string) {
    return db.payHead.findUnique({ where: { id } });
  },
  basic(db: Q) {
    return db.payHead.findFirst({ where: { isBasic: true } });
  },
  async usedHeadIds(db: Q) {
    const [t, s] = await Promise.all([
      db.payTemplateLine.findMany({ distinct: ['headId'], select: { headId: true } }),
      db.paySalaryLine.findMany({ distinct: ['headId'], select: { headId: true } }),
    ]);
    return new Set([...t, ...s].map((x) => x.headId));
  },
  createHead(tx: Q, data: Omit<Prisma.PayHeadUncheckedCreateInput, 'schoolId'>) {
    return tx.payHead.create({ data });
  },
  updateHead(tx: Q, id: string, data: Prisma.PayHeadUncheckedUpdateInput) {
    return tx.payHead.update({ where: { id }, data });
  },
  async maxSort(db: Q) {
    return (await db.payHead.aggregate({ _max: { sort: true } }))._max.sort ?? 0;
  },

  // ---------- monthly runs (slice 3) ----------
  runs(db: Q) {
    return db.payRun.findMany({ orderBy: { month: 'desc' }, include: { lines: true } });
  },
  runOf(db: Q, month: Date) {
    return db.payRun.findFirst({
      where: { month },
      include: { lines: { orderBy: { staffName: 'asc' } } },
    });
  },
  runById(db: Q, id: string) {
    return db.payRun.findFirst({
      where: { id },
      include: { lines: { orderBy: { staffName: 'asc' } } },
    });
  },
  createRun(tx: Q, data: Omit<Prisma.PayRunUncheckedCreateInput, 'schoolId'>) {
    return tx.payRun.create({ data });
  },
  updateRun(tx: Q, id: string, data: Prisma.PayRunUncheckedUpdateInput) {
    return tx.payRun.update({ where: { id }, data });
  },
  async replaceRunLines(
    tx: Q,
    runId: string,
    lines: Omit<Prisma.PayRunLineUncheckedCreateInput, 'schoolId' | 'runId'>[],
  ) {
    await tx.payRunLine.deleteMany({ where: { runId } });
    if (lines.length) await tx.payRunLine.createMany({ data: lines.map((l) => ({ ...l, runId })) });
  },
  runLine(db: Q, id: string) {
    return db.payRunLine.findFirst({ where: { id }, include: { run: true } });
  },
  updateRunLine(tx: Q, id: string, data: Prisma.PayRunLineUncheckedUpdateInput) {
    return tx.payRunLine.update({ where: { id }, data });
  },
  unpaidCount(tx: Q, runId: string) {
    return tx.payRunLine.count({ where: { runId, paidMode: null } });
  },
  /** One person's lines in approved / paid runs, newest first (own payslips). */
  myLines(db: Q, staffId: string) {
    return db.payRunLine.findMany({
      where: { staffId, run: { status: { in: ['approved', 'paid'] } } },
      include: { run: true },
      orderBy: { run: { month: 'desc' } },
    });
  },

  // ---------- bank accounts (slice 4) ----------
  bankAccounts(db: Q, staffIds: string[]) {
    return staffIds.length
      ? db.payBankAccount.findMany({ where: { staffId: { in: staffIds } } })
      : Promise.resolve([]);
  },
  bankAccount(db: Q, staffId: string) {
    return db.payBankAccount.findFirst({ where: { staffId } });
  },
  saveBankAccount(
    tx: Q,
    staffId: string,
    data: Omit<Prisma.PayBankAccountUncheckedCreateInput, 'schoolId' | 'staffId'>,
  ) {
    return tx.payBankAccount
      .findFirst({ where: { staffId }, select: { id: true } })
      .then((row) =>
        row
          ? tx.payBankAccount.update({ where: { id: row.id }, data })
          : tx.payBankAccount.create({ data: { ...data, staffId } }),
      );
  },

  // ---------- statutory settings ----------
  settings(db: Q) {
    return db.paySettings.findFirst();
  },
  async saveSettings(tx: Q, data: Omit<Prisma.PaySettingsUncheckedCreateInput, 'schoolId'>) {
    const row = await tx.paySettings.findFirst({ select: { id: true } });
    return row
      ? tx.paySettings.update({ where: { id: row.id }, data })
      : tx.paySettings.create({ data });
  },

  // ---------- templates ----------
  templates(db: Q) {
    return db.payTemplate.findMany({
      include: lineInclude,
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    });
  },
  template(db: Q, id: string) {
    return db.payTemplate.findUnique({ where: { id }, include: lineInclude });
  },
  async saveTemplate(
    tx: Q,
    id: string | null,
    data: { name: string; active?: boolean },
    lines: LineData[],
  ) {
    const t = id
      ? await tx.payTemplate.update({ where: { id }, data })
      : await tx.payTemplate.create({ data });
    await tx.payTemplateLine.deleteMany({ where: { templateId: t.id } });
    if (lines.length)
      await tx.payTemplateLine.createMany({ data: lines.map((l) => ({ ...l, templateId: t.id })) });
    return t.id;
  },

  // ---------- salaries ----------
  /** Each staff member's salary in effect on `month` (the latest from it or before). */
  async inEffect(db: Q, staffIds: string[], month: Date) {
    if (!staffIds.length) return [];
    const ids = await db.$queryRaw<Array<{ id: string }>>`
      SELECT DISTINCT ON (staff_id) id FROM pay_salaries
      WHERE staff_id = ANY(${staffIds}::uuid[]) AND from_month <= ${month}::date
      ORDER BY staff_id, from_month DESC`;
    return db.paySalary.findMany({
      where: { id: { in: ids.map((r) => r.id) } },
      include: lineInclude,
    });
  },
  /** Approved or paid runs between two months (1st of each), with their money lines. */
  approvedRunsBetween(db: Q, from: Date, to: Date) {
    return db.payRun.findMany({
      where: { month: { gte: from, lte: to }, status: { in: ['approved', 'paid'] } },
      select: {
        month: true,
        lines: {
          select: { netPaise: true, pfEmployerPaise: true, esiEmployerPaise: true },
        },
      },
      orderBy: { month: 'asc' },
    });
  },
  history(db: Q, staffId: string) {
    return db.paySalary.findMany({
      where: { staffId },
      include: lineInclude,
      orderBy: { fromMonth: 'desc' },
    });
  },
  salary(db: Q, id: string) {
    return db.paySalary.findUnique({ where: { id }, include: lineInclude });
  },
  templateNames(db: Q, ids: string[]) {
    return ids.length
      ? db.payTemplate.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : Promise.resolve([]);
  },
  createSalary(tx: Q, data: Omit<Prisma.PaySalaryUncheckedCreateInput, 'schoolId'>) {
    return tx.paySalary.create({ data });
  },
  updateSalary(tx: Q, id: string, data: Prisma.PaySalaryUncheckedUpdateInput) {
    return tx.paySalary.update({ where: { id }, data });
  },
  async replaceSalaryLines(tx: Q, salaryId: string, lines: LineData[]) {
    await tx.paySalaryLine.deleteMany({ where: { salaryId } });
    if (lines.length)
      await tx.paySalaryLine.createMany({ data: lines.map((l) => ({ ...l, salaryId })) });
  },
};
