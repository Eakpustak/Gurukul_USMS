import type { FastifyInstance } from 'fastify';
import { PERMISSION_KEY_RE, type ModuleGroup, MODULE_GROUPS } from '@usms/shared';

export interface PermissionDef {
  key: string;
  description: string;
}

export interface FlagDef {
  key: string;
  default: boolean;
  description: string;
}

/**
 * A module manifest (MODULES.md §2). The registry reads these at boot.
 * `TCtx` is the platform context handed to `routes` — kept generic so this
 * package never imports app internals.
 */
export interface ModuleManifest<TCtx = unknown> {
  key: string;
  name: string;
  description: string;
  version: string;
  group: ModuleGroup;
  /** lucide icon name, kebab-case (e.g. `wallet`). */
  icon: string;
  /** Core modules are locked: always on, no toggle. */
  locked?: boolean;
  defaultEnabled?: boolean;
  /** Child safety: never made view only over an unpaid EakPustak invoice (ADR-026 (14)). */
  staysWritable?: boolean;
  dependsOn?: string[];
  optionalWith?: string[];
  permissions?: PermissionDef[];
  flags?: FlagDef[];
  widgets?: string[];
  events?: { publishes?: string[]; subscribes?: string[] };
  /** Mount prefix. Default `/api/v1/<key>`. Core modules mount at `/api/v1`. */
  prefix?: string;
  /** Number of client pages the module contributes (shown in the impact preview). */
  pages?: number;
  routes?: (app: FastifyInstance, ctx: TCtx) => Promise<void> | void;
  /**
   * Toggle contract (MODULES.md §10): an authenticated request that must be 2xx
   * when the module is on and `403 MODULE_DISABLED` when it is off.
   * Required for every non-locked module.
   */
  contract?: { probe: { method: 'GET' | 'POST'; url: string; body?: unknown } };
}

const KEY_RE = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)?$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

export class ManifestError extends Error {
  constructor(key: string, problem: string) {
    super(`Module "${key}": ${problem}`);
    this.name = 'ManifestError';
  }
}

/** Validates and returns the manifest unchanged. Throws ManifestError at boot on bad config. */
export function defineModule<TCtx = unknown>(m: ModuleManifest<TCtx>): ModuleManifest<TCtx> {
  if (!KEY_RE.test(m.key)) throw new ManifestError(m.key, 'key must be kebab-case');
  if (!SEMVER_RE.test(m.version))
    throw new ManifestError(m.key, `version "${m.version}" is not semver`);
  if (!MODULE_GROUPS.includes(m.group))
    throw new ManifestError(m.key, `unknown group "${m.group}"`);
  if (m.key.startsWith('core.') !== Boolean(m.locked))
    throw new ManifestError(m.key, 'core.* modules must be locked, and only core.* may be locked');
  if (!m.locked && !m.contract)
    throw new ManifestError(m.key, 'non-locked modules must declare a toggle contract probe');

  for (const p of m.permissions ?? []) {
    if (!PERMISSION_KEY_RE.test(p.key))
      throw new ManifestError(m.key, `permission "${p.key}" must be module:resource:action`);
  }
  const ownPrefix = m.key.replace(/^core\./, '');
  for (const f of m.flags ?? []) {
    if (!f.key.startsWith(`${m.key}.`) && !f.key.startsWith(`${ownPrefix}.`))
      throw new ManifestError(m.key, `flag "${f.key}" must be prefixed with "${m.key}."`);
  }
  if ((m.dependsOn ?? []).includes(m.key))
    throw new ManifestError(m.key, 'cannot depend on itself');
  return m;
}
