import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  ChildHostelSchema,
  HOSTEL_PERMISSIONS as P,
  HostelBedPatchSchema,
  HostelBlockInputSchema,
  HostelHandOverSchema,
  HostelOutingCreateSchema,
  HostelOutingDecideSchema,
  HostelOutingSchema,
  HostelOutingsQuerySchema,
  HostelOutingsSchema,
  HostelRollCallQuerySchema,
  HostelRollCallSaveSchema,
  HostelRollCallSchema,
  HostelRoomInputSchema,
  HostelRoomPatchSchema,
  HostelRoomTypeFeeSchema,
  HostelRoomTypeInputSchema,
  HostelSetupSchema,
  HostelStayCreateSchema,
  HostelStayEndSchema,
  HostelStayMoveSchema,
  HostelStaySchema,
  HostelStaysQuerySchema,
  HostelStaysSchema,
} from '@usms/shared';
import type { FastifyRequest } from 'fastify';
import type { PlatformContext } from '../../../platform/context.js';
import { errors } from '../../../platform/errors/index.js';
import { auditMeta } from '../../../platform/http/meta.js';
import { nightsService } from '../services/nights.service.js';
import { hostelPersonalData } from '../repo/personal-data.js';
import { setupService } from '../services/setup.service.js';
import { staysService } from '../services/stays.service.js';

