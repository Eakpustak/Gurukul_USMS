import type { z } from 'zod';
import type {
  BillingPlan,
  BillingSettings,
  BillingSettingsPutSchema,
  BillingPlanPutSchema,
  BillingProduct,
  BillingProductCreateSchema,
  BillingProductUpdateSchema,
} from '@usms/shared';
import type { PlatformContext } from '../platform/context.js';
import type { Db } from '../platform/db/index.js';
import { AppError, errors } from '../platform/errors/index.js';
import { tenant } from '../platform/tenant.js';
import { billingChanged } from './billing-changed.js';
import { platformRepo } from './repo/platform.repo.js';
import type { OperatorPrincipal } from './service.js';

type Where = { ip: string | null };
type ProductRow = Awaited<ReturnType<Db['billingProduct']['findMany']>>[number];

const invalid = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 400, 'Check the highlighted fields.', {
    errors: [{ path, message }],
  });

/** Plan with its package and add-ons, as read for views and for audit. */
const PLAN_INCLUDE = {
  package: true,
  addons: { include: { product: true } },
} as const;

/**
 * Platform billing (ADR-026), slice 1: the catalogue of packages and paid add-ons, and the plan
 * each school is on. Prices are paise per student per academic year, before GST. A plan keeps
 * its own copy of every price; changing the catalogue never changes a school's plan. Nothing
 * here touches a school's data: plans live in platform tables and are only read here.
 */
