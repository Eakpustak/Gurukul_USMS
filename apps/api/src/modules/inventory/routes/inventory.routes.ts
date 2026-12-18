import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  INVENTORY_PERMISSIONS as P,
  InventoryAssetCreateSchema,
  InventoryAssetSchema,
  InventoryAssetsQuerySchema,
  InventoryAssetsSchema,
  InventoryAssetUpdateSchema,
  InventoryCountSchema,
  InventoryDecideSchema,
  InventoryDisposeSchema,
  InventoryIssueSchema,
  InventoryItemInputSchema,
  InventoryItemsQuerySchema,
  InventoryItemsSchema,
  InventoryMovementSchema,
  InventoryMovementsQuerySchema,
  InventoryMovementsSchema,
  InventoryStaffSchema,
  InventoryStockInSchema,
} from '@usms/shared';
import type { PlatformContext } from '../../../platform/context.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { findActiveStaff } from '../../staff/index.js';
import { inventoryService } from '../services/inventory.service.js';

/** The store and the asset register (inventory.md §6). */
export async function inventoryRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const svc = inventoryService(ctx);
  const tags = ['inventory'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const id = z.object({ id: z.uuid() });
  const ok = z.object({ ok: z.literal(true) });

  r.get(
    '/items',
    {
      ...guard(P.stockRead),
      schema: {
        tags,
        summary: 'Store items with stock',
        querystring: InventoryItemsQuerySchema,
        response: { 200: InventoryItemsSchema },
      },
    },
    (req) => svc.items(req.principal!, req.query),
  );
  r.post(
    '/items',
    {
      ...guard(P.stockManage),
      schema: {
        tags,
        summary: 'Add an item',
        body: InventoryItemInputSchema,
        response: { 201: ok },
      },
    },
    async (req, reply) => {
      await svc.saveItem(null, req.body, auditMeta(req));
      return reply.code(201).send({ ok: true as const });
    },
  );
  r.put(
    '/items/:id',
    {
      ...guard(P.stockManage),
      schema: {
        tags,
        summary: 'Change an item',
        params: id,
        body: InventoryItemInputSchema,
        response: { 200: ok },
      },
    },
    async (req) => {
      await svc.saveItem(req.params.id, req.body, auditMeta(req));
      return { ok: true as const };
    },
  );
  r.get(
    '/movements',
    {
      ...guard(P.stockRead),
      schema: {
        tags,
        summary: 'Stock in, issues and counts (latest first)',
        querystring: InventoryMovementsQuerySchema,
        response: { 200: InventoryMovementsSchema },
      },
    },
    (req) => svc.movements(req.query),
  );
  r.post(
    '/stock-in',
    {
      ...guard(P.stockManage),
      schema: {
        tags,
        summary: 'A purchase into the store',
        body: InventoryStockInSchema,
        response: { 201: InventoryMovementSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.stockIn(req.body, auditMeta(req))),
  );
  r.post(
    '/issue',
    {
      ...guard(P.stockManage),
      schema: {
        tags,
        summary: 'Issue to staff or a room; 409 not_enough',
        body: InventoryIssueSchema,
        response: { 201: InventoryMovementSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.issue(req.body, auditMeta(req))),
  );
  r.post(
    '/count',
    {
      ...guard(P.stockManage),
      schema: {
        tags,
        summary: 'Stock-take: more goes in, less waits for the principal',
        body: InventoryCountSchema,
        response: { 201: InventoryMovementSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.count(req.body, auditMeta(req))),
  );
  r.post(
    '/write-offs/:id/decide',
    {
      ...guard(P.writeOffApprove),
      schema: {
        tags,
        summary: 'Approve or refuse a write-off',
        params: id,
        body: InventoryDecideSchema,
        response: { 200: InventoryMovementSchema },
      },
    },
    (req) =>
      svc.decideWriteOff(
        req.principal!,
        req.params.id,
        req.body.decision,
        req.body.note ?? null,
        auditMeta(req),
      ),
  );

  r.get(
    '/staff',
    {
      ...guard(P.stockRead),
      schema: {
        tags,
        summary: 'Current staff to issue to or make custodian',
        querystring: z.object({ q: z.string().max(60).default('') }),
        response: { 200: InventoryStaffSchema },
      },
    },
    async (req) => ({
      data: (await findActiveStaff(ctx.db, req.query.q, 10)).map((c) => ({
        id: c.id,
        name: c.name,
        detail: [c.designation, c.employeeCode].filter(Boolean).join(' · ') || null,
      })),
    }),
  );
  r.get(
    '/assets',
    {
      ...guard(P.assetRead),
      schema: {
        tags,
        summary: 'The asset register',
        querystring: InventoryAssetsQuerySchema,
        response: { 200: InventoryAssetsSchema },
      },
    },
    (req) => svc.assets(req.principal!, req.query),
  );
  r.post(
    '/assets',
    {
      ...guard(P.assetManage),
      schema: {
        tags,
        summary: 'Add an asset',
        body: InventoryAssetCreateSchema,
        response: { 201: InventoryAssetSchema },
      },
    },
    async (req, reply) => reply.code(201).send(await svc.createAsset(req.body, auditMeta(req))),
  );
  r.put(
    '/assets/:id',
    {
      ...guard(P.assetManage),
      schema: {
        tags,
        summary: 'Move, custodian, condition',
        params: id,
        body: InventoryAssetUpdateSchema,
        response: { 200: InventoryAssetSchema },
      },
    },
    (req) => svc.updateAsset(req.params.id, req.body, auditMeta(req)),
  );
  r.post(
    '/assets/:id/dispose',
    {
      ...guard(P.assetManage),
      schema: {
        tags,
        summary: 'Ask to dispose of an asset',
        params: id,
        body: InventoryDisposeSchema,
        response: { 200: InventoryAssetSchema },
      },
    },
    (req) => svc.askDispose(req.params.id, req.body.reason, auditMeta(req)),
  );
  r.post(
    '/assets/:id/decide',
    {
      ...guard(P.writeOffApprove),
      schema: {
        tags,
        summary: 'Approve or refuse a disposal',
        params: id,
        body: InventoryDecideSchema,
        response: { 200: InventoryAssetSchema },
      },
    },
    (req) =>
      svc.decideDispose(
        req.principal!,
        req.params.id,
        req.body.decision,
        req.body.note ?? null,
        auditMeta(req),
      ),
  );
}
