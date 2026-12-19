import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  AppVersionQuerySchema,
  AppVersionSchema,
  compareVersions,
  MobileSchoolSchema,
  SchoolCodeSchema,
} from '@usms/shared';
import type { PlatformContext } from '../platform/context.js';
import { errors } from '../platform/errors/index.js';
import { coloursOf, lightShadeOf } from '../platform/schools.js';
import { tenant } from '../platform/tenant.js';

/**
 * What the phone app asks before anyone signs in (ADR-030): which school a code means, and
 * whether the app itself is too old. Public, so nothing here is more than a sign-in page shows.
 */
export function mobileRoutes(ctx: PlatformContext, logoUrl: () => Promise<string | null>) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();

    r.post(
      '/api/v1/mobile/schools/resolve',
      {
        // Many families share one mobile-network address, but codes mustn't be guessed in bulk.
        config: {
          rateLimit: { max: ctx.config.AUTH_RATE_LIMIT_PER_MIN * 3, timeWindow: '1 minute' },
        },
        schema: {
          tags: ['mobile'],
          summary: 'The school a code belongs to (unknown and paused schools answer the same)',
          security: [],
          body: SchoolCodeSchema,
          response: { 200: MobileSchoolSchema },
        },
      },
      async (req) => {
        const school = await ctx.schools.bySlug(req.body.code);
        if (!school || school.status !== 'active') throw errors.notFound('School');
        return {
          slug: school.slug,
          name: school.name,
          logoUrl: await tenant.run(school.id, logoUrl),
          colours: coloursOf(school.colours),
          lightShade: lightShadeOf(school.lightShade),
        };
      },
    );

    r.get(
      '/api/v1/app-version',
      {
        schema: {
          tags: ['mobile'],
          summary: 'Newest and oldest supported app version, and what the asking app should do',
          security: [],
          querystring: AppVersionQuerySchema,
          response: { 200: AppVersionSchema },
        },
      },
      async (req) => {
        const { platform, version } = req.query;
        const v = await tenant.platform(() =>
          ctx.db.platformAppVersion.findUnique({ where: { platform } }),
        );
        if (!v) return { latest: null, minimum: null, storeUrl: null, update: 'none' as const };
        const older = (than: string) => version !== undefined && compareVersions(version, than) < 0;
        return {
          latest: v.latest,
          minimum: v.minimum,
          storeUrl: v.storeUrl,
          update: older(v.minimum)
            ? ('required' as const)
            : older(v.latest)
              ? ('optional' as const)
              : ('none' as const),
        };
      },
    );
  };
}
