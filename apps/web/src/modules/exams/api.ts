import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ExamInput, ExamPapersPut, ExamPatch } from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const examsKey = ['exams'] as const;

/** A year's exams (default: the current year). */
export function useExams(yearId?: string) {
  return useQuery({
    queryKey: [...examsKey, 'list', yearId ?? 'current'],
    queryFn: () =>
      unwrap(api.GET('/api/v1/exams', { params: { query: yearId ? { yearId } : {} } })),
  });
}

/** One exam with every class's date sheet. */
export function useExam(id: string | undefined) {
  return useQuery({
    queryKey: [...examsKey, 'one', id],
    enabled: Boolean(id),
    queryFn: () => unwrap(api.GET('/api/v1/exams/{id}', { params: { path: { id: id! } } })),
  });
}

export function useSaveExam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; body: ExamPatch } | { id?: undefined; body: ExamInput }) =>
      v.id
        ? unwrap(
            api.PATCH('/api/v1/exams/{id}', {
              params: { path: { id: v.id } },
              body: v.body as never,
            }),
          )
        : unwrap(api.POST('/api/v1/exams', { body: v.body as never })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: examsKey }),
  });
}

export function useDeleteExam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/exams/{id}', { params: { path: { id } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: examsKey }),
  });
}

export function useSavePapers(examId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ classId, body }: { classId: string; body: ExamPapersPut }) =>
      unwrap(
        api.PUT('/api/v1/exams/{id}/classes/{classId}/papers', {
          params: { path: { id: examId, classId } },
          body: body as never,
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: examsKey }),
  });
}
