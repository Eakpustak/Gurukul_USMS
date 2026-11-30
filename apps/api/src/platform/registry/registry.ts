import { blockingDependents, validateGraph } from '@usms/module-kit';
import type { ModuleSummary } from '@usms/shared';
import type { Db } from '../db/index.js';
import type { Manifest } from '../context.js';
import { tenant } from '../tenant.js';

interface State {
  enabled: boolean;
  enabledAt: Date | null;
  updatedAt: Date | null;
}

/**
 * In-memory read model of module_state / feature_flag (MODULES.md §3), per school (ADR-020).
 * Reads use the school of the current tenant context; outside a school only locked modules
 * count as enabled.
 * Boot: `sync()` upserts manifests, flags and permissions for every school, then `reload()`.
 * Writes (toggles) live in core.modules, which calls `reload()` afterwards.
 */
export class ModuleRegistry {
  private readonly byKey: Map<string, Manifest>;
  /** schoolId → module key → state */
  private states = new Map<string, Map<string, State>>();
  /** schoolId → flag key → enabled */
  private flagStates = new Map<string, Map<string, boolean>>();
  readonly order: string[];

  constructor(
    readonly manifests: readonly Manifest[],
    private readonly db: Db,
  ) {
    this.order = validateGraph(manifests);
    this.byKey = new Map(manifests.map((m) => [m.key, m]));
  }

  get(key: string): Manifest | undefined {
    return this.byKey.get(key);
  }

  private get state(): Map<string, State> {
    const id = tenant.schoolId();
    return (id && this.states.get(id)) || new Map();
  }

  private get flagState(): Map<string, boolean> {
    const id = tenant.schoolId();
    return (id && this.flagStates.get(id)) || new Map();
  }

  isEnabled(key: string): boolean {
    const m = this.byKey.get(key);
    if (!m) return false;
    if (m.locked) return true;
    return this.state.get(key)?.enabled ?? false;
  }

  enabledKeys(): Set<string> {
    return new Set(this.manifests.filter((m) => this.isEnabled(m.key)).map((m) => m.key));
  }

  /** A flag is on only if its module is on too (rule: modules never read others' flags directly). */
  flag(key: string): boolean {
    const m = this.manifests.find((x) => x.flags?.some((f) => f.key === key));
    if (!m || !this.isEnabled(m.key)) return false;
    return this.flagState.get(key) ?? false;
  }

