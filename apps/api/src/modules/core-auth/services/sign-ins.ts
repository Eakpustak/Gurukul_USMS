import type { Db } from '../../../platform/db/index.js';
import type { Tx } from '../../../platform/context.js';
import { authRepo } from '../repo/auth.repo.js';

/** Public API: the sign-in a session belongs to, and whether it is the website or the app. */
export const signInOf = (db: Db | Tx, sessionId: string) => authRepo.signInOf(db, sessionId);

/** Public API: which of these sign-ins still work (not signed out, ended, expired or disabled). */
export const liveSignIns = (db: Db | Tx, familyIds: string[]) =>
  authRepo.liveFamilies(db, familyIds);
