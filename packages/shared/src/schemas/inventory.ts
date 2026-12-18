import { z } from 'zod';
import { IsoDateSchema } from './settings.js';

/** Inventory (docs/modules/inventory.md): store items and stock, write-offs, asset register. */
export const INVENTORY_PERMISSIONS = {
  /** See store items, stock and movements. */
  stockRead: 'inventory:stock:read',
  /** Add items, take stock in, issue, count stock. */
  stockManage: 'inventory:stock:manage',
  /** Approve or refuse write-offs: stock lost in a count, assets disposed of (§13 (5)). */
  writeOffApprove: 'inventory:writeoff:approve',
  /** See the asset register. */
  assetRead: 'inventory:asset:read',
  /** Add assets, move them, change custodian and condition, ask to dispose. */
  assetManage: 'inventory:asset:manage',
} as const;

const squash = (s: string) => s.trim().replace(/\s+/g, ' ');
const text = (min: number, max: number, msg = 'Required') =>
  z
    .string()
    .transform(squash)
    .pipe(z.string().min(min, msg).max(max, `Up to ${max} characters`));
const opt = (max: number) =>
  z
    .string()
    .transform(squash)
    .pipe(z.string().max(max, `Up to ${max} characters`))
    .transform((s) => s || null)
    .nullable()
    .optional();
const Reason = text(3, 300, 'At least 3 characters');
const Qty = z.number().int('Whole units').min(1, 'At least 1').max(1_000_000);

export const INVENTORY_CONDITIONS = ['new', 'good', 'fair', 'poor', 'broken'] as const;
export type InventoryCondition = (typeof INVENTORY_CONDITIONS)[number];
export const INVENTORY_CONDITION_LABEL: Record<InventoryCondition, string> = {
  new: 'New',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
  broken: 'Broken',
};
export const INVENTORY_ASSET_STATUSES = ['in_use', 'disposal_pending', 'disposed'] as const;
export type InventoryAssetStatus = (typeof INVENTORY_ASSET_STATUSES)[number];
export const INVENTORY_ASSET_STATUS_LABEL: Record<InventoryAssetStatus, string> = {
  in_use: 'In use',
  disposal_pending: 'Disposal waiting for the principal',
  disposed: 'Disposed of',
};

// ---------- Store items (slice 1) ----------

export const InventoryItemInputSchema = z.object({
  name: text(1, 80, 'Enter the item'),
  unit: text(1, 20, 'e.g. box, ream, piece'),
  category: opt(40),
  reorderLevel: z.number().int().min(0).max(1_000_000),
  active: z.boolean().optional(),
});
export type InventoryItemInput = z.input<typeof InventoryItemInputSchema>;
export const InventoryItemSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  unit: z.string(),
  category: z.string().nullable(),
  reorderLevel: z.number().int(),
  onHand: z.number().int(),
  /** At or below the reorder level. */
  low: z.boolean(),
  active: z.boolean(),
  /** Price of the last stock in, per unit. */
  lastPricePaise: z.number().int().nullable(),
});
export type InventoryItem = z.infer<typeof InventoryItemSchema>;
export const InventoryItemsQuerySchema = z.object({
  q: z.string().max(80).optional(),
  low: z.enum(['1']).optional(),
});
export const InventoryItemsSchema = z.object({
  data: z.array(InventoryItemSchema),
  counts: z.object({ items: z.number().int(), low: z.number().int(), pending: z.number().int() }),
  canManage: z.boolean(),
  canApprove: z.boolean(),
});
export type InventoryItems = z.infer<typeof InventoryItemsSchema>;

export const InventoryStockInSchema = z.object({
  itemId: z.uuid(),
  qty: Qty,
  /** Price of one unit in paise, from the bill. */
  unitPricePaise: z.number().int().min(0).max(100_000_000),
  supplier: opt(120),
  billNo: opt(40),
  onDate: IsoDateSchema,
});
export type InventoryStockIn = z.input<typeof InventoryStockInSchema>;
export const InventoryIssueSchema = z
  .object({
    itemId: z.uuid(),
    qty: Qty,
    toStaffId: z.uuid().nullable().optional(),
    /** A room or department, e.g. Science lab. */
    toPlace: opt(80),
    onDate: IsoDateSchema,
    reason: opt(300),
  })
  .refine((b) => !!b.toStaffId || !!b.toPlace, {
    path: ['toPlace'],
    message: 'Issue to a staff member or a room / department',
  });
