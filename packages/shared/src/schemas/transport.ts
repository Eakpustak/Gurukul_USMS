import { z } from 'zod';
import { IndianMobileSchema } from './students.js';

/** Transport (docs/modules/transport.md). */
export const TRANSPORT_PERMISSIONS = {
  /** See routes, stops, vehicles and fares (principal, office, accountant, transport in-charge). */
  read: 'transport:route:read',
  /** Keep routes, stops and vehicles (principal, office, transport in-charge). */
  manage: 'transport:route:manage',
  /** Choose the fare rule and set fares (principal, accountant). */
  fares: 'transport:fare:manage',
} as const;

export const FARE_BASES = ['stop', 'route', 'flat'] as const;
export type FareBasis = (typeof FARE_BASES)[number];
export const FARE_BASIS_LABEL: Record<FareBasis, string> = {
  stop: 'A fare for each stop',
  route: 'One fare for each route',
  flat: 'The same fare for everyone',
};
export const VEHICLE_KINDS = ['bus', 'van', 'other'] as const;
export type VehicleKind = (typeof VEHICLE_KINDS)[number];
export const VEHICLE_KIND_LABEL: Record<VehicleKind, string> = {
  bus: 'Bus',
  van: 'Van',
  other: 'Other',
};

const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');
/** Monthly fare: up to ₹1,00,000. */
const FareSchema = z
  .number()
  .int('Whole paise')
  .min(1, 'At least ₹0.01')
  .max(10_000_000, 'Up to ₹1,00,000 a month');
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Up to ${max} characters`)
    .transform((x) => x.replace(/\s+/g, ' ') || null);
const optionalPhone = z
  .union([IndianMobileSchema, z.literal('').transform(() => null)])
  .nullable()
  .optional();

export const TransportStopSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  position: z.number().int(),
  pickupTime: z.string(),
  dropTime: z.string(),
  farePaise: z.number().int().nullable(),
});
export type TransportStop = z.infer<typeof TransportStopSchema>;

export const TransportVehicleSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  kind: z.enum(VEHICLE_KINDS),
  seats: z.number().int(),
  driverName: z.string().nullable(),
  driverPhone: z.string().nullable(),
  attendantName: z.string().nullable(),
  attendantPhone: z.string().nullable(),
  active: z.boolean(),
  note: z.string().nullable(),
  /** Active routes it runs. */
  routes: z.array(z.string()),
});
export type TransportVehicle = z.infer<typeof TransportVehicleSchema>;

export const TransportRouteSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  vehicleId: z.uuid().nullable(),
  vehicleNumber: z.string().nullable(),
  farePaise: z.number().int().nullable(),
  active: z.boolean(),
  note: z.string().nullable(),
  stops: z.array(TransportStopSchema),
});
export type TransportRoute = z.infer<typeof TransportRouteSchema>;

export const TransportSettingsSchema = z.object({
  fareBasis: z.enum(FARE_BASES),
  flatFarePaise: z.number().int().nullable(),
});

export const TransportOverviewSchema = z.object({
  settings: TransportSettingsSchema,
  routes: z.array(TransportRouteSchema),
  vehicles: z.array(TransportVehicleSchema),
  canManage: z.boolean(),
  canFares: z.boolean(),
});
export type TransportOverview = z.infer<typeof TransportOverviewSchema>;

export const TransportSettingsPutSchema = z
  .object({ fareBasis: z.enum(FARE_BASES), flatFarePaise: FareSchema.nullable().optional() })
  .refine((b) => b.fareBasis !== 'flat' || b.flatFarePaise, {
    path: ['flatFarePaise'],
    message: 'Enter the monthly fare',
  });

const vehicleFields = {
  number: z
    .string()
    .trim()
    .min(3, 'At least 3 characters')
    .max(20, 'Up to 20 characters')
    .transform((x) => x.toUpperCase().replace(/\s+/g, ' ')),
  kind: z.enum(VEHICLE_KINDS),
  seats: z.number().int('Whole seats').min(1, 'At least 1').max(100, 'Up to 100'),
  driverName: text(80).nullable().optional(),
  driverPhone: optionalPhone,
  attendantName: text(80).nullable().optional(),
  attendantPhone: optionalPhone,
  note: text(300).nullable().optional(),
};
export const TransportVehicleCreateSchema = z.object(vehicleFields);
export const TransportVehiclePatchSchema = z
  .object({ ...vehicleFields, active: z.boolean() })
  .partial();

const routeName = z.string().trim().min(2, 'At least 2 characters').max(60, 'Up to 60 characters');
export const TransportRouteCreateSchema = z.object({
  name: routeName,
  vehicleId: z.uuid().nullable().optional(),
  note: text(300).nullable().optional(),
});
export const TransportRoutePatchSchema = z
  .object({
    name: routeName,
    vehicleId: z.uuid().nullable(),
    note: text(300).nullable(),
    active: z.boolean(),
  })
  .partial();

export const TransportStopsPutSchema = z.object({
  stops: z
    .array(
      z.object({
        id: z.uuid().optional(),
        name: z.string().trim().min(2, 'At least 2 characters').max(80, 'Up to 80 characters'),
        pickupTime: TimeSchema,
        dropTime: TimeSchema,
      }),
    )
    .max(60, 'Up to 60 stops'),
});

export const TransportFaresPutSchema = z.object({
  routes: z.array(z.object({ routeId: z.uuid(), farePaise: FareSchema.nullable() })).max(200),
  stops: z.array(z.object({ stopId: z.uuid(), farePaise: FareSchema.nullable() })).max(5000),
});