export function billingService(ctx: PlatformContext) {
  const db = ctx.db;
  const P = <T>(fn: () => Promise<T>) => tenant.platform(fn);
  const audit = (
    who: OperatorPrincipal,
    action: string,
    w: Where,
    schoolId: string | null,
    detail: object,
  ) =>
    platformRepo.audit(db, {
      operatorId: who.operatorId,
      action,
      schoolId,
      detail: detail as never,
      ip: w.ip,
    });

  /** Modules a school can be charged for: everything but core (always included) and the demo. */
  function billableModules() {
    return ctx.registry.order
      .map((k) => ctx.registry.get(k)!)
      .filter((m) => !m.locked && m.key !== 'demo')
      .map((m) => ({ key: m.key, name: m.name }));
  }
  const billableKeys = () => new Set(billableModules().map((m) => m.key));
  const moduleName = (k: string) => ctx.registry.get(k)?.name ?? k;

  function checkModules(keys: string[], path: string) {
    const ok = billableKeys();
    const bad = keys.filter((k) => !ok.has(k));
    if (bad.length)
      throw invalid(
        path,
        `Not a module a school pays for: ${bad.join(', ')} (core modules are always included)`,
      );
  }

  async function checkName(kind: string, name: string, exceptId?: string) {
    const clash = await db.billingProduct.findFirst({
      where: {
        kind,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    if (clash)
      throw invalid('name', `Another ${kind === 'package' ? 'package' : 'add-on'} has this name`);
  }

  async function productView(p: ProductRow): Promise<BillingProduct> {
    const schools =
      p.kind === 'package'
        ? await db.billingPlan.count({ where: { packageId: p.id } })
        : await db.billingPlanAddon.count({ where: { productId: p.id } });
    return {
      id: p.id,
      kind: p.kind as BillingProduct['kind'],
      name: p.name,
      description: p.description,
      modules: p.modules,
      pricePaise: p.pricePaise,
      status: p.status as BillingProduct['status'],
      schools,
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  function lockedKeys() {
    return ctx.registry.manifests.filter((m) => m.locked).map((m) => m.key);
  }

  type PlanRow = NonNullable<Awaited<ReturnType<typeof readPlan>>>;
  function readPlan(schoolId: string) {
    return db.billingPlan.findUnique({ where: { schoolId }, include: PLAN_INCLUDE });
  }

  function planView(p: PlanRow): BillingPlan {
    const addons = [...p.addons].sort((a, b) => a.product.name.localeCompare(b.product.name));
    const covered = new Set([
      ...lockedKeys(),
      ...p.package.modules,
      ...addons.flatMap((a) => a.product.modules),
      ...p.freeModules,
    ]);
    return {
      schoolId: p.schoolId,
      package: {
        id: p.package.id,
        name: p.package.name,
        status: p.package.status as 'active' | 'archived',
        pricePaise: p.packagePricePaise,
        cataloguePricePaise: p.package.pricePaise,
      },
      addons: addons.map((a) => ({
        id: a.product.id,
        name: a.product.name,
        status: a.product.status as 'active' | 'archived',
        pricePaise: a.pricePaise,
        cataloguePricePaise: a.product.pricePaise,
      })),
      freeModules: p.freeModules,
      perStudentPaise: p.packagePricePaise + addons.reduce((s, a) => s + a.pricePaise, 0),
      covered: ctx.registry.order.filter((k) => covered.has(k)),
      billingStartsOn: p.billingStartsOn.toISOString().slice(0, 10),
      countMonth: p.countMonth,
      countDay: p.countDay,
      note: p.note,
      billTo:
        p.billToName && p.billToAddress && p.billToState
          ? {
              name: p.billToName,
              address: p.billToAddress,
              stateCode: p.billToState,
              gstin: p.billToGstin,
            }
          : null,
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  /** What the trail keeps of a plan: ids, names and prices, never anything from the school. */
  const planTrail = (p: PlanRow | null) =>
    p && {
      package: { name: p.package.name, pricePaise: p.packagePricePaise },
      addons: p.addons.map((a) => ({ name: a.product.name, pricePaise: a.pricePaise })),
      freeModules: p.freeModules,
      billingStartsOn: p.billingStartsOn.toISOString().slice(0, 10),
      count: `${p.countDay}/${p.countMonth}`,
      billTo: p.billToName
        ? { name: p.billToName, state: p.billToState, gstin: p.billToGstin }
        : null,
    };

  /** EakPustak's invoice details, or null until an operator saves them. */
  async function settingsView(): Promise<{ settings: BillingSettings }> {
    const r = await db.billingSettings.findUnique({ where: { id: 1 } });
    if (!r) return { settings: null };
    const { id: _id, updatedBy: _by, updatedAt, ...rest } = r;
    return { settings: { ...rest, updatedAt: updatedAt.toISOString() } };
  }

  async function studentsNow(schoolId: string) {
    return (await platformRepo.counts(db)).get(schoolId)?.students ?? 0;
  }

  return {
    billableModules,

    catalogue: () =>
      P(async () => {
        const rows = await db.billingProduct.findMany({
          orderBy: [{ kind: 'desc' }, { status: 'asc' }, { name: 'asc' }],
        });
        return { data: await Promise.all(rows.map(productView)), modules: billableModules() };
      }),

    createProduct: (
      who: OperatorPrincipal,
      body: z.output<typeof BillingProductCreateSchema>,
      w: Where,
    ) =>
      P(async () => {
        checkModules(body.modules, 'modules');
        await checkName(body.kind, body.name);
        const p = await db.billingProduct.create({
          data: {
            kind: body.kind,
            name: body.name,
            description: body.description ?? null,
            modules: body.modules,
            pricePaise: body.pricePaise,
          },
        });
        await audit(who, 'platform.billing.product.create', w, null, {
          kind: p.kind,
          name: p.name,
          modules: p.modules,
          pricePaise: p.pricePaise,
        });
        return productView(p);
      }),

    updateProduct: (
      who: OperatorPrincipal,
      id: string,
      body: z.output<typeof BillingProductUpdateSchema>,
      w: Where,
    ) =>
      P(async () => {
        const before = await db.billingProduct.findUnique({ where: { id } });
        if (!before) throw errors.notFound('Package or add-on');
        if (body.modules) checkModules(body.modules, 'modules');
        if (body.name) await checkName(before.kind, body.name, id);
        const p = await db.billingProduct.update({
          where: { id },
          data: {
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.description !== undefined ? { description: body.description } : {}),
            ...(body.modules !== undefined ? { modules: body.modules } : {}),
            ...(body.pricePaise !== undefined ? { pricePaise: body.pricePaise } : {}),
            ...(body.status !== undefined ? { status: body.status } : {}),
          },
        });
        const pick = (r: ProductRow) => ({
          name: r.name,
          modules: r.modules,
          pricePaise: r.pricePaise,
          status: r.status,
        });
        await audit(who, 'platform.billing.product.update', w, null, {
          kind: p.kind,
          before: pick(before),
          after: pick(p),
        });
        return productView(p);
      }),

    plan: (schoolId: string) =>
      P(async () => {
        if (!(await platformRepo.school(db, schoolId))) throw errors.notFound('School');
        const p = await readPlan(schoolId);
        return { plan: p ? planView(p) : null, students: await studentsNow(schoolId) };
      }),

    savePlan: (
      who: OperatorPrincipal,
      schoolId: string,
      body: z.output<typeof BillingPlanPutSchema>,
      w: Where,
    ) =>
      P(async () => {
        if (!(await platformRepo.school(db, schoolId))) throw errors.notFound('School');
        const before = await readPlan(schoolId);

        const pkg = await db.billingProduct.findUnique({ where: { id: body.packageId } });
        if (!pkg || pkg.kind !== 'package') throw invalid('packageId', 'Choose a package');
        const samePackage = before?.packageId === pkg.id;
        if (pkg.status !== 'active' && !samePackage)
          throw invalid('packageId', 'This package is archived: choose a current one');

        const ids = body.addons.map((a) => a.productId);
        const found = await db.billingProduct.findMany({ where: { id: { in: ids } } });
        const byId = new Map(found.map((p) => [p.id, p]));
        const hadAddon = new Map(before?.addons.map((a) => [a.productId, a.pricePaise]) ?? []);
        const addons = body.addons.map((a, i) => {
          const p = byId.get(a.productId);
          if (!p || p.kind !== 'addon') throw invalid(`addons.${i}.productId`, 'Not an add-on');
          if (p.status !== 'active' && !hadAddon.has(p.id))
            throw invalid(`addons.${i}.productId`, `${p.name} is archived`);
          if (p.modules.every((m) => pkg.modules.includes(m)))
            throw invalid(`addons.${i}.productId`, `${p.name} is already in ${pkg.name}`);
          return {
            product: p,
            pricePaise: a.pricePaise ?? hadAddon.get(p.id) ?? p.pricePaise,
          };
        });

        checkModules(body.freeModules, 'freeModules');

        // Every module the plan covers must have what it needs (fees needs students, …).
        const covered = new Set([
          ...lockedKeys(),
          ...pkg.modules,
          ...addons.flatMap((a) => a.product.modules),
          ...body.freeModules,
        ]);
        for (const k of ctx.registry.order) {
          if (!covered.has(k)) continue;
          const missing = (ctx.registry.get(k)!.dependsOn ?? []).filter((d) => !covered.has(d));
          if (missing.length)
            throw invalid(
              'freeModules',
              `${moduleName(k)} needs ${missing.map(moduleName).join(', ')}: add it with an add-on or give it free`,
            );
        }

        const packagePricePaise =
          body.packagePricePaise ?? (samePackage ? before!.packagePricePaise : pkg.pricePaise);
        const data = {
          packageId: pkg.id,
          packagePricePaise,
          freeModules: body.freeModules,
          billingStartsOn: new Date(`${body.billingStartsOn}T00:00:00Z`),
          countMonth: body.countMonth,
          countDay: body.countDay,
          note: body.note ?? null,
          billToName: body.billTo.name,
          billToAddress: body.billTo.address,
          billToState: body.billTo.stateCode,
          billToGstin: body.billTo.gstin ?? null,
          updatedBy: who.operatorId,
        };
        await db.$transaction(async (tx) => {
          const plan = await tx.billingPlan.upsert({
            where: { schoolId },
            create: { schoolId, ...data },
            update: data,
          });
          await tx.billingPlanAddon.deleteMany({ where: { planId: plan.id } });
          if (addons.length)
            await tx.billingPlanAddon.createMany({
              data: addons.map((a) => ({
                planId: plan.id,
                productId: a.product.id,
                pricePaise: a.pricePaise,
              })),
            });
        });
        const after = (await readPlan(schoolId))!;
        await audit(who, 'platform.billing.plan.save', w, schoolId, {
          before: planTrail(before),
          after: planTrail(after),
        });
        await billingChanged(ctx, schoolId);
        return { plan: planView(after), students: await studentsNow(schoolId) };
      }),

    removePlan: (who: OperatorPrincipal, schoolId: string, w: Where) =>
      P(async () => {
        const before = await readPlan(schoolId);
        if (!before) throw errors.notFound('Plan');
        await db.billingPlan.delete({ where: { schoolId } });
        await audit(who, 'platform.billing.plan.remove', w, schoolId, {
          before: planTrail(before),
        });
        await billingChanged(ctx, schoolId);
      }),

    settings: () => P(settingsView),

    saveSettings: (
      who: OperatorPrincipal,
      body: z.output<typeof BillingSettingsPutSchema>,
      w: Where,
    ) =>
      P(async () => {
        const before = (await settingsView()).settings;
        const data = {
          legalName: body.legalName,
          gstin: body.gstin,
          stateCode: body.stateCode,
          address: body.address,
          email: body.email ?? null,
          gstRateBp: body.gstRateBp,
          sac: body.sac,
          messagingSac: body.messagingSac ?? null,
          invoicePrefix: body.invoicePrefix,
          updatedBy: who.operatorId,
        };
        await db.billingSettings.upsert({
          where: { id: 1 },
          create: { id: 1, ...data },
          update: data,
        });
        const { updatedBy: _b, ...after } = data;
        const { updatedAt: _u, ...trail } = before ?? { updatedAt: null };
        await audit(who, 'platform.billing.settings.save', w, null, {
          before: before ? trail : null,
          after,
        });
        return settingsView();
      }),

    /** For the schools list: package name and price per student, per school. */
    summaries: async () => {
      const rows = await db.billingPlan.findMany({ include: PLAN_INCLUDE });
      return new Map(
        rows.map((p) => [
          p.schoolId,
          {
            packageName: p.package.name,
            perStudentPaise: p.packagePricePaise + p.addons.reduce((s, a) => s + a.pricePaise, 0),
          },
        ]),
      );
    },
  };
}