/** Hostel (hostel.md §6): rooms and beds, stays, night roll-call, outings, parent card. */
export async function hostelRoutes(app: FastifyInstance, ctx: PlatformContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  ctx.personalData.register(hostelPersonalData);
  const setup = setupService(ctx);
  const stays = staysService(ctx);
  const nights = nightsService(ctx);
  const tags = ['hostel'];
  const guard = (perm: string) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [ctx.guards.requirePermission(perm)],
  });
  const anyOf = (...perms: string[]) => ({
    onRequest: [ctx.guards.authenticate],
    preValidation: [
      async (req: FastifyRequest) => {
        if (!req.principal) throw errors.unauthenticated();
        if (!perms.some((p) => req.principal!.permissions.has(p)))
          throw errors.forbidden(perms[0]!);
      },
    ],
  });
  const id = z.object({ id: z.uuid() });
  const ok = z.object({ ok: z.literal(true) });
  const done = { ok: true as const };

  // ---------- setup ----------
  r.get(
    '/setup',
    {
      ...guard(P.setupRead),
      schema: {
        tags,
        summary: 'Blocks, rooms, beds, room types',
        response: { 200: HostelSetupSchema },
      },
    },
    (req) => setup.get(req.principal!),
  );
  r.post(
    '/room-types',
    {
      ...guard(P.setupManage),
      schema: {
        tags,
        summary: 'Add a room type',
        body: HostelRoomTypeInputSchema,
        response: { 201: ok },
      },
    },
    async (req, reply) => {
      await setup.createRoomType(req.body.name, auditMeta(req));
      return reply.code(201).send(done);
    },
  );
  r.put(
    '/room-types/:id',
    {
      ...guard(P.setupManage),
      schema: {
        tags,
        summary: 'Rename a room type',
        params: id,
        body: HostelRoomTypeInputSchema,
        response: { 200: ok },
      },
    },
    async (req) => (await setup.renameRoomType(req.params.id, req.body.name, auditMeta(req)), done),
  );
  r.put(
    '/room-types/:id/fee',
    {
      ...guard(P.feeManage),
      schema: {
        tags,
        summary: 'Monthly hostel fee of a room type',
        params: id,
        body: HostelRoomTypeFeeSchema,
        response: { 200: ok },
      },
    },
    async (req) => (
      await setup.setFee(req.params.id, req.body.monthlyFeePaise, auditMeta(req)),
      done
    ),
  );
  r.post(
    '/blocks',
    {
      ...guard(P.setupManage),
      schema: { tags, summary: 'Add a block', body: HostelBlockInputSchema, response: { 201: ok } },
    },
    async (req, reply) => {
      await setup.saveBlock(null, req.body, auditMeta(req));
      return reply.code(201).send(done);
    },
  );
  r.put(
    '/blocks/:id',
    {
      ...guard(P.setupManage),
      schema: {
        tags,
        summary: 'Change a block',
        params: id,
        body: HostelBlockInputSchema,
        response: { 200: ok },
      },
    },
    async (req) => (await setup.saveBlock(req.params.id, req.body, auditMeta(req)), done),
  );
  r.post(
    '/rooms',
    {
      ...guard(P.setupManage),
      schema: {
        tags,
        summary: 'Add a room with its beds',
        body: HostelRoomInputSchema,
        response: { 201: ok },
      },
    },
    async (req, reply) => {
      await setup.createRoom(req.body, auditMeta(req));
      return reply.code(201).send(done);
    },
  );
  r.put(
    '/rooms/:id',
    {
      ...guard(P.setupManage),
      schema: {
        tags,
        summary: 'Change a room',
        params: id,
        body: HostelRoomPatchSchema,
        response: { 200: ok },
      },
    },
    async (req) => (await setup.updateRoom(req.params.id, req.body, auditMeta(req)), done),
  );
  r.post(
    '/rooms/:id/beds',
    {
      ...guard(P.setupManage),
      schema: { tags, summary: 'Add a bed', params: id, response: { 201: ok } },
    },
    async (req, reply) => {
      await setup.addBed(req.params.id, auditMeta(req));
      return reply.code(201).send(done);
    },
  );
  r.put(
    '/beds/:id',
    {
      ...guard(P.setupManage),
      schema: {
        tags,
        summary: 'Take a bed out of use or back',
        params: id,
        body: HostelBedPatchSchema,
        response: { 200: ok },
      },
    },
    async (req) => (await setup.setBedActive(req.params.id, req.body.active, auditMeta(req)), done),
  );

  // ---------- stays ----------
  r.get(
    '/stays',
    {
      ...guard(P.stayRead),
      schema: {
        tags,
        summary: 'Boarders today, or every stay of a year',
        querystring: HostelStaysQuerySchema,
        response: { 200: HostelStaysSchema },
      },
    },
    (req) => stays.list(req.principal!, req.query),
  );
  r.post(
    '/stays',
    {
      ...guard(P.stayManage),
      schema: {
        tags,
        summary: 'Give a student a bed',
        body: HostelStayCreateSchema,
        response: { 201: HostelStaySchema },
      },
    },
    async (req, reply) => reply.code(201).send(await stays.create(req.body, auditMeta(req))),
  );
  r.post(
    '/stays/:id/move',
    {
      ...guard(P.stayManage),
      schema: {
        tags,
        summary: 'Move to another bed from a night',
        params: id,
        body: HostelStayMoveSchema,
        response: { 200: HostelStaySchema },
      },
    },
    (req) => stays.move(req.params.id, req.body, auditMeta(req)),
  );
  r.post(
    '/stays/:id/end',
    {
      ...guard(P.stayManage),
      schema: {
        tags,
        summary: 'End a stay',
        params: id,
        body: HostelStayEndSchema,
        response: { 200: HostelStaySchema },
      },
    },
    (req) => stays.end(req.params.id, req.body, auditMeta(req)),
  );

  // ---------- roll-call ----------
  r.get(
    '/roll-call',
    {
      ...anyOf(P.rollCallRead, P.rollCallTake),
      schema: {
        tags,
        summary: 'A block’s night roll-call',
        querystring: HostelRollCallQuerySchema,
        response: { 200: HostelRollCallSchema },
      },
    },
    (req) => nights.rollCall(req.principal!, req.query.blockId, req.query.date),
  );
  r.put(
    '/roll-call',
    {
      ...guard(P.rollCallTake),
      schema: {
        tags,
        summary: 'Save the roll-call; absentees flagged',
        body: HostelRollCallSaveSchema,
        response: { 200: HostelRollCallSchema },
      },
    },
    (req) => nights.saveRollCall(req.principal!, req.body, auditMeta(req)),
  );

  // ---------- outings ----------
  r.get(
    '/outings',
    {
      ...guard(P.outingRead),
      schema: {
        tags,
        summary: 'Outings to approve, today, out',
        querystring: HostelOutingsQuerySchema,
        response: { 200: HostelOutingsSchema },
      },
    },
    (req) => nights.outings(req.principal!, req.query.view),
  );
  r.post(
    '/outings',
    {
      ...anyOf(P.outingApprove, P.outingRequest),
      schema: {
        tags,
        summary: 'Ask for (parent) or enter (warden) an outing',
        body: HostelOutingCreateSchema,
        response: { 201: HostelOutingSchema },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await nights.createOuting(req.principal!, req.body, auditMeta(req))),
  );
  r.post(
    '/outings/:id/decide',
    {
      ...guard(P.outingApprove),
      schema: {
        tags,
        summary: 'Approve or refuse',
        params: id,
        body: HostelOutingDecideSchema,
        response: { 200: HostelOutingSchema },
      },
    },
    (req) => nights.decide(req.params.id, req.body.decision, req.body.note ?? null, auditMeta(req)),
  );
  r.post(
    '/outings/:id/cancel',
    {
      ...anyOf(P.outingApprove, P.outingRequest),
      schema: {
        tags,
        summary: 'Cancel before leaving',
        params: id,
        response: { 200: HostelOutingSchema },
      },
    },
    (req) => nights.cancel(req.principal!, req.params.id, auditMeta(req)),
  );
  r.post(
    '/outings/:id/out',
    {
      ...guard(P.outingGate),
      schema: {
        tags,
        summary: 'Hand over at the gate',
        params: id,
        body: HostelHandOverSchema,
        response: { 200: HostelOutingSchema },
      },
    },
    (req) => nights.handOver(req.params.id, req.body.handedTo, auditMeta(req)),
  );
  r.post(
    '/outings/:id/back',
    {
      ...guard(P.outingGate),
      schema: {
        tags,
        summary: 'Back in the hostel',
        params: id,
        response: { 200: HostelOutingSchema },
      },
    },
    (req) => nights.back(req.params.id, auditMeta(req)),
  );

  r.get(
    '/children/:studentId',
    {
      ...guard(P.childRead),
      schema: {
        tags,
        summary: 'A parent’s child: bed and outings',
        params: z.object({ studentId: z.uuid() }),
        response: { 200: ChildHostelSchema },
      },
    },
    (req) => nights.child(req.principal!, req.params.studentId),
  );
}