  flags(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const m of this.manifests) for (const f of m.flags ?? []) out[f.key] = this.flag(f.key);
    return out;
  }

  /** Permission keys whose owning module is enabled. */
  activePermissionKeys(): Set<string> {
    const keys = new Set<string>();
    for (const m of this.manifests) {
      if (!this.isEnabled(m.key)) continue;
      for (const p of m.permissions ?? []) keys.add(p.key);
    }
    return keys;
  }

  summary(key: string): ModuleSummary {
    const m = this.byKey.get(key);
    if (!m) throw new Error(`Unknown module ${key}`);
    const s = this.state.get(key);
    return {
      key: m.key,
      name: m.name,
      description: m.description,
      version: m.version,
      group: m.group,
      icon: m.icon,
      locked: Boolean(m.locked),
      enabled: this.isEnabled(m.key),
      dependsOn: m.dependsOn ?? [],
      dependents: blockingDependents(this.manifests, this.enabledKeys(), m.key),
      flags: (m.flags ?? []).map((f) => ({
        key: f.key,
        moduleKey: m.key,
        description: f.description,
        default: f.default,
        enabled: this.flagState.get(f.key) ?? f.default,
      })),
      impact: {
        permissions: m.permissions?.length ?? 0,
        widgets: m.widgets?.length ?? 0,
        routes: m.pages ?? 0,
      },
      enabledAt: s?.enabledAt?.toISOString() ?? null,
      updatedAt: s?.updatedAt?.toISOString() ?? null,
    };
  }

  list(): ModuleSummary[] {
    return this.order.map((k) => this.summary(k));
  }

  /**
   * Idempotent boot sync: the permission catalogue, plus module/flag rows for every school
   * (or only `schoolId`, when provisioning one). Never flips an existing module's state.
   * Platform work: runs outside any school.
   */
  async sync(schoolId?: string): Promise<void> {
    await tenant.platform(() => this.syncAll(schoolId));
    await this.reload();
  }

  /**
   * One transaction, a fixed number of queries whatever the number of schools: read what is
   * there, insert what is missing in bulk, update only what changed. Sending one upsert per
   * permission and per school × module × flag outran Prisma's 5 s interactive-transaction
   * limit on a loaded host (2026-11-30 deploy), and grew with every school and module.
   */
  private async syncAll(only?: string): Promise<void> {
    const schools = only
      ? [only]
      : (await this.db.school.findMany({ select: { id: true } })).map((s) => s.id);
    const manifests = this.order.map((key) => this.byKey.get(key)!);
    await this.db.$transaction(
      async (tx) => {
        // Permission catalogue.
        const wanted = manifests.flatMap((m) =>
          (m.permissions ?? []).map((p) => ({
            key: p.key,
            moduleKey: m.key,
            description: p.description,
          })),
        );
        const have = new Map(
          (
            await tx.permission.findMany({
              select: { key: true, moduleKey: true, description: true },
            })
          ).map((p) => [p.key, p]),
        );
        const newPerms = wanted.filter((p) => !have.has(p.key));
        if (newPerms.length)
          await tx.permission.createMany({ data: newPerms, skipDuplicates: true });
        for (const p of wanted) {
          const h = have.get(p.key);
          if (h && (h.moduleKey !== p.moduleKey || h.description !== p.description))
            await tx.permission.update({
              where: { key: p.key },
              data: { moduleKey: p.moduleKey, description: p.description },
            });
        }
        if (!schools.length) return;

        // Module state per school: new rows start as the manifest says; existing rows get the
        // manifest version, and locked modules are always on.
        const states = await tx.moduleState.findMany({
          where: { schoolId: { in: schools } },
          select: { schoolId: true, key: true, version: true, enabled: true },
        });
        const stateOf = new Map(states.map((r) => [`${r.schoolId}|${r.key}`, r]));
        const now = new Date();
        const newStates = schools.flatMap((schoolId) =>
          manifests
            .filter((m) => !stateOf.has(`${schoolId}|${m.key}`))
            .map((m) => {
              const initial = Boolean(m.locked || m.defaultEnabled);
              return {
                schoolId,
                key: m.key,
                enabled: initial,
                version: m.version,
                enabledAt: initial ? now : null,
              };
            }),
        );
        if (newStates.length)
          await tx.moduleState.createMany({ data: newStates, skipDuplicates: true });
        for (const m of manifests) {
          const stale = states.filter(
            (r) => r.key === m.key && (r.version !== m.version || (m.locked && !r.enabled)),
          );
          if (stale.length)
            await tx.moduleState.updateMany({
              where: { key: m.key, schoolId: { in: stale.map((r) => r.schoolId) } },
              data: { version: m.version, ...(m.locked ? { enabled: true } : {}) },
            });
        }

        // Flags: only missing ones are added (existing values are the school's choice).
        const flags = manifests.flatMap((m) => (m.flags ?? []).map((f) => ({ m, f })));
        if (!flags.length) return;
        const haveFlag = new Set(
          (
            await tx.featureFlag.findMany({
              where: { schoolId: { in: schools } },
              select: { schoolId: true, key: true },
            })
          ).map((r) => `${r.schoolId}|${r.key}`),
        );
        const newFlags = schools.flatMap((schoolId) =>
          flags
            .filter(({ f }) => !haveFlag.has(`${schoolId}|${f.key}`))
            .map(({ m, f }) => ({ schoolId, key: f.key, moduleKey: m.key, enabled: f.default })),
        );
        if (newFlags.length)
          await tx.featureFlag.createMany({ data: newFlags, skipDuplicates: true });
      },
      // Headroom for a slow or busy host; the work itself is a few queries.
      { maxWait: 10_000, timeout: 60_000 },
    );
  }

  /** Reloads every school's state (platform read). */
  async reload(): Promise<void> {
    const [states, flags] = await tenant.platform(() =>
      Promise.all([this.db.moduleState.findMany(), this.db.featureFlag.findMany()]),
    );
    const nextStates = new Map<string, Map<string, State>>();
    for (const s of states) {
      if (!nextStates.has(s.schoolId)) nextStates.set(s.schoolId, new Map());
      nextStates.get(s.schoolId)!.set(s.key, {
        enabled: s.enabled,
        enabledAt: s.enabledAt,
        updatedAt: s.updatedAt,
      });
    }
    const nextFlags = new Map<string, Map<string, boolean>>();
    for (const f of flags) {
      if (!nextFlags.has(f.schoolId)) nextFlags.set(f.schoolId, new Map());
      nextFlags.get(f.schoolId)!.set(f.key, f.enabled);
    }
    this.states = nextStates;
    this.flagStates = nextFlags;
  }
}
