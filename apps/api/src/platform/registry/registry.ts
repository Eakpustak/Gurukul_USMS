import { blockingDependents, validateGraph } from '@usms/module-kit';
import type { ModuleSummary } from '@usms/shared';
import type { Db, Prisma } from '../db/index.js';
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

  private async syncAll(only?: string): Promise<void> {
    const schools = only ? [{ id: only }] : await this.db.school.findMany({ select: { id: true } });
    await this.db.$transaction(async (tx) => {
      for (const key of this.order) {
        for (const p of this.byKey.get(key)!.permissions ?? []) {
          await tx.permission.upsert({
            where: { key: p.key },
            create: { key: p.key, moduleKey: key, description: p.description },
            update: { moduleKey: key, description: p.description },
          });
        }
      }
      for (const { id: schoolId } of schools) await this.syncSchool(tx, schoolId);
    });
  }

  private async syncSchool(tx: Prisma.TransactionClient, schoolId: string): Promise<void> {
    {
      for (const key of this.order) {
        const m = this.byKey.get(key)!;
        const initial = Boolean(m.locked || m.defaultEnabled);
        await tx.moduleState.upsert({
          where: { schoolId_key: { schoolId, key } },
          create: {
            schoolId,
            key,
            enabled: initial,
            version: m.version,
            enabledAt: initial ? new Date() : null,
          },
          update: { version: m.version, ...(m.locked ? { enabled: true } : {}) },
        });
        for (const f of m.flags ?? []) {
          await tx.featureFlag.upsert({
            where: { schoolId_key: { schoolId, key: f.key } },
            create: { schoolId, key: f.key, moduleKey: key, enabled: f.default },
            update: {},
          });
        }
      }
    }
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
