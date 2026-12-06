import type { Db } from './db/index.js';
import type { ModuleRegistry } from './registry/registry.js';

/**
 * Setup guide for new schools. Modules register the steps a school takes to get going (in their
 * routes, like search providers); only steps of enabled modules show. `done` runs inside the
 * school (RLS) and must only answer yes/no: it is also used, as counts, by the platform console.
 */
export interface SetupStep {
  key: string;
  moduleKey: string;
  /** Lower first. */
  order: number;
  title: string;
  body: string;
  /** In-app page that does the step, with an optional #anchor. */
  path: string;
  hash?: string;
  /** Who can do the step there; others see it read-only. */
  permission?: string;
  done: (db: Db) => Promise<boolean>;
}

export class SetupGuide {
  private steps = new Map<string, SetupStep>();
  constructor(private readonly registry: ModuleRegistry) {}

  step(def: SetupStep) {
    this.steps.set(def.key, def);
  }

  /** The current school's steps (enabled modules only), in order. */
  active(): SetupStep[] {
    return [...this.steps.values()]
      .filter((s) => this.registry.isEnabled(s.moduleKey))
      .sort((a, b) => a.order - b.order);
  }

  /** Each active step and whether it's done (by the data, or marked by hand). */
  async check(db: Db, marked: readonly string[]) {
    return Promise.all(
      this.active().map(async (s) => ({
        step: s,
        auto: await s.done(db).catch(() => false),
        marked: marked.includes(s.key),
      })),
    );
  }
}
