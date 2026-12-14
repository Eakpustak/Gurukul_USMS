import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  LibraryCopiesInput,
  LibraryCopyUpdate,
  LibraryTitleCreate,
  LibraryTitleInput,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const booksKey = ['library-books'] as const;

export function useBookTitles(q: string, page: number) {
  return useQuery({
    queryKey: [...booksKey, 'titles', q, page],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/library-books/titles', {
          params: { query: { q: q || undefined, page, pageSize: 25 } },
        }),
      ),
    placeholderData: (prev) => prev,
  });
}

export function useBookTitle(id: string) {
  return useQuery({
    queryKey: [...booksKey, 'title', id],
    queryFn: () =>
      unwrap(api.GET('/api/v1/library-books/titles/{id}', { params: { path: { id } } })),
  });
}

/** Every catalogue change answers the whole book; store it and refresh lists. */
function useDone() {
  const qc = useQueryClient();
  return (b: { id: string }) => {
    qc.setQueryData([...booksKey, 'title', b.id], b);
    void qc.invalidateQueries({ queryKey: [...booksKey, 'titles'] });
  };
}

export function useAddBook() {
  const done = useDone();
  return useMutation({
    mutationFn: (body: LibraryTitleCreate) =>
      unwrap(api.POST('/api/v1/library-books/titles', { body })),
    onSuccess: done,
  });
}

export function useBookActions(id: string) {
  const done = useDone();
  return {
    update: useMutation({
      mutationFn: (body: LibraryTitleInput) =>
        unwrap(api.PUT('/api/v1/library-books/titles/{id}', { params: { path: { id } }, body })),
      onSuccess: done,
    }),
    addCopies: useMutation({
      mutationFn: (body: LibraryCopiesInput) =>
        unwrap(
          api.POST('/api/v1/library-books/titles/{id}/copies', { params: { path: { id } }, body }),
        ),
      onSuccess: done,
    }),
    updateCopy: useMutation({
      mutationFn: ({ copyId, body }: { copyId: string; body: LibraryCopyUpdate }) =>
        unwrap(
          api.PUT('/api/v1/library-books/copies/{id}', { params: { path: { id: copyId } }, body }),
        ),
      onSuccess: done,
    }),
    withdraw: useMutation({
      mutationFn: ({ copyId, reason }: { copyId: string; reason: string }) =>
        unwrap(
          api.POST('/api/v1/library-books/copies/{id}/withdraw', {
            params: { path: { id: copyId } },
            body: { reason },
          }),
        ),
      onSuccess: done,
    }),
    reinstate: useMutation({
      mutationFn: (copyId: string) =>
        unwrap(
          api.POST('/api/v1/library-books/copies/{id}/reinstate', {
            params: { path: { id: copyId } },
          }),
        ),
      onSuccess: done,
    }),
  };
}
