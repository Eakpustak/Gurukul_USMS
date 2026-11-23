import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma as PrismaNs, PrismaClient } from '../../generated/prisma/client.js';
import { tenant } from '../tenant.js';

export type { Prisma } from '../../generated/prisma/client.js';
export { PrismaClient };
export type Db = PrismaClient;
/** Writes SQL NULL into a JSON column (as opposed to the JSON value `null`). */
export const DbNull = PrismaNs.DbNull;

/** The role request code runs as; it owns nothing, so row-level security applies (ADR-020). */
export const TENANT_ROLE = 'usms_app';

type Internal = { __internalParams?: { transaction?: unknown } };

/**
 * Prisma client scoped to the caller's school (ADR-020).
 *
 * Inside a tenant context (`tenant.run` / a request) every database round trip happens in a
 * transaction whose first statement is
 *   set_config('role', 'usms_app', true), set_config('app.school_id', <school>, true)
 * so Postgres row-level security sees only that school. The settings are transaction-local:
 * a pooled connection can never carry a school into the next query.
 *
 * - Top-level operations (`db.student.findMany()`, `db.$queryRaw…`) run as a two-statement batch
 *   transaction (Prisma's documented RLS pattern). This also keeps Prisma's same-tick
 *   `findUnique` batching inside one transaction, so it can never merge two schools' lookups.
 * - Interactive `db.$transaction(async (tx) => …)` gets the same statement first.
 * - Operations already inside a transaction pass straight through.
 *
 * The school is read from AsyncLocalStorage when the operation starts (in the caller's context)
 * and sent as SQL. Nothing relies on async context surviving inside Prisma or the pg driver
 * (Prisma 7's executor does lose it). Outside a tenant context the client behaves normally:
 * platform code, sees every school.
 */
function create(databaseUrl: string): PrismaClient {
  const url = new URL(databaseUrl);
  const schema = url.searchParams.get('schema') ?? undefined;
  url.searchParams.delete('schema');
  if (schema) url.searchParams.set('options', `-c search_path=${schema}`);
  const base = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url.toString() }, schema ? { schema } : undefined),
  });

  const scope = (client: { $executeRaw: PrismaClient['$executeRaw'] }, schoolId: string | null) =>
    client.$executeRaw`SELECT set_config('role', ${TENANT_ROLE}, true), set_config('app.school_id', ${schoolId ?? ''}, true)`;

  const extended = base.$extends({
    name: 'tenant-scope',
    query: {
      async $allOperations({ args, query, ...rest }) {
        const store = tenant.store();
        const inTx = Boolean((rest as Internal).__internalParams?.transaction);
        if (!store || inTx) return query(args);
        const [, result] = await base.$transaction([
          scope(base, store.schoolId),
          query(args) as PrismaNs.PrismaPromise<unknown>,
        ]);
        return result;
      },
    },
  }) as unknown as PrismaClient;

  const transaction = ((arg: unknown, opts?: unknown) => {
    const store = tenant.store();
    if (!store) return (extended.$transaction as (a: unknown, o?: unknown) => unknown)(arg, opts);
    if (typeof arg === 'function') {
      const fn = arg as (tx: PrismaNs.TransactionClient) => Promise<unknown>;
      return extended.$transaction(
        async (tx) => {
          await scope(tx, store.schoolId);
          return fn(tx);
        },
        opts as Parameters<PrismaClient['$transaction']>[1],
      );
    }
    const list = arg as PrismaNs.PrismaPromise<unknown>[];
    return extended
      .$transaction([scope(base, store.schoolId), ...list], opts as { isolationLevel?: never })
      .then((results) => results.slice(1));
  }) as PrismaClient['$transaction'];

  // Private fields inside PrismaClient forbid calling its methods with a Proxy as `this`.
  return new Proxy(extended, {
    get(target, prop) {
      if (prop === '$transaction') return transaction;
      const value = Reflect.get(target, prop, target) as unknown;
      return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
    },
  });
}

/**
 * Honours Prisma's `?schema=` URL param for both generated and raw queries
 * (pg itself doesn't understand it, so it becomes the connection's search_path).
 */
export function createPrisma(databaseUrl: string): Db {
  return create(databaseUrl);
}