export type InventoryIssue = z.input<typeof InventoryIssueSchema>;
export const InventoryCountSchema = z.object({
  itemId: z.uuid(),
  /** What is on the shelf now. */
  counted: z.number().int().min(0).max(1_000_000),
  reason: Reason,
});
export type InventoryCount = z.input<typeof InventoryCountSchema>;

export const InventoryMovementSchema = z.object({
  id: z.uuid(),
  item: z.object({ id: z.uuid(), name: z.string(), unit: z.string() }),
  kind: z.enum(['in', 'issue', 'adjust']),
  qty: z.number().int(),
  unitPricePaise: z.number().int().nullable(),
  supplier: z.string().nullable(),
  billNo: z.string().nullable(),
  onDate: IsoDateSchema,
  to: z.string().nullable(),
  reason: z.string().nullable(),
  status: z.enum(['done', 'pending', 'rejected']),
  by: z.string().nullable(),
  decidedBy: z.string().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.string(),
});
export type InventoryMovement = z.infer<typeof InventoryMovementSchema>;
export const InventoryMovementsSchema = z.object({ data: z.array(InventoryMovementSchema) });
export const InventoryMovementsQuerySchema = z.object({
  itemId: z.uuid().optional(),
  status: z.enum(['pending']).optional(),
});

export const InventoryDecideSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: opt(300),
});

// ---------- Assets (slice 3) ----------

const AssetFields = {
  name: text(1, 120, 'Enter what it is'),
  category: opt(40),
  location: opt(80),
  custodianStaffId: z.uuid().nullable().optional(),
  condition: z.enum(INVENTORY_CONDITIONS).default('good'),
  purchasedOn: IsoDateSchema.nullable().optional(),
  pricePaise: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
  supplier: opt(120),
  billNo: opt(40),
  notes: opt(500),
};
export const InventoryAssetCreateSchema = z.object({
  /** Leave out for the next AST-0001 style tag. */
  tag: opt(30),
  ...AssetFields,
});
export type InventoryAssetCreate = z.input<typeof InventoryAssetCreateSchema>;
export const InventoryAssetUpdateSchema = z.object(AssetFields);
export type InventoryAssetUpdate = z.input<typeof InventoryAssetUpdateSchema>;
export const InventoryDisposeSchema = z.object({ reason: Reason });
export const InventoryAssetSchema = z.object({
  id: z.uuid(),
  tag: z.string(),
  name: z.string(),
  category: z.string().nullable(),
  location: z.string().nullable(),
  custodian: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  condition: z.enum(INVENTORY_CONDITIONS),
  purchasedOn: IsoDateSchema.nullable(),
  pricePaise: z.number().int().nullable(),
  supplier: z.string().nullable(),
  billNo: z.string().nullable(),
  notes: z.string().nullable(),
  status: z.enum(INVENTORY_ASSET_STATUSES),
  disposeReason: z.string().nullable(),
  disposedOn: IsoDateSchema.nullable(),
  decisionNote: z.string().nullable(),
});
export type InventoryAsset = z.infer<typeof InventoryAssetSchema>;
export const InventoryAssetsQuerySchema = z.object({
  q: z.string().max(80).optional(),
  status: z.enum(INVENTORY_ASSET_STATUSES).optional(),
});
export const InventoryAssetsSchema = z.object({
  data: z.array(InventoryAssetSchema),
  counts: z.object({
    inUse: z.number().int(),
    pending: z.number().int(),
    disposed: z.number().int(),
  }),
  canManage: z.boolean(),
  canApprove: z.boolean(),
});
export type InventoryAssets = z.infer<typeof InventoryAssetsSchema>;

/** Staff to issue to or make custodian (search by name or employee no.). */
export const InventoryStaffSchema = z.object({
  data: z.array(z.object({ id: z.uuid(), name: z.string(), detail: z.string().nullable() })),
});
