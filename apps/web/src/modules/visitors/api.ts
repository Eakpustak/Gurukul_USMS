import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { GatePassCreate, PickupPersonCreate, VisitCreate, VisitPatch } from '@usms/shared';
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

export function usePickupStudents(q: string) {
  return useQuery({
    queryKey: [...visitorsKey, 'pickup-students', q],
    queryFn: () =>
      unwrap(api.GET('/api/v1/visitors/pickup/students', { params: { query: { q } } })),
    enabled: q.length >= 2,
  });
}

export function usePickupList(studentId: string | undefined) {
  return useQuery({
    queryKey: [...visitorsKey, 'pickup', studentId],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/visitors/pickup/{studentId}', {
          params: { path: { studentId: studentId! } },
        }),
      ),
    enabled: Boolean(studentId),
  });
}

export function usePickupActions() {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: [...visitorsKey, 'pickup'] });
  return {
    add: useMutation({
      mutationFn: (body: PickupPersonCreate) =>
        unwrap(api.POST('/api/v1/visitors/pickup', { body })),
      onSuccess: done,
    }),
    remove: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        unwrap(
          api.POST('/api/v1/visitors/pickup/{id}/remove', {
            params: { path: { id } },
            body: { reason },
          }),
        ),
      onSuccess: done,
    }),
  };
}

export function usePasses(date: string) {
  return useQuery({
    queryKey: [...visitorsKey, 'passes', date],
    queryFn: () => unwrap(api.GET('/api/v1/visitors/passes', { params: { query: { date } } })),
    refetchInterval: 30_000,
  });
}

export function usePassActions() {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: [...visitorsKey, 'passes'] });
  const path = (id: string) => ({ params: { path: { id } } });
  return {
    create: useMutation({
      mutationFn: (body: GatePassCreate) => unwrap(api.POST('/api/v1/visitors/passes', { body })),
      onSuccess: done,
    }),
    approve: useMutation({
      mutationFn: (id: string) =>
        unwrap(api.POST('/api/v1/visitors/passes/{id}/approve', { ...path(id), body: {} })),
      onSuccess: done,
    }),
    refuse: useMutation({
      mutationFn: ({ id, note }: { id: string; note: string }) =>
        unwrap(api.POST('/api/v1/visitors/passes/{id}/refuse', { ...path(id), body: { note } })),
      onSuccess: done,
    }),
    handover: useMutation({
      mutationFn: (id: string) =>
        unwrap(api.POST('/api/v1/visitors/passes/{id}/handover', path(id))),
      onSuccess: done,
    }),
    cancel: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        unwrap(api.POST('/api/v1/visitors/passes/{id}/cancel', { ...path(id), body: { reason } })),
      onSuccess: done,
    }),
  };
}
