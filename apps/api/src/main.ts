import { buildApp } from './app.js';
import { loadConfig } from './platform/config/index.js';
import { createPrisma } from './platform/db/index.js';
import { listenForModuleChanges } from './platform/registry/notify.js';
import { provisionSchools } from './provision.js';
import { createPushQueue, listenForNotifications } from './modules/core-notifications/index.js';

async function main() {
  const config = loadConfig();
  const db = createPrisma(config.DATABASE_URL);
  const { app, ctx } = await buildApp({ config, db });

  // Boot order (ARCHITECTURE §5.3): manifests → graph check (in constructor) → state sync → roles,
  // for every school (ADR-020).
  await provisionSchools(db, ctx.registry, {
    defaultSchool: config.DEFAULT_SCHOOL,
    schoolName: config.SCHOOL_NAME,
    audit: ctx.audit,
  });

  await ctx.billing.reload();

  const stopListening = await listenForModuleChanges(
    config.DATABASE_URL,
    ctx.instanceId,
    async () => {
      await Promise.all([ctx.registry.reload(), ctx.billing.reload()]);
      ctx.sse.broadcast('modules.changed', {});
    },
    app.log,
  );
  // After-commit pushes: tell recipients' open tabs to refresh their inbox (any instance),
  // and send to their phones.
  const pushes = createPushQueue(ctx);
  const stopNotifications = await listenForNotifications(
    config.DATABASE_URL,
    (userIds) => {
      const to = new Set(userIds);
      ctx.sse.broadcast('notification', {}, (userId) => to.has(userId));
      pushes.kick(app.log);
    },
    app.log,
  );
  ctx.events.start(app.log);
  ctx.scheduler.start(app.log);

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down');
    await stopListening();
    await stopNotifications();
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
