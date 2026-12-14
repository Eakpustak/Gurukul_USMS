import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  HealthCheckupCreate,
  HealthProfileInput,
  HealthSuggestionCreate,
  HealthVaccinationCreate,
  HealthVisitCreate,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const healthKey = ['health'] as const;

export function useHealthAlerts(sectionId: string | undefined) {
  return useQuery({
    queryKey: [...healthKey, 'alerts', sectionId ?? null],
    queryFn: () => unwrap(api.GET('/api/v1/health/alerts', { params: { query: { sectionId } } })),
  });
}

/** One child's health record. Opening the whole record is logged on the server. */
export function useStudentHealth(studentId: string) {
  return useQuery({
    queryKey: [...healthKey, 'student', studentId],
    queryFn: () =>
      unwrap(api.GET('/api/v1/health/students/{studentId}', { params: { path: { studentId } } })),
    // Each fetch of a whole record is a logged view: don't refetch behind the user's back.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

export function useSaveHealth(studentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: HealthProfileInput) =>
      unwrap(
        api.PUT('/api/v1/health/students/{studentId}', { params: { path: { studentId } }, body }),
      ),
    onSuccess: (data) => {
      qc.setQueryData([...healthKey, 'student', studentId], data);
      void qc.invalidateQueries({ queryKey: [...healthKey, 'alerts'] });
    },
  });
}

export function useChildHealth(studentId: string) {
  return useQuery({
    queryKey: [...healthKey, 'child', studentId],
    queryFn: () =>
      unwrap(api.GET('/api/v1/health/children/{studentId}', { params: { path: { studentId } } })),
  });
}

export function useChildHealthActions(studentId: string) {
  const qc = useQueryClient();
  const put = (data: unknown) => qc.setQueryData([...healthKey, 'child', studentId], data);
  return {
    suggest: useMutation({
      mutationFn: (body: HealthSuggestionCreate) =>
        unwrap(
          api.POST('/api/v1/health/children/{studentId}/suggestions', {
            params: { path: { studentId } },
            body,
          }),
        ),
      onSuccess: put,
    }),
    withdraw: useMutation({
      mutationFn: (id: string) =>
        unwrap(
          api.POST('/api/v1/health/children/{studentId}/suggestions/{id}/withdraw', {
            params: { path: { studentId, id } },
          }),
        ),
      onSuccess: put,
    }),
  };
}

export function useHealthSuggestions(enabled = true) {
  return useQuery({
    queryKey: [...healthKey, 'suggestions'],
    queryFn: () => unwrap(api.GET('/api/v1/health/suggestions')),
    enabled,
  });
}

/** One suggestion with now / suggested. Opening it is logged: fetched once per open. */
export function useHealthSuggestion(id: string | undefined) {
  return useQuery({
    queryKey: [...healthKey, 'suggestion', id],
    queryFn: () =>
      unwrap(api.GET('/api/v1/health/suggestions/{id}', { params: { path: { id: id! } } })),
    enabled: Boolean(id),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

export function useSuggestionDecision() {
  const qc = useQueryClient();
  const done = (data: unknown) => {
    qc.setQueryData([...healthKey, 'suggestions'], data);
    void qc.invalidateQueries({ queryKey: [...healthKey, 'student'] });
    void qc.invalidateQueries({ queryKey: [...healthKey, 'alerts'] });
  };
  return {
    accept: useMutation({
      mutationFn: (id: string) =>
        unwrap(api.POST('/api/v1/health/suggestions/{id}/accept', { params: { path: { id } } })),
      onSuccess: done,
    }),
    decline: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        unwrap(
          api.POST('/api/v1/health/suggestions/{id}/decline', {
            params: { path: { id } },
            body: { reason },
          }),
        ),
      onSuccess: done,
    }),
  };
}

/** Active children by name or admission no. (students module's list; needs students read). */
export function useFindChild(q: string) {
  return useQuery({
    queryKey: ['students', 'find', q],
    queryFn: () => unwrap(api.GET('/api/v1/students', { params: { query: { q, pageSize: 8 } } })),
    enabled: q.trim().length >= 2,
  });
}

/** A day's sick-room register. Each fetch is logged on the server: no background refetch. */
export function useHealthVisits(date: string) {
  return useQuery({
    queryKey: [...healthKey, 'visits', date],
    queryFn: () => unwrap(api.GET('/api/v1/health/visits', { params: { query: { date } } })),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

export function useRecordVisit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: HealthVisitCreate) => unwrap(api.POST('/api/v1/health/visits', { body })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [...healthKey, 'visits'] });
      void qc.invalidateQueries({ queryKey: [...healthKey, 'student'] });
    },
  });
}

export function useHealthRecordActions(studentId: string) {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: [...healthKey, 'student', studentId] });
  const path = { params: { path: { studentId } } };
  return {
    vaccination: useMutation({
      mutationFn: (body: HealthVaccinationCreate) =>
        unwrap(api.POST('/api/v1/health/students/{studentId}/vaccinations', { ...path, body })),
      onSuccess: done,
    }),
    checkup: useMutation({
      mutationFn: (body: HealthCheckupCreate) =>
        unwrap(api.POST('/api/v1/health/students/{studentId}/checkups', { ...path, body })),
      onSuccess: done,
    }),
    remove: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        unwrap(
          api.POST('/api/v1/health/students/{studentId}/records/{id}/remove', {
            params: { path: { studentId, id } },
            body: { reason },
          }),
        ),
      onSuccess: done,
    }),
  };
}
