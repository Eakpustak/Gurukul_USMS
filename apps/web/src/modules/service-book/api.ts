import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ServiceEntryInput } from '@usms/shared';
import { api, unwrap } from '../../lib/api';

const key = ['service-book'] as const;

export function useServiceStaff() {
  return useQuery({
    queryKey: [...key, 'staff'],
    queryFn: () => unwrap(api.GET('/api/v1/service-book/staff')),
  });
}

export function useServiceBook(staffId: string | null) {
  return useQuery({
    queryKey: [...key, 'book', staffId],
    enabled: !!staffId,
    queryFn: () =>
      unwrap(api.GET('/api/v1/service-book/staff/{id}', { params: { path: { id: staffId! } } })),
  });
}

export function useMyServiceBook() {
  return useQuery({
    queryKey: [...key, 'me'],
    queryFn: () => unwrap(api.GET('/api/v1/service-book/me')),
  });
}

export function useServiceActions() {
  const qc = useQueryClient();
  const onSuccess = () => qc.invalidateQueries({ queryKey: key });
  return {
    add: useMutation({
      mutationFn: ({ staffId, body }: { staffId: string; body: ServiceEntryInput }) =>
        unwrap(
          api.POST('/api/v1/service-book/staff/{id}/entries', {
            params: { path: { id: staffId } },
            body,
          }),
        ),
      onSuccess,
    }),
    strike: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        unwrap(
          api.POST('/api/v1/service-book/entries/{id}/strike', {
            params: { path: { id } },
            body: { reason },
          }),
        ),
      onSuccess,
    }),
  };
}
