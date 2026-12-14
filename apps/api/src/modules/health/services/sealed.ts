import { HEALTH_PROFILE_FIELDS, type HealthProfile } from '@usms/shared';
import type { AuditRequestMeta, PlatformContext, Tx } from '../../../platform/context.js';
import { AppError } from '../../../platform/errors/index.js';
import { tenant } from '../../../platform/tenant.js';
import { healthRepo } from '../repo/health.repo.js';

export const EMPTY_PROFILE: HealthProfile = {
  alert: null,
  emergency: null,
  allergies: null,
  conditions: null,
  medicines: null,
  diet: null,
  doctorName: null,
  doctorPhone: null,
  notes: null,
};

/** Sealing health content with ctx.secrets, bound to the school (ADR-023). */
export function sealer(ctx: PlatformContext) {
  const seal = (x: unknown) => ctx.secrets.seal(JSON.stringify(x), tenant.requireSchoolId());
  const raw = (sealed: string) =>
    JSON.parse(ctx.secrets.open(sealed, tenant.requireSchoolId())) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  const profile = (sealed: string | null): HealthProfile => {
    const out = { ...EMPTY_PROFILE };
    if (!sealed) return out;
    const r = raw(sealed);
    for (const k of HEALTH_PROFILE_FIELDS) out[k] = str(r[k]);
    return out;
  };
  const needKey = () => {
    if (!ctx.secrets.available)
      throw new AppError(
        'SERVICE_UNAVAILABLE',
        503,
        "Health records can't be saved yet: the server has no secrets key (SECRETS_KEY). Ask your administrator.",
      );
  };

  /**
   * Writes `patch` over the child's profile (in `tx`), audited with the changed field names only
   * (never the content). Returns the changed field names; nothing is written when none changed.
   */
  async function write(
    tx: Tx,
    studentId: string,
    patch: Partial<HealthProfile>,
    meta: AuditRequestMeta,
    extra: Record<string, unknown> = {},
  ) {
    needKey();
    const before = await healthRepo.find(tx, studentId);
    if (before?.erasedAt)
      throw new AppError(
        'CONFLICT',
        409,
        'This health record was erased 3 years after the child left; it can’t be changed.',
        { reason: 'erased' },
      );
    const old = profile(before?.sealed ?? null);
    const next = { ...old, ...patch };
    const changed = HEALTH_PROFILE_FIELDS.filter((k) => old[k] !== next[k]);
    if (before && !changed.length) return changed;
    const empty = HEALTH_PROFILE_FIELDS.every((k) => next[k] === null);
    await healthRepo.upsert(
      tx,
      studentId,
      empty ? null : seal(next),
      Boolean(next.alert || next.emergency),
      meta.actorId,
    );
    await ctx.audit.record(tx, meta, {
      action: 'health.profile.save',
      entity: 'health_profile',
      entityId: studentId,
      after: { studentId, changed, ...extra },
    });
    return changed;
  }

  return { seal, raw, str, profile, needKey, write };
}
