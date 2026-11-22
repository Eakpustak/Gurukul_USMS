import type { Tx } from '../../../platform/context.js';

export const modulesRepo = {
  setEnabled(tx: Tx, key: string, enabled: boolean, actorId: string | null) {
    return tx.moduleState.update({
      where: { key },
      data: enabled ? { enabled, enabledAt: new Date(), enabledBy: actorId } : { enabled },
    });
  },
  setFlag(tx: Tx, key: string, enabled: boolean, actorId: string | null) {
    return tx.featureFlag.update({ where: { key }, data: { enabled, updatedBy: actorId } });
  },
  notify(tx: Tx, channel: string, payload: string) {
    return tx.$executeRaw`SELECT pg_notify(${channel}, ${payload})`;
  },
};
