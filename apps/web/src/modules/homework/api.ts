import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '../../lib/api';

export const homeworkKey = ['homework'] as const;

export interface HomeworkBody {
  sectionId: string;
  subjectId: string;
  title: string;
  details: string | null;
  dueOn: string;
}

/** Sections this user may see this year, with the subjects they may set. */
export function useHomeworkOptions() {
  return useQuery({
    queryKey: [...homeworkKey, 'options'],
    queryFn: () => unwrap(api.GET('/api/v1/homework/options')),
  });
}

export function useSectionHomework(sectionId: string | undefined) {
  return useQuery({
    queryKey: [...homeworkKey, 'section', sectionId],
    enabled: !!sectionId,
    queryFn: () =>
      unwrap(api.GET('/api/v1/homework', { params: { query: { sectionId: sectionId! } } })),
  });
}

export function useChildHomework(studentId: string) {
  return useQuery({
    queryKey: [...homeworkKey, 'child', studentId],
    queryFn: () =>
      unwrap(api.GET('/api/v1/homework/children/{studentId}', { params: { path: { studentId } } })),
  });
}

export function useSaveHomework() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: HomeworkBody }) =>
      id
        ? unwrap(
            api.PATCH('/api/v1/homework/{id}', {
              params: { path: { id } },
              body: { title: body.title, details: body.details, dueOn: body.dueOn },
            }),
          )
        : unwrap(api.POST('/api/v1/homework', { body })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: homeworkKey }),
  });
}

export function useRemoveHomework() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/homework/{id}', { params: { path: { id } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: homeworkKey }),
  });
}
