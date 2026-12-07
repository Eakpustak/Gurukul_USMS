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

/* ---------- Slice 2: hand-ins ---------- */

/** One homework of a parent's child, with the hand-in so far. */
export function useChildHandIn(studentId: string, homeworkId: string | null) {
  return useQuery({
    queryKey: [...homeworkKey, 'child', studentId, 'hand-in', homeworkId],
    enabled: !!homeworkId,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/homework/children/{studentId}/{homeworkId}', {
          params: { path: { studentId, homeworkId: homeworkId! } },
        }),
      ),
  });
}

type HandInAction =
  | { kind: 'text'; text: string | null }
  | { kind: 'add'; fileName: string; file: string }
  | { kind: 'remove'; fileId: string }
  | { kind: 'submit' };

/** Every change to a draft hand-in; the answer replaces the cached view. */
export function useHandInAction(studentId: string, homeworkId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: HandInAction) => {
      const path = { studentId, homeworkId };
      switch (a.kind) {
        case 'text':
          return unwrap(
            api.PUT('/api/v1/homework/children/{studentId}/{homeworkId}/hand-in', {
              params: { path },
              body: { text: a.text },
            }),
          );
        case 'add':
          return unwrap(
            api.POST('/api/v1/homework/children/{studentId}/{homeworkId}/hand-in/files', {
              params: { path },
              body: { fileName: a.fileName, file: a.file },
            }),
          );
        case 'remove':
          return unwrap(
            api.DELETE(
              '/api/v1/homework/children/{studentId}/{homeworkId}/hand-in/files/{fileId}',
              { params: { path: { ...path, fileId: a.fileId } } },
            ),
          );
        case 'submit':
          return unwrap(
            api.POST('/api/v1/homework/children/{studentId}/{homeworkId}/hand-in/submit', {
              params: { path },
            }),
          );
      }
    },
    onSuccess: (view) => {
      qc.setQueryData([...homeworkKey, 'child', studentId, 'hand-in', homeworkId], view);
      void qc.invalidateQueries({ queryKey: [...homeworkKey, 'child', studentId], exact: true });
    },
  });
}

/** Staff: a section's hand-ins for one homework. */
export function useHomeworkHandIns(homeworkId: string | null) {
  return useQuery({
    queryKey: [...homeworkKey, 'hand-ins', homeworkId],
    enabled: !!homeworkId,
    queryFn: () =>
      unwrap(api.GET('/api/v1/homework/{id}/hand-ins', { params: { path: { id: homeworkId! } } })),
  });
}
