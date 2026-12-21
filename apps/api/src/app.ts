import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import cors, { type FastifyCorsOptions } from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { randomUUID } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import type { Config } from './platform/config/index.js';
import type { Db } from './platform/db/index.js';
import type { Manifest, PlatformContext } from './platform/context.js';
import { loggerOptions } from './platform/logger/index.js';
import { registerErrorHandling } from './platform/errors/index.js';
import { healthRoutes } from './platform/http/health.js';
import { rateLimitKey } from './platform/http/rate-key.js';
import { ModuleRegistry } from './platform/registry/registry.js';
import { Scopes } from './platform/auth/scopes.js';
import { Search, searchRoutes } from './platform/search.js';
import { Imports } from './platform/imports.js';
import { createFiles, type Files } from './modules/core-files/index.js';
import { createGuards } from './platform/auth/guards.js';
import { createJwt } from './platform/auth/jwt.js';
import { EventBus } from './platform/events/bus.js';
import { Scheduler } from './platform/scheduler/scheduler.js';
import { SseHub } from './platform/sse/hub.js';
import { manifests as defaultManifests } from './modules/_registry.gen.js';
import { createAuditWriter } from './modules/core-audit/index.js';
import { createPrincipalLoader } from './modules/core-rbac/index.js';
import { schoolHint, Schools } from './platform/schools.js';
import { tenant } from './platform/tenant.js';
import { createSecrets } from './platform/secrets.js';
import { PersonalData } from './platform/personal-data.js';
import { SetupGuide } from './platform/setup.js';
import { Services } from './platform/services.js';
import { BillingAccess } from './platform/billing-access.js';
import { Messaging } from './platform/messaging.js';
import { mobileRoutes } from './mobile/routes.js';
import { schoolLogoUrl } from './modules/core-settings/index.js';
import { platformAdminRoutes } from './platform-admin/routes.js';
import { raiseDueInvoices, raiseUsageInvoices } from './platform-admin/invoices.js';
import { purgeDeletedSchools } from './platform-admin/service.js';

type CorsDone = (err: Error | null, options?: FastifyCorsOptions) => void;

export interface BuildOptions {
  config: Config;
  db: Db;
  manifests?: Manifest[];
}

