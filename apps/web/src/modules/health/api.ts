import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { HealthProfileInput } from '@usms/shared';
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
