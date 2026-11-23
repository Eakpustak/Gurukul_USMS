import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Which school the current async flow works for (ADR-020).
 *
 * - Inside a store, every DB connection runs as role `usms_app` with `app.school_id` set, so
 *   Postgres row-level security only shows that school's rows. `schoolId: null` (a request whose
 *   school isn't known yet) matches no rows at all — fail closed.
 * - Outside any store (boot sync, outbox dispatcher, seed, school creation) queries run as the
 *   connection's own role and see every school. Such code must enter a school with
 *   `tenant.run()` before touching school data.
 */
export interface TenantStore {
  schoolId: string | null;
}

const als = new AsyncLocalStorage<TenantStore>();

export const tenant = {
  /**
   * Runs `fn` as school `schoolId`. The result is awaited *inside* the scope: Prisma promises
   * are lazy and only start when awaited, so returning one unawaited would run it outside.
   */
  run<T>(schoolId: string, fn: () => T | PromiseLike<T>): Promise<T> {
    return als.run({ schoolId }, async () => await fn());
  },

  /** Like `run`, with a given (mutable) store. */
  enter<T>(store: TenantStore, fn: () => T | PromiseLike<T>): Promise<T> {
    return als.run(store, async () => await fn());
  },

  /** Starts a request scope (Fastify hook): `done` continues the request inside it. */
  enterRequest(store: TenantStore, done: () => void): void {
    als.run(store, done);
  },

  /** Cross-school platform work. Use only for code that is about schools, not inside them. */
  platform<T>(fn: () => T | PromiseLike<T>): Promise<T> {
    return als.exit(async () => await fn());
  },

  store(): TenantStore | undefined {
    return als.getStore();
  },

  /** The current school, or null outside a school. */
  schoolId(): string | null {
    return als.getStore()?.schoolId ?? null;
  },

  /** The current school; throws when called outside one (a programming error). */
  requireSchoolId(): string {
    const id = als.getStore()?.schoolId;
    if (!id) throw new Error('No school in context (tenant.run / request scope missing)');
    return id;
  },
};
