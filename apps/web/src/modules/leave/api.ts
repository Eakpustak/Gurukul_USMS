import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { StaffLeaveRequestInput, StaffLeaveStatus } from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const leaveKey = ['leave'] as const;

export function useLeaveOptions() {
  return useQuery({
    queryKey: [...leaveKey, 'options'],
    queryFn: () => unwrap(api.GET('/api/v1/leave/options')),
  });
}

export function useLeaveList(q: { staffId?: string; status?: StaffLeaveStatus }, enabled = true) {
  return useQuery({
    queryKey: [...leaveKey, 'list', q],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/leave/requests', { params: { query: q } })),
    placeholderData: (prev) => prev,
  });
}

export function useLeaveBalance(staffId: string | undefined) {
  return useQuery({
    queryKey: [...leaveKey, 'balance', staffId],
    enabled: !!staffId,
    queryFn: () => unwrap(api.GET('/api/v1/leave/balance', { params: { query: { staffId } } })),
  });
}

type Action =
  | { kind: 'apply'; body: StaffLeaveRequestInput }
  | { kind: 'approve' | 'cancel'; id: string; note?: string | null }
  | { kind: 'decline'; id: string; note: string }
  | { kind: 'type'; id?: string; body: { name?: string; daysPerYear?: number; active?: boolean } }
  | { kind: 'starters' };

/** Every leave change; refreshes lists, balances and types. */
export function useLeaveAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: Action): Promise<unknown> => {
      switch (a.kind) {
        case 'apply':
          return unwrap(api.POST('/api/v1/leave/requests', { body: a.body as never }));
        case 'approve':
        case 'cancel':
          return unwrap(
            api.POST(`/api/v1/leave/requests/{id}/${a.kind}`, {
              params: { path: { id: a.id } },
              body: { note: a.note ?? null },
            }),
          );
        case 'decline':
          return unwrap(
            api.POST('/api/v1/leave/requests/{id}/decline', {
              params: { path: { id: a.id } },
              body: { note: a.note },
            }),
          );
        case 'type':
          return a.id
            ? unwrap(
                api.PATCH('/api/v1/leave/types/{id}', {
                  params: { path: { id: a.id } },
                  body: a.body,
                }),
              )
            : unwrap(api.POST('/api/v1/leave/types', { body: a.body as never }));
        case 'starters':
          return unwrap(api.POST('/api/v1/leave/types/starters'));
      }
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: leaveKey }),
  });
}
