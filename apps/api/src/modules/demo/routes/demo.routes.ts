import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PlatformContext } from '../../../platform/context.js';
import { thoughtFor } from '../services/thoughts.js';

const ThoughtSchema = z.object({
  verse: z.string(),
  transliteration: z.string(),
  meaning: z.string().nullable(),
  source: z.string(),
  date: z.string(),
});

export async function demoRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.get(
    '/thought',
    {
      onRequest: [ctx.guards.authenticate],
      preValidation: [ctx.guards.requirePermission('demo:thought:read')],
      schema: { tags: ['demo'], summary: "Today's thought", response: { 200: ThoughtSchema } },
    },
    async () => {
      const now = new Date();
      const t = thoughtFor(now);
      return {
        ...t,
        meaning: ctx.registry.flag('demo.show_translation') ? t.meaning : null,
        date: now.toISOString().slice(0, 10),
      };
    },
  );
}
