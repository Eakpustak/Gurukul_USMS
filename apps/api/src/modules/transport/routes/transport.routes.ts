import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  TRANSPORT_PERMISSIONS as P,
  TransportFaresPutSchema,
  TransportOverviewSchema,
  TransportRouteCreateSchema,
  TransportRoutePatchSchema,
  TransportRouteSchema,
  TransportSettingsPutSchema,
  TransportSettingsSchema,
  TransportStopsPutSchema,
  TransportVehicleCreateSchema,
  TransportVehiclePatchSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { transportPersonalData } from '../repo/personal-data.js';
import { transportService } from '../services/transport.service.js';
import { ridersRoutes } from './riders.routes.js';

export async function transportRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(transportPersonalData);
  const svc = transportService(ctx);
  const tags = ['transport'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const id = z.object({ id: z.uuid() });
  await ridersRoutes(app, ctx);

  r.get(
    '',
    {
      ...guard(P.read),
      schema: {
        tags,
        summary: 'Routes with stops, vehicles and the fare rule',
        response: { 200: TransportOverviewSchema },
      },
    },
    (req) => svc.overview(req.principal!),
  );

  r.put(
    '/settings',
    {
      ...guard(P.fares),
      schema: {
        tags,
        summary: 'Choose how the monthly transport fare is decided',
        body: TransportSettingsPutSchema,
        response: { 200: TransportSettingsSchema },
      },
    },
    (req) => svc.putSettings(req.body, auditMeta(req)),
  );

  r.put(
    '/fares',
    {
      ...guard(P.fares),
      schema: {
        tags,
        summary: 'Set monthly fares per route and per stop',
        body: TransportFaresPutSchema,
        response: { 200: z.object({ changed: z.number().int() }) },
      },
    },
    (req) => svc.putFares(req.body, auditMeta(req)),
  );

  r.post(
    '/vehicles',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Add a vehicle',
        body: TransportVehicleCreateSchema,
        response: { 201: z.object({ id: z.uuid() }) },
      },
    },
    async (req, reply) =>
      reply.code(201).send({ id: await svc.createVehicle(req.body, auditMeta(req)) }),
  );

  r.patch(
    '/vehicles/:id',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Change or switch off a vehicle',
        params: id,
        body: TransportVehiclePatchSchema,
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      await svc.updateVehicle(req.params.id, req.body, auditMeta(req));
      return reply.code(204).send(null);
    },
  );

  r.post(
    '/routes',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Add a route',
        body: TransportRouteCreateSchema,
        response: { 201: TransportRouteSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.createRoute(req.body, auditMeta(req))),
  );

  r.patch(
    '/routes/:id',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Change or switch off a route',
        params: id,
        body: TransportRoutePatchSchema,
        response: { 200: TransportRouteSchema },
      },
    },
    (req) => svc.updateRoute(req.params.id, req.body, auditMeta(req)),
  );

  r.put(
    '/routes/:id/stops',
    {
      ...guard(P.manage),
      schema: {
        tags,
        summary: 'Save a route’s stops in order with their times',
        params: id,
        body: TransportStopsPutSchema,
        response: { 200: TransportRouteSchema },
      },
    },
    (req) => svc.putStops(req.params.id, req.body, auditMeta(req)),
  );
}
