import type { LightShade, SchoolColours } from '@usms/shared';
import type { FastifyRequest } from 'fastify';
import type { Config } from './config/index.js';
import type { Db } from './db/index.js';
import { tenant } from './tenant.js';

export interface SchoolRef {
  id: string;
  slug: string;
  name: string;
  status: 'active' | 'suspended';
  /** Parent app languages besides English. */
  parentLanguages: string[];
  /** Primary, secondary, tertiary; empty = EakPustak's. */
  colours: string[];
  /** Background of the Light theme (DB check: LIGHT_SHADES). */
  lightShade: string;
}

/** The stored list as named colours, or null when the school has none of its own. */
export const coloursOf = ([primary, secondary, tertiary]: string[]): SchoolColours | null =>
  primary && secondary && tertiary ? { primary, secondary, tertiary } : null;

export const lightShadeOf = (shade: string | undefined) => (shade ?? 'soft') as LightShade;

/** A slug: lower-case letters, digits and inner hyphens, 1–40 chars (matches the DB check). */
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

const TTL_MS = 30_000;

/**
 * Lookup of schools by slug / id (ADR-020). `schools` is a platform table without RLS, so reads
 * work in any context. Cached briefly; suspending a school takes effect within TTL_MS.
 */
export class Schools {
  private cache = new Map<string, { at: number; school: SchoolRef | null }>();

  constructor(private readonly db: Db) {}

  async bySlug(slug: string): Promise<SchoolRef | null> {
    if (!SLUG_RE.test(slug)) return null;
    return this.cached(`slug:${slug}`, () =>
      this.db.school.findFirst({ where: { slug }, select: SELECT }),
    );
  }

  async byId(id: string): Promise<SchoolRef | null> {
    return this.cached(`id:${id}`, () =>
      this.db.school.findFirst({ where: { id }, select: SELECT }),
    );
  }

  invalidate(): void {
    this.cache.clear();
  }

  private async cached(key: string, load: () => Promise<SchoolRef | null>) {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.school;
    const school = await load();
    this.cache.set(key, { at: Date.now(), school });
    return school;
  }
}

const SELECT = {
  id: true,
  slug: true,
  name: true,
  status: true,
  parentLanguages: true,
  colours: true,
  lightShade: true,
} as const;

export interface SchoolHint {
  slug: string | null;
  /** Named by the caller (header or subdomain), not the installation default. */
  explicit: boolean;
}

/**
 * Which school an unauthenticated request means: `X-School` header, then the subdomain of
 * BASE_DOMAIN, then DEFAULT_SCHOOL. Signed-in requests use the token's school instead.
 */
export function schoolHint(req: FastifyRequest, config: Config): SchoolHint {
  const header = req.headers['x-school'];
  if (typeof header === 'string' && header) return { slug: header.toLowerCase(), explicit: true };
  if (config.BASE_DOMAIN) {
    const host = req.hostname.split(':')[0]!.toLowerCase();
    const suffix = `.${config.BASE_DOMAIN}`;
    if (host.endsWith(suffix)) {
      const sub = host.slice(0, -suffix.length);
      if (sub && !sub.includes('.')) return { slug: sub, explicit: true };
    }
  }
  return { slug: config.DEFAULT_SCHOOL || null, explicit: false };
}

/** Creates the school row if missing (platform write). Returns its id. */
export async function ensureSchool(db: Db, slug: string, name: string): Promise<string> {
  if (!SLUG_RE.test(slug)) throw new Error(`Invalid school slug "${slug}"`);
  return tenant.platform(async () => {
    const row = await db.school.upsert({
      where: { slug },
      create: { slug, name },
      update: {},
      select: { id: true },
    });
    return row.id;
  });
}

/** Every school (platform read). */
export function allSchools(db: Db): Promise<Array<{ id: string; name: string }>> {
  return tenant.platform(() =>
    db.school.findMany({ select: { id: true, name: true }, orderBy: { createdAt: 'asc' } }),
  );
}
