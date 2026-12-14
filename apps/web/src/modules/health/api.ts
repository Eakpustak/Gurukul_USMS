import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { HealthProfileInput, HealthSuggestionCreate } from '@usms/shared';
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

export function useHealthSuggestions() {
  return useQuery({
    queryKey: [...healthKey, 'suggestions'],
    queryFn: () => unwrap(api.GET('/api/v1/health/suggestions')),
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
