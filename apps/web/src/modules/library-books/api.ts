import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  LibraryBorrowerRef,
  LibraryIssue,
  LibraryLost,
  LibrarySettings,
  LibraryCopiesInput,
  LibraryCopyUpdate,
  LibraryTitleCreate,
  LibraryTitleInput,
  PhotoUpload,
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

const putCover = (id: string, body: PhotoUpload) =>
  unwrap(api.PUT('/api/v1/library-books/titles/{id}/cover', { params: { path: { id } }, body }));

/** What a public catalogue knows about this ISBN; saves nothing. */
export const bookInfo = (isbn: string) =>
  unwrap(api.GET('/api/v1/library-books/book-info/{isbn}', { params: { path: { isbn } } }));

export function useAddBook() {
  const done = useDone();
  return useMutation({
    mutationFn: async ({ cover, ...body }: LibraryTitleCreate & { cover?: PhotoUpload }) => {
      const book = await unwrap(api.POST('/api/v1/library-books/titles', { body }));
      if (!cover) return { ...book, coverFailed: false };
      // The book is in by now; a cover that fails can be added on its page.
      return putCover(book.id, cover).then(
        (b) => ({ ...b, coverFailed: false }),
        () => ({ ...book, coverFailed: true }),
      );
    },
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
    setCover: useMutation({
      mutationFn: (body: PhotoUpload) => putCover(id, body),
      onSuccess: done,
    }),
    removeCover: useMutation({
      mutationFn: () =>
        unwrap(api.DELETE('/api/v1/library-books/titles/{id}/cover', { params: { path: { id } } })),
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

// ---------- Slice 2: loan rules and the issue desk ----------

export function useLibrarySettings() {
  return useQuery({
    queryKey: [...booksKey, 'settings'],
    queryFn: () => unwrap(api.GET('/api/v1/library-books/settings')),
  });
}

export function useSaveLibrarySettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: LibrarySettings) =>
      unwrap(api.PUT('/api/v1/library-books/settings', { body })),
    onSuccess: (s) => {
      qc.setQueryData([...booksKey, 'settings'], s);
      void qc.invalidateQueries({ queryKey: [...booksKey, 'borrower'] });
    },
  });
}

export function useFindBorrowers(q: string) {
  return useQuery({
    queryKey: [...booksKey, 'borrowers', q],
    queryFn: () => unwrap(api.GET('/api/v1/library-books/borrowers', { params: { query: { q } } })),
    enabled: q.trim().length >= 2,
    placeholderData: (prev) => prev,
  });
}

export function useBorrower(ref: LibraryBorrowerRef | null) {
  return useQuery({
    queryKey: [...booksKey, 'borrower', ref?.kind, ref?.id],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/library-books/borrowers/{kind}/{id}', {
          params: { path: { kind: ref!.kind, id: ref!.id } },
        }),
      ),
    enabled: !!ref,
  });
}

/** A scan of the book's own barcode: every copy of it, with who has each. */
export const isbnCopies = (isbn: string) =>
  unwrap(
    api.GET('/api/v1/library-books/copies/by-isbn/{isbn}', { params: { path: { isbn } } }),
  ).then((r) => r.data);

/** What a typed or scanned code stands for: one copy, or every copy of a book. */
export function useCodeLookup(code: { accessionNo: number } | { isbn: string } | null) {
  return useQuery({
    queryKey: [...booksKey, 'lookup', code],
    queryFn: async () =>
      'isbn' in code!
        ? isbnCopies(code.isbn)
        : [
            await unwrap(
              api.GET('/api/v1/library-books/copies/by-accession/{accessionNo}', {
                params: { path: { accessionNo: code!.accessionNo } },
              }),
            ),
          ],
    enabled: code !== null,
    retry: false,
  });
}

export function useLabels(f: { from?: number; to?: number; titleId?: string; noIsbn: boolean }) {
  return useQuery({
    queryKey: [...booksKey, 'labels', f],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/library-books/copies/labels', {
          params: {
            query: {
              from: f.from,
              to: f.to,
              titleId: f.titleId,
              ...(f.noIsbn ? { noIsbn: '1' as const } : {}),
            },
          },
        }),
      ),
    placeholderData: (prev) => prev,
  });
}

export function useLoans(view: 'out' | 'overdue' | 'returned', page: number) {
  return useQuery({
    queryKey: [...booksKey, 'loans', view, page],
    queryFn: () =>
      unwrap(api.GET('/api/v1/library-books/loans', { params: { query: { view, page } } })),
    placeholderData: (prev) => prev,
  });
}

/** Issue, return and renew: every loan change refreshes the desk, lists and books. */
export function useLoanActions() {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: booksKey });
  return {
    issue: useMutation({
      mutationFn: (body: LibraryIssue) => unwrap(api.POST('/api/v1/library-books/loans', { body })),
      onSuccess: done,
    }),
    giveBack: useMutation({
      mutationFn: ({ id, waiveFine }: { id: string; waiveFine?: string | null }) =>
        unwrap(
          api.POST('/api/v1/library-books/loans/{id}/return', {
            params: { path: { id } },
            body: { waiveFine: waiveFine ?? null },
          }),
        ),
      onSuccess: done,
    }),
    lost: useMutation({
      mutationFn: ({ id, body }: { id: string; body: LibraryLost }) =>
        unwrap(
          api.POST('/api/v1/library-books/loans/{id}/lost', { params: { path: { id } }, body }),
        ),
      onSuccess: done,
    }),
    renew: useMutation({
      mutationFn: (id: string) =>
        unwrap(api.POST('/api/v1/library-books/loans/{id}/renew', { params: { path: { id } } })),
      onSuccess: done,
    }),
  };
}

/** Parent card: the child's books out and recently back. */
export function useChildBooks(studentId: string) {
  return useQuery({
    queryKey: [...booksKey, 'child', studentId],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/library-books/children/{studentId}', {
          params: { path: { studentId } },
        }),
      ),
  });
}
