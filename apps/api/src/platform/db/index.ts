import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma as PrismaNs, PrismaClient } from '../../generated/prisma/client.js';

export type { Prisma } from '../../generated/prisma/client.js';
export { PrismaClient };
export type Db = PrismaClient;
/** Writes SQL NULL into a JSON column (as opposed to the JSON value `null`). */
export const DbNull = PrismaNs.DbNull;

/**
 * Honours Prisma's `?schema=` URL param for both generated and raw queries
 * (pg itself doesn't understand it, so it becomes the connection's search_path).
 */
export function createPrisma(databaseUrl: string): PrismaClient {
  const url = new URL(databaseUrl);
  const schema = url.searchParams.get('schema') ?? undefined;
  url.searchParams.delete('schema');
  if (schema) url.searchParams.set('options', `-c search_path=${schema}`);
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: url.toString() }, schema ? { schema } : undefined),
  });
}
