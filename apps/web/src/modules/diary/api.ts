import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DiaryLineInput, DiaryNoteInput, DiaryPage } from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const diaryKey = ['diary'] as const;

export function useDiaryOptions() {
  return useQuery({
    queryKey: [...diaryKey, 'options'],
    queryFn: () => unwrap(api.GET('/api/v1/diary/options')),
  });
}

export function useDiaryPage(sectionId: string | undefined, date: string) {
  return useQuery({
    queryKey: [...diaryKey, 'page', sectionId, date],
    enabled: !!sectionId && !!date,
    queryFn: () =>
      unwrap(api.GET('/api/v1/diary/page', { params: { query: { sectionId: sectionId!, date } } })),
  });
}

export function useChildDiary(studentId: string) {
  return useQuery({
    queryKey: [...diaryKey, 'child', studentId],
    queryFn: () =>
      unwrap(api.GET('/api/v1/diary/children/{studentId}', { params: { path: { studentId } } })),
  });
}

type Action =
  | { kind: 'add'; body: DiaryLineInput }
  | { kind: 'edit'; id: string; text: string }
  | { kind: 'remove'; id: string }
  | { kind: 'publish'; pageId: string }
  | { kind: 'ask'; pageId: string; ask: boolean };

/** Every change to a page; each answers with the fresh page, which goes straight into the cache. */
export function useDiaryAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: Action): Promise<DiaryPage> => {
      switch (a.kind) {
        case 'add':
          return unwrap(api.POST('/api/v1/diary/lines', { body: a.body as never })) as never;
        case 'edit':
          return unwrap(
            api.PATCH('/api/v1/diary/lines/{id}', {
              params: { path: { id: a.id } },
              body: { text: a.text },
            }),
          ) as never;
        case 'remove':
          return unwrap(
            api.DELETE('/api/v1/diary/lines/{id}', { params: { path: { id: a.id } } }),
          ) as never;
        case 'publish':
          return unwrap(
            api.POST('/api/v1/diary/pages/{id}/publish', { params: { path: { id: a.pageId } } }),
          ) as never;
        case 'ask':
          return unwrap(
            api.POST('/api/v1/diary/pages/{id}/ack', {
              params: { path: { id: a.pageId } },
              body: { ask: a.ask },
            }),
          ) as never;
      }
    },
    onSuccess: (page) => {
      qc.setQueryData([...diaryKey, 'page', page.sectionId, page.date], page);
      if (page.id) void qc.invalidateQueries({ queryKey: [...diaryKey, 'acks', page.id] });
    },
  });
}

/** Notes about single children of a section on a day. */
export function useDiaryNotes(sectionId: string, date: string) {
  return useQuery({
    queryKey: [...diaryKey, 'notes', sectionId, date],
    queryFn: () =>
      unwrap(api.GET('/api/v1/diary/notes', { params: { query: { sectionId, date } } })),
  });
}

export function useNoteAction(sectionId: string, date: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { send: DiaryNoteInput } | { remove: string }) =>
      'send' in a
        ? unwrap(api.POST('/api/v1/diary/notes', { body: a.send as never }))
        : unwrap(api.DELETE('/api/v1/diary/notes/{id}', { params: { path: { id: a.remove } } })),
    onSuccess: (notes) => qc.setQueryData([...diaryKey, 'notes', sectionId, date], notes),
  });
}

/** Who in the section has confirmed a page (slice 2). */
export function useDiaryAcks(pageId: string | null) {
  return useQuery({
    queryKey: [...diaryKey, 'acks', pageId],
    enabled: !!pageId,
    queryFn: () =>
      unwrap(api.GET('/api/v1/diary/pages/{id}/acks', { params: { path: { id: pageId! } } })),
  });
}

/** A parent taps Seen on their child's page. */
export function useDiarySeen(studentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (pageId: string) =>
      unwrap(
        api.POST('/api/v1/diary/children/{studentId}/pages/{pageId}/seen', {
          params: { path: { studentId, pageId } },
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: [...diaryKey, 'child', studentId] }),
  });
}
