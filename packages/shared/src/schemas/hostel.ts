import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

/** Hostel (docs/modules/hostel.md): rooms and beds, stays, night roll-call, outings. */
export const HOSTEL_PERMISSIONS = {
  /** See blocks, rooms, beds and room types. */
  setupRead: 'hostel:setup:read',
  /** Add and change blocks, rooms, beds and room types. */
  setupManage: 'hostel:setup:manage',
  /** Set each room type's monthly fee (§13 (2)). */
  feeManage: 'hostel:fee:manage',
  /** Who sleeps where. */
  stayRead: 'hostel:stay:read',
  /** Give, move and end beds. */
  stayManage: 'hostel:stay:manage',
  /** See night roll-calls. */
  rollCallRead: 'hostel:rollcall:read',
  /** Take the night roll-call (§13 (4)). */
  rollCallTake: 'hostel:rollcall:take',
  /** Told when a boarder is missing at the night roll-call (principal). */
  rollCallAlert: 'hostel:rollcall:alert',
  /** See outings. */
  outingRead: 'hostel:outing:read',
  /** Enter outings for a boarder and approve or refuse them (§13 (5)). */
  outingApprove: 'hostel:outing:approve',
  /** Hand a boarder over at the gate and note the return (§13 (6)). */
  outingGate: 'hostel:outing:gate',
  /** Parents: their child's room and outings (own children). */
  childRead: 'hostel:child:read',
  /** Parents: ask for an outing or home visit (own children). */
  outingRequest: 'hostel:outing:request',
} as const;

const squash = (s: string) => s.trim().replace(/\s+/g, ' ');
const name = (max: number, what = 'Enter a name') =>
  z
    .string()
    .transform(squash)
    .pipe(z.string().min(1, what).max(max, `Up to ${max} characters`));
const opt = (max: number) =>
  z
    .string()
    .transform(squash)
    .pipe(z.string().max(max, `Up to ${max} characters`))
    .transform((s) => s || null)
    .nullable()
    .optional();
const Reason = z
  .string()
  .transform(squash)
  .pipe(z.string().min(3, 'At least 3 characters').max(300, 'Up to 300 characters'));
const Fee = z.number().int('In paise').min(1).max(10_000_000).nullable();

export const HOSTEL_BLOCK_KINDS = ['boys', 'girls', 'mixed'] as const;
export type HostelBlockKind = (typeof HOSTEL_BLOCK_KINDS)[number];
export const HOSTEL_BLOCK_KIND_LABEL: Record<HostelBlockKind, string> = {
  boys: 'Boys',
  girls: 'Girls',
  mixed: 'Boys and girls',
};
export const HOSTEL_MAX_BEDS_PER_ROOM = 20;
/** Bed labels in a new room: A, B, C … */
export const bedLabel = (i: number) =>
  i < 26
    ? String.fromCharCode(65 + i)
    : `${String.fromCharCode(65 + Math.floor(i / 26) - 1)}${String.fromCharCode(65 + (i % 26))}`;

// ---------- Setup (slice 1) ----------

export const HostelRoomTypeInputSchema = z.object({ name: name(60) });
export const HostelRoomTypeFeeSchema = z.object({ monthlyFeePaise: Fee });
export const HostelBlockInputSchema = z.object({
  name: name(60),
  kind: z.enum(HOSTEL_BLOCK_KINDS).default('mixed'),
  active: z.boolean().optional(),
});
export type HostelBlockInput = z.input<typeof HostelBlockInputSchema>;
export const HostelRoomInputSchema = z.object({
  blockId: z.uuid(),
  name: name(30, 'Enter the room number or name'),
  floor: opt(20),
  roomTypeId: z.uuid(),
  /** Beds to add now, labelled A, B, C … */
  beds: z.number().int().min(1).max(HOSTEL_MAX_BEDS_PER_ROOM, `Up to ${HOSTEL_MAX_BEDS_PER_ROOM}`),
});
export type HostelRoomInput = z.input<typeof HostelRoomInputSchema>;
export const HostelRoomPatchSchema = z.object({
  name: name(30, 'Enter the room number or name'),
  floor: opt(20),
  roomTypeId: z.uuid(),
  active: z.boolean(),
});
export type HostelRoomPatch = z.input<typeof HostelRoomPatchSchema>;
export const HostelBedPatchSchema = z.object({ active: z.boolean() });

