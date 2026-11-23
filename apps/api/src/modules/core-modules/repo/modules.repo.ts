import type { Tx } from '../../../platform/context.js';
import { tenant } from '../../../platform/tenant.js';

export const modulesRepo = {
  setEnabled(tx: Tx, key: string, enabled: boolean, actorId: string | null) {
    return tx.moduleState.update({
      where: { schoolId_key: { schoolId: tenant.requireSchoolId(), key } },
      data: enabled ? { enabled, enabledAt: new Date(), enabledBy: actorId } : { enabled },
    });
  },
  setFlag(tx: Tx, key: string, enabled: boolean, actorId: string | null) {
    return tx.featureFlag.update({
      where: { schoolId_key: { schoolId: tenant.requireSchoolId(), key } },
      data: { enabled, updatedBy: actorId },
    });
  },
  notify(tx: Tx, channel: string, payload: string) {
    return tx.$executeRaw`SELECT pg_notify(${channel}, ${payload})`;
  },
};
