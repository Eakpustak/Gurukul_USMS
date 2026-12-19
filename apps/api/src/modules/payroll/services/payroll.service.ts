import {
  PAYROLL_PERMISSIONS as P,
  payStatutory,
  payTotals,
  todayIst,
  type PayHeadCalc,
  type PayHeadKind,
  type PayHeadInputSchema,
  type PayLine,
  type PayLineInput,
  type PaySalaries,
  type PaySalary,
  type PaySalaryInputSchema,
  type PaySalaryUpdateSchema,
  type PaySetup,
  type PayStatutory,
  type PayStatutoryFlags,
  type PayTemplateInputSchema,
} from '@usms/shared';
import type { z } from 'zod';
import type { AuditRequestMeta, PlatformContext, Principal } from '../../../platform/context.js';
import { AppError, errors } from '../../../platform/errors/index.js';
import { listActiveStaff, staffCards } from '../../staff/index.js';
import { payrollRepo as repo } from '../repo/payroll.repo.js';

type Head = NonNullable<Awaited<ReturnType<typeof repo.head>>>;
type LineRow = { headId: string; amountPaise: number | null; percentBp: number | null; head: Head };
type SalaryRow = NonNullable<Awaited<ReturnType<typeof repo.salary>>>;

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const monthDate = (m: string) => new Date(`${m}-01T00:00:00Z`);
const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, message, { errors: [{ path, message }] });
const taken = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

const plain = (ls: LineRow[]) =>
  ls.map(({ headId, amountPaise, percentBp }) => ({ headId, amountPaise, percentBp }));

export function lineViews(rows: LineRow[]) {
  return payTotals(
    rows.map((l): Omit<PayLine, 'valuePaise'> => ({
      headId: l.headId,
      name: l.head.name,
      kind: l.head.kind as PayHeadKind,
      calc: l.head.calc as PayHeadCalc,
      isBasic: l.head.isBasic,
      amountPaise: l.amountPaise,
      percentBp: l.percentBp,
    })),
  );
}

