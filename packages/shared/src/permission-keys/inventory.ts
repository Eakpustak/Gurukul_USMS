/** Permission keys of inventory, apart from its schemas so the app shell can read them without Zod (UX-022). */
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