export const HostelOccupantSchema = z.object({
  stayId: z.uuid(),
  studentId: z.uuid(),
  name: z.string(),
  classLabel: z.string().nullable(),
  startsOn: IsoDateSchema,
  endsOn: IsoDateSchema.nullable(),
});
export const HostelBedSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  active: z.boolean(),
  /** Who has the bed today (or from a coming start). */
  occupant: HostelOccupantSchema.nullable(),
});
export type HostelBed = z.infer<typeof HostelBedSchema>;
export const HostelRoomSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  floor: z.string().nullable(),
  roomType: z.object({ id: z.uuid(), name: z.string() }),
  active: z.boolean(),
  beds: z.array(HostelBedSchema),
});
export type HostelRoom = z.infer<typeof HostelRoomSchema>;
export const HostelBlockSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(HOSTEL_BLOCK_KINDS),
  active: z.boolean(),
  rooms: z.array(HostelRoomSchema),
});
export type HostelBlock = z.infer<typeof HostelBlockSchema>;
export const HostelRoomTypeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  monthlyFeePaise: z.number().int().nullable(),
  rooms: z.number().int(),
});
export type HostelRoomType = z.infer<typeof HostelRoomTypeSchema>;
export const HostelSetupSchema = z.object({
  roomTypes: z.array(HostelRoomTypeSchema),
  blocks: z.array(HostelBlockSchema),
  totals: z.object({ beds: z.number().int(), taken: z.number().int(), free: z.number().int() }),
  canManage: z.boolean(),
  canSetFees: z.boolean(),
  canAllot: z.boolean(),
});
export type HostelSetup = z.infer<typeof HostelSetupSchema>;

// ---------- Stays (slice 2) ----------

export const HostelStayCreateSchema = z.object({
  studentId: z.uuid(),
  bedId: z.uuid(),
  /** First night; any day of the year. */
  startsOn: IsoDateSchema,
});
export type HostelStayCreate = z.input<typeof HostelStayCreateSchema>;
export const HostelStayMoveSchema = z.object({
  bedId: z.uuid(),
  /** First night on the new bed. */
  from: IsoDateSchema,
});
export type HostelStayMove = z.input<typeof HostelStayMoveSchema>;
export const HostelStayEndSchema = z.object({
  /** Last night in the hostel. */
  endsOn: IsoDateSchema,
  reason: Reason,
});
export type HostelStayEnd = z.input<typeof HostelStayEndSchema>;
export const HostelStaySchema = z.object({
  id: z.uuid(),
  yearId: z.uuid(),
  student: z.object({
    id: z.uuid(),
    name: z.string(),
    admissionNo: z.string(),
    classLabel: z.string().nullable(),
  }),
  bed: z.object({ id: z.uuid(), label: z.string(), room: z.string(), block: z.string() }),
  roomType: z.string(),
  monthlyFeePaise: z.number().int().nullable(),
  startsOn: IsoDateSchema,
  endsOn: IsoDateSchema.nullable(),
  endReason: z.string().nullable(),
});
export type HostelStay = z.infer<typeof HostelStaySchema>;
export const HostelStaysQuerySchema = z.object({
  yearId: z.uuid().optional(),
  /** Today's boarders only (default), or every stay of the year. */
  view: z.enum(['now', 'all']).default('now'),
});
export const HostelStaysSchema = z.object({
  year: z.object({ id: z.uuid(), label: z.string() }).nullable(),
  data: z.array(HostelStaySchema),
  canManage: z.boolean(),
});
export type HostelStays = z.infer<typeof HostelStaysSchema>;

// ---------- Night roll-call (slice 3) ----------

