import type { Db } from './db/index.js';
import type { Secrets } from './secrets.js';
import { tenant } from './tenant.js';

/** Outside services the console configures (ADR-025). */
export const SERVICE_KINDS = ['email', 'sms', 'google', 'push'] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];

export interface ServiceConfig {
  /** Where it came from: the school's own, the platform default (null = use `.env`). */
  source: 'school' | 'platform';
  settings: Record<string, unknown>;
  /** Opened secret (SMTP password, SMS token, Firebase private key), if any. Never logged or returned by the API. */
  secret: string | null;
  /** Changes whenever the row changes: lets callers reuse a built client (e.g. SMTP pool). */
  version: string;
}

const AAD = 'platform-services';
const TTL_MS = 30_000;

/**
 * Effective service settings for the current school: its own row, else the platform default,
 * else null (the caller falls back to `.env`). Rows live in a platform table (no RLS) that the
 * request role can't read, so they're loaded outside any school and cached in memory; edits on
 * this instance reload at once, others within TTL_MS.
 */
export class Services {
  private rows = new Map<string, ServiceConfig>();
  private loadedAt = 0;
  private loading: Promise<void> | null = null;

  constructor(
    private readonly db: Db,
    private readonly secrets: Secrets,
  ) {}

  static seal(secrets: Secrets, plain: string) {
    return secrets.seal(plain, AAD);
  }

  async reload() {
    const rows = await tenant.platform(() => this.db.platformService.findMany());
    const next = new Map<string, ServiceConfig>();
    for (const r of rows) {
      let secret: string | null;
      try {
        secret = r.secret ? this.secrets.open(r.secret, AAD) : null;
      } catch {
        secret = null; // SECRETS_KEY changed: the secret must be entered again.
      }
      next.set(`${r.schoolId ?? '*'}:${r.kind}`, {
        source: r.schoolId ? 'school' : 'platform',
        settings: (r.settings ?? {}) as Record<string, unknown>,
        secret,
        version: `${r.id}:${r.updatedAt.getTime()}`,
      });
    }
    this.rows = next;
    this.loadedAt = Date.now();
  }

  /** Call before reads that must be fresh (cheap when the cache is warm). */
  async refresh() {
    if (Date.now() - this.loadedAt < TTL_MS) return;
    this.loading ??= this.reload().finally(() => (this.loading = null));
    await this.loading;
  }

  /** The school's own setup, else the platform default, else null. `schoolId` defaults to the request's. */
  get(kind: ServiceKind, schoolId: string | null = tenant.schoolId()): ServiceConfig | null {
    return (
      (schoolId ? this.rows.get(`${schoolId}:${kind}`) : undefined) ??
      this.rows.get(`*:${kind}`) ??
      null
    );
  }
}
