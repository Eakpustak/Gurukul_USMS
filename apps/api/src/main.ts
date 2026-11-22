import { buildApp } from './app.js';
import { loadConfig } from './platform/config/index.js';
import { createPrisma } from './platform/db/index.js';
import { listenForModuleChanges } from './platform/registry/notify.js';
import { seedSystemRoles } from './modules/core-rbac/index.js';
import { ensureSchoolProfile } from './modules/core-settings/index.js';

async function main() {
  const config = loadConfig();
  const db = createPrisma(config.DATABASE_URL);
  const { app, ctx } = await buildApp({ config, db });

  // Boot order (ARCHITECTURE §5.3): manifests → graph check (in constructor) → state sync → roles.
  await ctx.registry.sync();
  await seedSystemRoles(db, ctx.audit);
  await ensureSchoolProfile(db, config.SCHOOL_NAME);

  const stopListening = await listenForModuleChanges(
    config.DATABASE_URL,
    ctx.instanceId,
    async () => {
      await ctx.registry.reload();
      ctx.sse.broadcast('modules.changed', {});
    },
    app.log,
  );
  ctx.events.start(app.log);

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    await stopListening();
    await app.close();
    await db.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: config.API_HOST, port: config.API_PORT });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