export const HOSTEL_MARKS = ['present', 'absent', 'outing'] as const;
export type HostelMark = (typeof HOSTEL_MARKS)[number];
export const HostelRollCallQuerySchema = z.object({
  blockId: z.uuid(),
  date: IsoDateSchema.optional(),
});
export const HostelRollCallSchema = z.object({
  block: z.object({ id: z.uuid(), name: z.string() }),
  date: IsoDateSchema,
  taken: z.boolean(),
  takenBy: z.string().nullable(),
  takenAt: z.string().nullable(),
  boarders: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      classLabel: z.string().nullable(),
      room: z.string(),
      bed: z.string(),
      /** Out on an approved outing tonight. */
      outing: z.boolean(),
      mark: z.enum(HOSTEL_MARKS).nullable(),
      note: z.string().nullable(),
    }),
  ),
  canTake: z.boolean(),
});
export type HostelRollCall = z.infer<typeof HostelRollCallSchema>;
export const HostelRollCallSaveSchema = z.object({
  blockId: z.uuid(),
  date: IsoDateSchema,
  marks: z
    .array(
      z.object({
        studentId: z.uuid(),
        mark: z.enum(HOSTEL_MARKS),
        note: opt(200),
      }),
    )
    .max(500),
});
export type HostelRollCallSave = z.input<typeof HostelRollCallSaveSchema>;

// ---------- Outings (slice 4) ----------

export const HOSTEL_OUTING_KINDS = ['outing', 'home'] as const;
export type HostelOutingKind = (typeof HOSTEL_OUTING_KINDS)[number];
export const HOSTEL_OUTING_KIND_LABEL: Record<HostelOutingKind, string> = {
  outing: 'Outing',
  home: 'Home visit',
};
export const HOSTEL_OUTING_STATUSES = [
  'requested',
  'approved',
  'rejected',
  'cancelled',
  'out',
  'returned',
] as const;
export type HostelOutingStatus = (typeof HOSTEL_OUTING_STATUSES)[number];
export const HOSTEL_OUTING_STATUS_LABEL: Record<HostelOutingStatus, string> = {
  requested: 'Waiting for the warden',
  approved: 'Approved',
  rejected: 'Not approved',
  cancelled: 'Cancelled',
  out: 'Out',
  returned: 'Back',
};
export const HostelOutingCreateSchema = z
  .object({
    studentId: z.uuid(),
    kind: z.enum(HOSTEL_OUTING_KINDS),
    leavesAt: z.iso.datetime({ offset: true }),
    returnsBy: z.iso.datetime({ offset: true }),
    reason: Reason,
  })
  .refine((o) => new Date(o.returnsBy) > new Date(o.leavesAt), {
    path: ['returnsBy'],
    message: 'Must be after leaving',
  });
export type HostelOutingCreate = z.input<typeof HostelOutingCreateSchema>;
export const HostelOutingDecideSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: opt(300),
});
export const HostelHandOverSchema = z.object({
  /** Someone on the child's pickup list (a guardian or a person the office added). */
  handedTo: name(120, 'Choose who is taking the child'),
});
export const HostelOutingSchema = z.object({
  id: z.uuid(),
  student: z.object({ id: z.uuid(), name: z.string(), classLabel: z.string().nullable() }),
  kind: z.enum(HOSTEL_OUTING_KINDS),
  leavesAt: z.string(),
  returnsBy: z.string(),
  reason: z.string(),
  status: z.enum(HOSTEL_OUTING_STATUSES),
  askedVia: z.enum(['parent', 'warden']),
  askedBy: z.string().nullable(),
  decidedBy: z.string().nullable(),
  decisionNote: z.string().nullable(),
  leftAt: z.string().nullable(),
  handedTo: z.string().nullable(),
  returnedAt: z.string().nullable(),
  /** Back after the time agreed, or still out past it. */
  late: z.boolean(),
  /** People the child may go with (guardians and the pickup list). */
  pickup: z.array(z.string()),
});
export type HostelOuting = z.infer<typeof HostelOutingSchema>;
export const HostelOutingsQuerySchema = z.object({
  view: z.enum(['waiting', 'today', 'out', 'all']).default('waiting'),
});
export const HostelOutingsSchema = z.object({
  data: z.array(HostelOutingSchema),
  counts: z.object({ waiting: z.number().int(), out: z.number().int(), late: z.number().int() }),
  canApprove: z.boolean(),
  canGate: z.boolean(),
});
export type HostelOutings = z.infer<typeof HostelOutingsSchema>;

// ---------- Parent card (slice 4) ----------

export const ChildHostelSchema = z.object({
  stay: z
    .object({
      block: z.string(),
      room: z.string(),
      bed: z.string(),
      since: IsoDateSchema,
      endsOn: IsoDateSchema.nullable(),
    })
    .nullable(),
  outings: z.array(HostelOutingSchema),
});
export type ChildHostel = z.infer<typeof ChildHostelSchema>;
