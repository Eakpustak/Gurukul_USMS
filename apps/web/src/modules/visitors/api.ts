import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { VisitCreate, VisitPatch } from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const visitorsKey = ['visitors'] as const;

export function useVisits(date: string, q: string) {
  return useQuery({
    queryKey: [...visitorsKey, date, q],
    queryFn: () =>
      unwrap(api.GET('/api/v1/visitors', { params: { query: { date, q: q || undefined } } })),
    refetchInterval: 60_000,
  });
}

export function useVisitActions() {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: visitorsKey });
  return {
    checkIn: useMutation({
      mutationFn: (body: VisitCreate) => unwrap(api.POST('/api/v1/visitors', { body })),
      onSuccess: done,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: VisitPatch & { id: string }) =>
        unwrap(api.PATCH('/api/v1/visitors/{id}', { params: { path: { id } }, body })),
      onSuccess: done,
    }),
    checkOut: useMutation({
      mutationFn: (id: string) =>
        unwrap(api.POST('/api/v1/visitors/{id}/out', { params: { path: { id } } })),
      onSuccess: done,
    }),
  };
}
