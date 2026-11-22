import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { ModuleRegistry } from './registry/registry.js';
import type { Guards } from './auth/guards.js';
import type { Principal } from './context.js';

export const SearchHitSchema = z.object({
  /** e.g. "student", "staff" */
  type: z.string(),
  id: z.string(),
  title: z.string(),
  subtitle: z.string().nullable(),
  /** In-app path to open, e.g. /students/<id>. */
  path: z.string(),
  /** Short-lived signed photo link, if any. */
  imageUrl: z.string().nullable(),
});
export type SearchHit = z.infer<typeof SearchHitSchema>;

/** A module's search: must apply the caller's permissions and scopes itself. */
export type SearchProvider = (who: Principal, q: string, limit: number) => Promise<SearchHit[]>;

/**
 * Global search (API.md `GET /search`). Modules register providers; only enabled modules are
 * asked, so switched-off features never show up in results.
 */
export class Search {
  private providers = new Map<string, SearchProvider>();
  constructor(private readonly registry: ModuleRegistry) {}

  provide(moduleKey: string, fn: SearchProvider) {
    this.providers.set(moduleKey, fn);
  }

  async run(who: Principal, q: string, limit = 5) {
    const entries = [...this.providers].filter(([key]) => this.registry.isEnabled(key));
    const groups = await Promise.all(entries.map(([, fn]) => fn(who, q, limit).catch(() => [])));
    return groups.flat();
  }
}

export function searchRoutes(search: Search, guards: Guards) {
  return async (app: FastifyInstance) => {
    app.withTypeProvider<ZodTypeProvider>().get(
      '/api/v1/search',
      {
        onRequest: [guards.authenticate],
        schema: {
          tags: ['system'],
          summary: 'Search students, staff… (only what the caller may see)',
          querystring: z.object({ q: z.string().trim().min(2).max(60) }),
          response: { 200: z.object({ data: z.array(SearchHitSchema) }) },
        },
      },
      async (req) => ({ data: await search.run(req.principal!, req.query.q) }),
    );
  };
}