/** Pay heads, salary templates and each person's salary (payroll slice 1, payroll.md §13). */
export function payrollService(ctx: PlatformContext) {
  const db = ctx.db;
  const changed = () => ctx.sse.broadcast('payroll.changed', {});
  const headMap = async (): Promise<Map<string, Head>> =>
    new Map((await repo.heads(db)).map((h): [string, Head] => [h.id, h]));

  /** Basic is always there (§5): made the first time payroll is opened. */
  async function ensureBasic() {
    if (await repo.basic(db)) return;
    await db
      .$transaction(async (tx) => {
        await repo.lock(tx);
        if (await repo.basic(tx)) return;
        await repo.createHead(tx, { name: 'Basic', kind: 'earning', calc: 'fixed', isBasic: true });
      })
      .catch((e: unknown) => {
        if (!taken(e)) throw e;
      });
  }

  /**
   * Lines must name the school's heads, once each, with an amount for a fixed head and a % for
   * a % head; Basic must be there (above 0 on a salary).
   */
  async function checkLines(lines: PayLineInput[], salary: boolean) {
    const heads = await headMap();
    const out = lines.map((l, i) => {
      const h = heads.get(l.headId);
      if (!h) throw invalid(`lines.${i}.headId`, 'Not one of the school’s pay heads');
      if (h.calc === 'fixed' && l.amountPaise == null)
        throw invalid(`lines.${i}.amountPaise`, `${h.name} is a fixed amount`);
      if (h.calc === 'percent' && l.percentBp == null)
        throw invalid(`lines.${i}.percentBp`, `${h.name} is a % of Basic`);
      return {
        headId: h.id,
        amountPaise: l.amountPaise ?? null,
        percentBp: l.percentBp ?? null,
        h,
      };
    });
    const basic = out.find((l) => l.h.isBasic);
    if (!basic) throw invalid('lines', 'Basic is needed');
    if (salary && !basic.amountPaise) throw invalid('lines', 'Basic must be more than ₹0');
    for (const [i, l] of out.entries())
      if (!l.h.active && salary) throw invalid(`lines.${i}.headId`, `${l.h.name} is not in use`);
    return out.map(({ h: _h, ...l }) => l);
  }

  /** The school's PF / ESI / PT settings, defaults when never saved (all off). */
  async function statutory(): Promise<PayStatutory> {
    const [r, basic] = await Promise.all([repo.settings(db), repo.basic(db)]);
    const slabs = (r?.ptSlabs ?? []) as Array<{ fromPaise: number; amountPaise: number }>;
    return {
      pf: {
        on: r?.pfOn ?? false,
        employeeBp: r?.pfEmployeeBp ?? 1200,
        employerBp: r?.pfEmployerBp ?? 1200,
        ceilingPaise: r ? r.pfCeilingPaise : 1_500_000,
        headIds: r?.pfHeadIds.length ? r.pfHeadIds : basic ? [basic.id] : [],
      },
      esi: {
        on: r?.esiOn ?? false,
        employeeBp: r?.esiEmployeeBp ?? 75,
        employerBp: r?.esiEmployerBp ?? 325,
        ceilingPaise: r?.esiCeilingPaise ?? 2_100_000,
      },
      pt: { on: r?.ptOn ?? false, slabs: [...slabs].sort((a, b) => a.fromPaise - b.fromPaise) },
    };
  }
  /** Lines worked out, then PF / ESI / PT taken off (§13 (2), (7)–(10)). */
  function withStatutory(w: ReturnType<typeof lineViews>, s: PayStatutory, f: PayStatutoryFlags) {
    const st = payStatutory(w, s, f);
    const deductionsPaise = w.deductionsPaise + st.pfPaise + st.esiPaise + st.ptPaise;
    return { st, deductionsPaise, netPaise: w.grossPaise - deductionsPaise };
  }

  async function salaryViews(rows: SalaryRow[]): Promise<PaySalary[]> {
    const s = await statutory();
    const [names, templates] = await Promise.all([
      repo.userNames(db, [...new Set(rows.flatMap((r) => (r.updatedBy ? [r.updatedBy] : [])))]),
      repo.templateNames(db, [
        ...new Set(rows.flatMap((r) => (r.templateId ? [r.templateId] : []))),
      ]),
    ]);
    const tName = new Map(templates.map((t) => [t.id, t.name]));
    return rows.map((r) => {
      const w = lineViews(r.lines);
      const flags = { pf: r.pf, esi: r.esi, pt: r.pt };
      const x = withStatutory(w, s, flags);
      return {
        id: r.id,
        ...flags,
        statutory: x.st,
        staffId: r.staffId,
        fromMonth: ymd(r.fromMonth).slice(0, 7),
        template:
          r.templateId && tName.has(r.templateId)
            ? { id: r.templateId, name: tName.get(r.templateId)! }
            : null,
        note: r.note,
        lines: w.lines,
        grossPaise: w.grossPaise,
        deductionsPaise: x.deductionsPaise,
        netPaise: x.netPaise,
        updatedAt: r.updatedAt.toISOString(),
        updatedBy: r.updatedBy ? (names.get(r.updatedBy) ?? null) : null,
      };
    });
  }
  const oneSalary = async (id: string) => (await salaryViews([(await repo.salary(db, id))!]))[0]!;
  const totalsOf = (
    lines: { headId: string; amountPaise: number | null; percentBp: number | null }[],
    heads: Map<string, Head>,
  ) => lineViews(lines.map((l) => ({ ...l, head: heads.get(l.headId)! })));

  return {
    /** For the monthly run: active staff, each one's salary in effect, the school's PF / ESI / PT. */
    async forMonth(month: string) {
      const staff = await listActiveStaff(db);
      const cards = await staffCards(
        db,
        staff.map((x) => x.id),
      );
      const rows = await repo.inEffect(
        db,
        staff.map((x) => x.id),
        monthDate(month),
      );
      const views = new Map((await salaryViews(rows)).map((v) => [v.staffId, v]));
      return { staff, cards, views, statutory: await statutory() };
    },

    // ---------- setup ----------
    async setup(who: Principal): Promise<PaySetup> {
      await ensureBasic();
      const [heads, used, templates, s] = await Promise.all([
        repo.heads(db),
        repo.usedHeadIds(db),
        repo.templates(db),
        statutory(),
      ]);
      return {
        heads: heads.map((h) => ({
          id: h.id,
          name: h.name,
          kind: h.kind as PayHeadKind,
          calc: h.calc as PayHeadCalc,
          isBasic: h.isBasic,
          active: h.active,
          used: used.has(h.id),
        })),
        templates: templates.map((t) => {
          const w = lineViews(t.lines);
          return {
            id: t.id,
            name: t.name,
            active: t.active,
            lines: w.lines,
            grossPaise: w.grossPaise,
            netPaise: withStatutory(w, s, { pf: true, esi: true, pt: true }).netPaise,
          };
        }),
        statutory: s,
        canManage: who.permissions.has(P.setupManage),
      };
    },

    async saveHead(
      id: string | null,
      b: z.output<typeof PayHeadInputSchema>,
      meta: AuditRequestMeta,
    ) {
      await ensureBasic();
      const before = id ? await repo.head(db, id) : null;
      if (id && !before) throw errors.notFound('Pay head');
      if (before?.isBasic) {
        if (b.kind !== 'earning' || b.calc !== 'fixed')
          throw invalid('calc', 'Basic is always an earning with a fixed amount');
        if (b.active === false) throw invalid('active', 'Basic is always in use');
      }
      if (before && (before.kind !== b.kind || before.calc !== b.calc)) {
        if ((await repo.usedHeadIds(db)).has(before.id))
          throw invalid(
            before.kind !== b.kind ? 'kind' : 'calc',
            'Used in a template or salary: add a new head instead',
          );
      }
      await db
        .$transaction(async (tx) => {
          const data = {
            name: b.name,
            kind: b.kind,
            calc: b.calc,
            ...(b.active === undefined ? {} : { active: b.active }),
          };
          const row = id
            ? await repo.updateHead(tx, id, data)
            : await repo.createHead(tx, { ...data, sort: (await repo.maxSort(tx)) + 1 });
          await ctx.audit.record(tx, meta, {
            action: id ? 'payroll.head.update' : 'payroll.head.create',
            entity: 'pay_head',
            entityId: row.id,
            before: before
              ? { name: before.name, kind: before.kind, calc: before.calc, active: before.active }
              : null,
            after: data,
          });
        })
        .catch((e: unknown) => {
          if (taken(e)) throw invalid('name', 'There is already a head with this name.');
          throw e;
        });
      changed();
    },

    async saveTemplate(
      id: string | null,
      b: z.output<typeof PayTemplateInputSchema>,
      meta: AuditRequestMeta,
    ) {
      await ensureBasic();
      const before = id ? await repo.template(db, id) : null;
      if (id && !before) throw errors.notFound('Template');
      const lines = await checkLines(b.lines, false);
      const tid = await db
        .$transaction(async (tx) => {
          const tid = await repo.saveTemplate(
            tx,
            id,
            { name: b.name, ...(b.active === undefined ? {} : { active: b.active }) },
            lines,
          );
          await ctx.audit.record(tx, meta, {
            action: id ? 'payroll.template.update' : 'payroll.template.create',
            entity: 'pay_template',
            entityId: tid,
            before: before
              ? {
                  name: before.name,
                  active: before.active,
                  lines: plain(before.lines),
                }
              : null,
            after: { name: b.name, active: b.active ?? before?.active ?? true, lines },
          });
          return tid;
        })
        .catch((e: unknown) => {
          if (taken(e)) throw invalid('name', 'There is already a template with this name.');
          throw e;
        });
      changed();
      return tid;
    },

    /** PF, ESI and PT for the school (§13 (2), (7)–(10)); PF wages from earning heads only. */
    async saveStatutory(b: PayStatutory, meta: AuditRequestMeta) {
      await ensureBasic();
      const heads = await headMap();
      for (const [i, id] of b.pf.headIds.entries()) {
        const h = heads.get(id);
        if (!h || h.kind !== 'earning')
          throw invalid(`pf.headIds.${i}`, 'PF is worked out on earning heads only');
      }
      const before = await statutory();
      const slabs = [...b.pt.slabs].sort((x, y) => x.fromPaise - y.fromPaise);
      await db.$transaction(async (tx) => {
        await repo.saveSettings(tx, {
          pfOn: b.pf.on,
          pfEmployeeBp: b.pf.employeeBp,
          pfEmployerBp: b.pf.employerBp,
          pfCeilingPaise: b.pf.ceilingPaise,
          pfHeadIds: [...new Set(b.pf.headIds)],
          esiOn: b.esi.on,
          esiEmployeeBp: b.esi.employeeBp,
          esiEmployerBp: b.esi.employerBp,
          esiCeilingPaise: b.esi.ceilingPaise,
          ptOn: b.pt.on,
          ptSlabs: slabs,
          updatedBy: meta.actorId,
        });
        await ctx.audit.record(tx, meta, {
          action: 'payroll.statutory.update',
          entity: 'pay_settings',
          entityId: null,
          before,
          after: { ...b, pt: { ...b.pt, slabs } },
        });
      });
      changed();
      return statutory();
    },

    // ---------- salaries ----------
    async salaries(who: Principal, q: { month?: string }): Promise<PaySalaries> {
      const month = q.month ?? todayIst().slice(0, 7);
      const staff = await listActiveStaff(db);
      const cards = await staffCards(
        db,
        staff.map((s) => s.id),
      );
      const rows = await repo.inEffect(
        db,
        staff.map((s) => s.id),
        monthDate(month),
      );
      const views = new Map((await salaryViews(rows)).map((v) => [v.staffId, v]));
      const data = staff.map((s) => ({
        staff: {
          id: s.id,
          name: s.name,
          designation: s.designation,
          employeeCode: cards.get(s.id)?.employeeCode ?? '',
        },
        salary: views.get(s.id) ?? null,
      }));
      const withSalary = data.flatMap((d) => (d.salary ? [d.salary] : []));
      return {
        month,
        data,
        totals: {
          staff: data.length,
          withSalary: withSalary.length,
          grossPaise: withSalary.reduce((n, s) => n + s.grossPaise, 0),
          netPaise: withSalary.reduce((n, s) => n + s.netPaise, 0),
        },
        canManage: who.permissions.has(P.salaryManage),
      };
    },

    async history(staffId: string) {
      const c = (await staffCards(db, [staffId])).get(staffId);
      if (!c) throw errors.notFound('Staff member');
      return {
        staff: { id: c.id, name: c.name, designation: c.designation, employeeCode: c.employeeCode },
        data: await salaryViews(await repo.history(db, staffId)),
      };
    },

    /** A salary from a month (§13 (5)); with no lines, the template's are copied. */
    async createSalary(b: z.output<typeof PaySalaryInputSchema>, meta: AuditRequestMeta) {
      await ensureBasic();
      const c = (await staffCards(db, [b.staffId])).get(b.staffId);
      if (!c || !c.active) throw invalid('staffId', 'Not one of the school’s current staff');
      const tpl = b.templateId ? await repo.template(db, b.templateId) : null;
      if (b.templateId && !tpl) throw invalid('templateId', 'Not one of the school’s templates');
      const given = b.lines.length || !tpl ? b.lines : plain(tpl.lines);
      const lines = await checkLines(given, true);
      const heads = await headMap();
      const id = await db
        .$transaction(async (tx) => {
          await repo.lock(tx);
          const s = await repo.createSalary(tx, {
            staffId: b.staffId,
            fromMonth: monthDate(b.fromMonth),
            templateId: tpl?.id ?? null,
            note: b.note ?? null,
            pf: b.pf,
            esi: b.esi,
            pt: b.pt,
            createdBy: meta.actorId,
            updatedBy: meta.actorId,
          });
          await repo.replaceSalaryLines(tx, s.id, lines);
          const w = totalsOf(lines, heads);
          await ctx.audit.record(tx, meta, {
            action: 'payroll.salary.create',
            entity: 'pay_salary',
            entityId: s.id,
            after: {
              staffId: b.staffId,
              fromMonth: b.fromMonth,
              templateId: tpl?.id ?? null,
              lines,
              pf: b.pf,
              esi: b.esi,
              pt: b.pt,
              grossPaise: w.grossPaise,
              netPaise: w.netPaise,
            },
          });
          return s.id;
        })
        .catch((e: unknown) => {
          if (taken(e))
            throw new AppError(
              'CONFLICT',
              409,
              `${c.name} already has a salary from ${b.fromMonth}; change that one.`,
              { reason: 'month_taken' },
            );
          throw e;
        });
      changed();
      return oneSalary(id);
    },

    /** Correct a salary's lines or note (its month stays); audited before / after. */
    async updateSalary(
      id: string,
      b: z.output<typeof PaySalaryUpdateSchema>,
      meta: AuditRequestMeta,
    ) {
      const before = await repo.salary(db, id);
      if (!before) throw errors.notFound('Salary');
      const tpl = b.templateId ? await repo.template(db, b.templateId) : null;
      if (b.templateId && !tpl) throw invalid('templateId', 'Not one of the school’s templates');
      const lines = await checkLines(b.lines, true);
      const heads = await headMap();
      await db.$transaction(async (tx) => {
        await repo.lock(tx);
        await repo.updateSalary(tx, id, {
          templateId: b.templateId === undefined ? before.templateId : (tpl?.id ?? null),
          note: b.note ?? null,
          pf: b.pf,
          esi: b.esi,
          pt: b.pt,
          updatedBy: meta.actorId,
        });
        await repo.replaceSalaryLines(tx, id, lines);
        const was = lineViews(before.lines);
        const now = totalsOf(lines, heads);
        await ctx.audit.record(tx, meta, {
          action: 'payroll.salary.update',
          entity: 'pay_salary',
          entityId: id,
          before: {
            lines: plain(before.lines),
            note: before.note,
            pf: before.pf,
            esi: before.esi,
            pt: before.pt,
            grossPaise: was.grossPaise,
            netPaise: was.netPaise,
          },
          after: {
            lines,
            note: b.note ?? null,
            grossPaise: now.grossPaise,
            netPaise: now.netPaise,
          },
        });
      });
      changed();
      return oneSalary(id);
    },
  };
}
