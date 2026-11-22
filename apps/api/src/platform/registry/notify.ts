import pg from 'pg';
import type { FastifyBaseLogger } from 'fastify';

export const MODULES_CHANNEL = 'usms_modules_changed';

/**
 * Multi-instance invalidation (MODULES.md §1 rule 4): after a toggle, the writer
 * NOTIFYs; every other instance reloads its registry and pushes SSE to its clients.
 */
export async function listenForModuleChanges(
  databaseUrl: string,
  instanceId: string,
  onChange: () => Promise<void>,
  log: FastifyBaseLogger,
): Promise<() => Promise<void>> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  await client.query(`LISTEN ${MODULES_CHANNEL}`);
  client.on('notification', (msg) => {
    if (msg.payload === instanceId) return; // our own change, already applied
    onChange().catch((err) => log.error({ err }, 'module reload after NOTIFY failed'));
  });
  client.on('error', (err) => log.error({ err }, 'module NOTIFY listener error'));
  return async () => {
    await client.end().catch(() => undefined);
  };
}
