import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PlatformContext } from '../../../platform/context.js';
import { EXT } from '../services/sniff.js';

/**
 * GET /api/v1/files/:id?exp&sig[&dl=1] — the only way file bytes leave the server.
 * No bearer token: the HMAC signature *is* the permission, issued by the owning module after
 * its own permission and scope checks, and valid for 5 minutes.
 */
export async function filesRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.get(
    '/files/:id',
    {
      schema: {
        tags: ['files'],
        summary: 'Download a file through a signed, short-lived link',
        params: z.object({ id: z.uuid() }),
        querystring: z.object({
          s: z.uuid(),
          exp: z.coerce.number().int(),
          sig: z.string().min(10).max(100),
          dl: z.literal('1').optional(),
        }),
      },
    },
    async (req, reply) => {
      const { row, data } = await ctx.files.open(
        req.query.s,
        req.params.id,
        req.query.exp,
        req.query.sig,
        req.query.dl === '1',
      );
      const name = `${row.originalName.replace(/\.[^.]+$/, '')}.${EXT[row.mime] ?? 'bin'}`.replace(
        /"/g,
        '',
      );
      return (
        reply
          .header('content-type', row.mime)
          .header('content-length', String(row.size))
          .header('x-content-type-options', 'nosniff')
          .header('cache-control', 'private, max-age=300')
          // The phone app shows photos and logos from another origin; the signature is the check.
          .header('cross-origin-resource-policy', 'cross-origin')
          .header(
            'content-security-policy',
            "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
          )
          .header(
            'content-disposition',
            `${req.query.dl === '1' ? 'attachment' : 'inline'}; filename="${encodeURIComponent(name)}"`,
          )
          .send(data)
      );
    },
  );
}
