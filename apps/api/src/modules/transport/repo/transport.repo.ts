import type { Db, Prisma } from '../../../platform/db/index.js';

type Q = Db | Prisma.TransactionClient;

/** Prisma queries for the transport tables (`tra_*`). */
export const transportRepo = {
  settings(db: Q) {
    return db.transportSettings.findFirst();
  },
  async putSettings(
    tx: Q,
    data: { fareBasis: string; flatFarePaise: number | null; updatedBy: string | null },
  ) {
    const row = await tx.transportSettings.findFirst({ select: { id: true } });
    return row
      ? tx.transportSettings.update({ where: { id: row.id }, data })
      : tx.transportSettings.create({ data });
  },
  vehicles(db: Q) {
    return db.transportVehicle.findMany({ orderBy: [{ active: 'desc' }, { number: 'asc' }] });
  },
  vehicle(db: Q, id: string) {
    return db.transportVehicle.findUnique({ where: { id } });
  },
  createVehicle(tx: Q, data: Prisma.TransportVehicleUncheckedCreateInput) {
    return tx.transportVehicle.create({ data });
  },
  updateVehicle(tx: Q, id: string, data: Prisma.TransportVehicleUncheckedUpdateInput) {
    return tx.transportVehicle.update({ where: { id }, data });
  },
  routes(db: Q) {
    return db.transportRoute.findMany({
      include: {
        stops: { orderBy: { position: 'asc' } },
        vehicle: { select: { number: true } },
      },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    });
  },
  route(db: Q, id: string) {
    return db.transportRoute.findUnique({
      where: { id },
      include: {
        stops: { orderBy: { position: 'asc' } },
        vehicle: { select: { number: true } },
      },
    });
  },
  createRoute(tx: Q, data: Prisma.TransportRouteUncheckedCreateInput) {
    return tx.transportRoute.create({ data });
  },
  updateRoute(tx: Q, id: string, data: Prisma.TransportRouteUncheckedUpdateInput) {
    return tx.transportRoute.update({ where: { id }, data });
  },
  /** Spans on a route in the given years that haven't ended before `day` (switching off). */
  ridersFrom(db: Q, routeId: string, yearIds: string[], day: string) {
    const d = new Date(`${day}T00:00:00Z`);
    return db.transportRider.count({
      where: { routeId, yearId: { in: yearIds }, OR: [{ endsOn: null }, { endsOn: { gte: d } }] },
    });
  },
  /** Replaces a route's stops: keeps listed ids, adds new ones, removes the rest. */
  async putStops(
    tx: Prisma.TransactionClient,
    routeId: string,
    stops: Array<{ id?: string; name: string; pickupTime: string; dropTime: string }>,
    by: string | null,
  ) {
    const keep = stops.filter((s) => s.id).map((s) => s.id!);
    await tx.transportStop.deleteMany({ where: { routeId, id: { notIn: keep } } });
    for (const [position, s] of stops.entries()) {
      const data = {
        name: s.name,
        position,
        pickupTime: s.pickupTime,
        dropTime: s.dropTime,
        updatedBy: by,
      };
      if (s.id) await tx.transportStop.update({ where: { id: s.id }, data });
      else await tx.transportStop.create({ data: { ...data, routeId } });
    }
  },
  stopsOf(db: Q, routeId: string) {
    return db.transportStop.findMany({ where: { routeId }, orderBy: { position: 'asc' } });
  },
  stopsByIds(db: Q, ids: string[]) {
    return db.transportStop.findMany({ where: { id: { in: ids } } });
  },
  setRouteFare(tx: Q, id: string, farePaise: number | null, by: string | null) {
    return tx.transportRoute.update({ where: { id }, data: { farePaise, updatedBy: by } });
  },
  setStopFare(tx: Q, id: string, farePaise: number | null, by: string | null) {
    return tx.transportStop.update({ where: { id }, data: { farePaise, updatedBy: by } });
  },
};
