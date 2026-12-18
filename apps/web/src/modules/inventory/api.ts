import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  InventoryAssetCreate,
  InventoryAssetStatus,
  InventoryAssetUpdate,
  InventoryCount,
  InventoryIssue,
  InventoryItemInput,
  InventoryStockIn,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const inventoryKey = ['inventory'] as const;

export function useItems(q: string, low: boolean) {
  return useQuery({
    queryKey: [...inventoryKey, 'items', q, low],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/inventory/items', {
          params: { query: { ...(q ? { q } : {}), ...(low ? { low: '1' as const } : {}) } },
        }),
      ),
  });
}

export function useMovements(query: { itemId?: string; status?: 'pending' }, enabled = true) {
  return useQuery({
    queryKey: [...inventoryKey, 'movements', query],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/inventory/movements', { params: { query } })),
  });
}

export function useAssets(q: string, status: InventoryAssetStatus | undefined) {
  return useQuery({
    queryKey: [...inventoryKey, 'assets', q, status],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/inventory/assets', {
          params: { query: { ...(q ? { q } : {}), ...(status ? { status } : {}) } },
        }),
      ),
  });
}

export function useStaffSearch(q: string) {
  return useQuery({
    queryKey: [...inventoryKey, 'staff', q],
    enabled: q.trim().length >= 2,
    queryFn: () => unwrap(api.GET('/api/v1/inventory/staff', { params: { query: { q } } })),
  });
}

/** An inventory change: refresh all inventory data after it. */
function useM<T, R>(fn: (v: T) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: inventoryKey }),
  });
}
type Decide = { id: string; decision: 'approve' | 'reject'; note?: string | null };

export function useInventoryActions() {
  return {
    addItem: useM((body: InventoryItemInput) =>
      unwrap(api.POST('/api/v1/inventory/items', { body })),
    ),
    updateItem: useM(({ id, body }: { id: string; body: InventoryItemInput }) =>
      unwrap(api.PUT('/api/v1/inventory/items/{id}', { params: { path: { id } }, body })),
    ),
    stockIn: useM((body: InventoryStockIn) =>
      unwrap(api.POST('/api/v1/inventory/stock-in', { body })),
    ),
    issue: useM((body: InventoryIssue) => unwrap(api.POST('/api/v1/inventory/issue', { body }))),
    count: useM((body: InventoryCount) => unwrap(api.POST('/api/v1/inventory/count', { body }))),
    decideWriteOff: useM(({ id, decision, note }: Decide) =>
      unwrap(
        api.POST('/api/v1/inventory/write-offs/{id}/decide', {
          params: { path: { id } },
          body: { decision, note },
        }),
      ),
    ),
    addAsset: useM((body: InventoryAssetCreate) =>
      unwrap(api.POST('/api/v1/inventory/assets', { body })),
    ),
    updateAsset: useM(({ id, body }: { id: string; body: InventoryAssetUpdate }) =>
      unwrap(api.PUT('/api/v1/inventory/assets/{id}', { params: { path: { id } }, body })),
    ),
    dispose: useM(({ id, reason }: { id: string; reason: string }) =>
      unwrap(
        api.POST('/api/v1/inventory/assets/{id}/dispose', {
          params: { path: { id } },
          body: { reason },
        }),
      ),
    ),
    decideAsset: useM(({ id, decision, note }: Decide) =>
      unwrap(
        api.POST('/api/v1/inventory/assets/{id}/decide', {
          params: { path: { id } },
          body: { decision, note },
        }),
      ),
    ),
  };
}
