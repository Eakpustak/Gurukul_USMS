import type { PlatformContext } from '../platform/context.js';
import { MODULES_CHANNEL } from '../platform/registry/notify.js';
import { tenant } from '../platform/tenant.js';

/**
 * A payment, extension or plan changed what a school can do (ADR-026 (13)–(17)): apply it here,
 * tell the other instances, and have the school's open tabs reload what is view only.
 */
export async function billingChanged(ctx: PlatformContext, schoolId: string) {
  await ctx.billing.reload();
  await tenant.platform(
    () => ctx.db.$executeRaw`SELECT pg_notify(${MODULES_CHANNEL}, ${ctx.instanceId})`,
  );
  await tenant.run(schoolId, () => ctx.sse.broadcast('modules.changed', {}));
}