/** Composition root. Pure wiring — no I/O until `ctx.registry.sync()` / `app.listen()`. */
export async function buildApp({
  config,
  db,
  manifests = defaultManifests,
}: BuildOptions): Promise<{
  app: FastifyInstance;
  ctx: PlatformContext;
}> {
  const app = Fastify({
    logger: loggerOptions(config),
    genReqId: (req) => {
      const incoming = req.headers['x-request-id'];
      return typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : uuidv7();
    },
    // Our own proxies (nginx, Docker) sit on private addresses. What else X-Forwarded-For says was
    // typed by the caller, and believing it would let them dodge the sign-in limits.
    trustProxy: ['loopback', 'linklocal', 'uniquelocal'],
    bodyLimit: 1_048_576,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet, { contentSecurityPolicy: config.apiDocs ? false : undefined });
  // @fastify/cors defaults to GET,HEAD,POST; the API also saves with PUT/PATCH/DELETE.
  const methods = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];
  const webOrigins = { origin: config.CORS_ORIGINS, credentials: true, methods };
  // The phone app signs in with tokens: allowed to call, never with cookies (ADR-030).
  const appOrigins = {
    origin: config.APP_ORIGINS,
    credentials: false,
    methods,
    exposedHeaders: ['content-disposition', 'retry-after', 'x-request-id'],
  };
  await app.register(cors, () => (req: FastifyRequest, done: CorsDone) => {
    const { origin } = req.headers;
    const isApp =
      !!origin && config.APP_ORIGINS.includes(origin) && !config.CORS_ORIGINS.includes(origin);
    done(null, isApp ? appOrigins : webOrigins);
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    global: true,
    max: config.API_RATE_LIMIT_PER_MIN,
    timeWindow: '1 minute',
    keyGenerator: rateLimitKey,
    // Health checks must answer even when an address is over its limit.
    allowList: (req) => req.url === '/health' || req.url === '/ready',
  });
  app.addHook('onSend', async (req, reply) => {
    reply.header('x-request-id', req.id);
    // Personal data isn't kept in a browser's or phone's cache; files and streams say their own.
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
  });

  // Tenant scope (ADR-020): every request runs in a school context that starts empty (sees no
  // school rows). An unauthenticated request takes its school from the hint (header, subdomain,
  // DEFAULT_SCHOOL); `authenticate` then replaces it with the token's school.
  const schools = new Schools(db);
  app.addHook('onRequest', (_req, _reply, done) => {
    tenant.enterRequest({ schoolId: null }, done);
  });
  app.addHook('onRequest', async (req) => {
    const hint = schoolHint(req, config);
    req.schoolHint = hint;
    if (!hint.slug) return;
    const school = await schools.bySlug(hint.slug);
    if (school?.status === 'active') tenant.store()!.schoolId = school.id;
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: { title: 'EakPustak Gurukul API', version: '0.1.0' },
      components: {
        securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      },
      security: [{ bearer: [] }],
    },
    transform: jsonSchemaTransform,
  });
  if (config.apiDocs) await app.register(swaggerUi, { routePrefix: '/api/docs' });

  registerErrorHandling(app);

  const registry = new ModuleRegistry(manifests, db);
  const secrets = createSecrets(config);
  const billing = new BillingAccess(db, registry);
  const jwt = createJwt(config.JWT_SECRET, config.ACCESS_TOKEN_TTL_SEC);
  const guards = createGuards({
    jwt,
    registry,
    schools,
    billing,
    secrets,
    loadPrincipal: createPrincipalLoader(db, registry),
  });
  const ctx: PlatformContext = {
    instanceId: randomUUID(),
    config,
    db,
    registry,
    audit: createAuditWriter(),
    events: new EventBus(db, registry),
    scheduler: new Scheduler(db, registry, billing),
    sse: new SseHub(),
    guards,
    scopes: new Scopes(),
    files: undefined as unknown as Files,
    search: new Search(registry),
    imports: new Imports(),
    schools,
    secrets,
    setup: new SetupGuide(registry),
    personalData: new PersonalData(),
    services: new Services(db, secrets),
    messaging: new Messaging(db),
    billing,
  };
  ctx.files = createFiles(ctx);

  await app.register(healthRoutes(db));
  await app.register(searchRoutes(ctx.search, guards));
  // Platform console (ADR-025): operators manage schools, never a school's data.
  await app.register(platformAdminRoutes(ctx));
  await app.register(mobileRoutes(ctx, () => schoolLogoUrl(ctx)));
  ctx.scheduler.everyTick('platform.purge-deleted-schools', (now) => purgeDeletedSchools(ctx, now));
  ctx.scheduler.everyTick('platform.billing.raise-invoices', (now) => raiseDueInvoices(ctx, now));
  ctx.scheduler.everyTick('platform.billing.raise-usage-invoices', (now) =>
    raiseUsageInvoices(ctx, now),
  );
  ctx.scheduler.everyTick('platform.billing.access', () => billing.reload());

  // Every module's routes are always mounted; non-core ones are wrapped with requireModule
  // so a disabled module answers 403 MODULE_DISABLED (MODULES.md §3, defence in depth).
  for (const key of registry.order) {
    const m = registry.get(key)!;
    if (!m.routes) continue;
    const routes = m.routes;
    await app.register(
      async (scope) => {
        if (!m.locked) {
          scope.addHook('preValidation', guards.requireModule(m.key));
          scope.addHook('preValidation', guards.requireWritable(m.key));
        }
        await routes(scope, ctx);
      },
      { prefix: m.prefix ?? `/api/v1/${m.key}` },
    );
  }

  app.addHook('onClose', async () => {
    ctx.events.stop();
    ctx.scheduler.stop();
    ctx.sse.close();
  });

  return { app, ctx };
}
