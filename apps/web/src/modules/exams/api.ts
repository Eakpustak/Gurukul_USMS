import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ExamInput,
  ExamPapersPut,
  ExamPatch,
  ExamSettingsPut,
  GradeScaleInput,
  GradingRules,
  MarkSheetPut,
  SheetActionInput,
} from '@usms/shared';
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

/** The school's exam rules (half marks). */
export function useExamSettings() {
  return useQuery({
    queryKey: [...examsKey, 'settings'],
    queryFn: () => unwrap(api.GET('/api/v1/exams/settings')),
  });
}

export function useSaveExamSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ExamSettingsPut) =>
      unwrap(api.PUT('/api/v1/exams/settings', { body: body as never })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: examsKey }),
  });
}

/** Mark sheets (paper × section) of an exam that the user may enter. */
export function useMarkSheets(examId: string | undefined) {
  return useQuery({
    queryKey: [...examsKey, 'mark-sheets', examId],
    enabled: Boolean(examId),
    queryFn: () =>
      unwrap(api.GET('/api/v1/exams/{id}/mark-sheets', { params: { path: { id: examId! } } })),
  });
}

export function useMarkSheet(paperId: string | undefined, sectionId: string | undefined) {
  return useQuery({
    queryKey: [...examsKey, 'marks', paperId, sectionId],
    enabled: Boolean(paperId && sectionId),
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/exams/papers/{paperId}/sections/{sectionId}/marks', {
          params: { path: { paperId: paperId!, sectionId: sectionId! } },
        }),
      ),
  });
}

export function useSaveMarks(paperId: string, sectionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: MarkSheetPut) =>
      unwrap(
        api.PUT('/api/v1/exams/papers/{paperId}/sections/{sectionId}/marks', {
          params: { path: { paperId, sectionId } },
          body: body as never,
        }),
      ),
    onSuccess: (data) => {
      qc.setQueryData([...examsKey, 'marks', paperId, sectionId], data);
      void qc.invalidateQueries({ queryKey: [...examsKey, 'mark-sheets'] });
    },
  });
}

/** Submit / check / send back / lock / unlock a mark sheet. */
export function useSheetAction(paperId: string, sectionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SheetActionInput) =>
      unwrap(
        api.POST('/api/v1/exams/papers/{paperId}/sections/{sectionId}/status', {
          params: { path: { paperId, sectionId } },
          body: body as never,
        }),
      ),
    onSuccess: (data) => {
      qc.setQueryData([...examsKey, 'marks', paperId, sectionId], data);
      void qc.invalidateQueries({ queryKey: [...examsKey, 'mark-sheets'] });
    },
  });
}

/** Grade scales, the pass rule and the class names to assign (slice 4). */
export function useGrading() {
  return useQuery({
    queryKey: [...examsKey, 'grading'],
    queryFn: () => unwrap(api.GET('/api/v1/exams/grading')),
  });
}

export function useSaveScale() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: string; body: GradeScaleInput }) =>
      v.id
        ? unwrap(
            api.PUT('/api/v1/exams/grade-scales/{scaleId}', {
              params: { path: { scaleId: v.id } },
              body: v.body as never,
            }),
          )
        : unwrap(api.POST('/api/v1/exams/grade-scales', { body: v.body as never })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: [...examsKey, 'grading'] }),
  });
}

export function useDeleteScale() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (scaleId: string) =>
      unwrap(api.DELETE('/api/v1/exams/grade-scales/{scaleId}', { params: { path: { scaleId } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: [...examsKey, 'grading'] }),
  });
}

export function useSaveGradingRules() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: GradingRules) =>
      unwrap(api.PUT('/api/v1/exams/grading/rules', { body: body as never })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: [...examsKey, 'grading'] }),
  });
}
