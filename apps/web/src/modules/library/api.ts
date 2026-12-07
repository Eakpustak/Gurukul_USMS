import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  LibraryCategory,
  LibraryResourceCreate,
  LibraryResourceUpdate,
  LibraryStatus,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const libraryKey = ['library'] as const;

export interface LibraryFilters {
  classId?: string;
  subjectId?: string;
  category?: LibraryCategory;
  status?: LibraryStatus;
  q?: string;
}

export function useLibraryOptions() {
  return useQuery({
    queryKey: [...libraryKey, 'options'],
    queryFn: () => unwrap(api.GET('/api/v1/library/options')),
  });
}

export function useLibrary(f: LibraryFilters) {
  return useQuery({
    queryKey: [...libraryKey, 'list', f],
    queryFn: () => unwrap(api.GET('/api/v1/library/resources', { params: { query: f } })),
    placeholderData: (prev) => prev,
  });
}

export function useChildLibrary(studentId: string) {
  return useQuery({
    queryKey: [...libraryKey, 'child', studentId],
    queryFn: () =>
      unwrap(api.GET('/api/v1/library/children/{studentId}', { params: { path: { studentId } } })),
  });
}

type Action =
  | { kind: 'create'; body: LibraryResourceCreate }
  | { kind: 'update'; id: string; body: LibraryResourceUpdate }
  | { kind: 'file'; id: string; fileName: string; data: string }
  | { kind: 'publish' | 'archive' | 'delete'; id: string };

/** Every change to a resource; refreshes the library lists. */
export function useLibraryAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: Action) => {
      switch (a.kind) {
        case 'create':
          return unwrap(api.POST('/api/v1/library/resources', { body: a.body as never }));
        case 'update':
          return unwrap(
            api.PATCH('/api/v1/library/resources/{id}', {
              params: { path: { id: a.id } },
              body: a.body as never,
            }),
          );
        case 'file':
          return unwrap(
            api.PUT('/api/v1/library/resources/{id}/file', {
              params: { path: { id: a.id } },
              body: { fileName: a.fileName, data: a.data },
            }),
          );
        case 'publish':
          return unwrap(
            api.POST('/api/v1/library/resources/{id}/publish', { params: { path: { id: a.id } } }),
          );
        case 'archive':
          return unwrap(
            api.POST('/api/v1/library/resources/{id}/archive', { params: { path: { id: a.id } } }),
          );
        case 'delete':
          return unwrap(
            api.DELETE('/api/v1/library/resources/{id}', { params: { path: { id: a.id } } }),
          );
      }
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: libraryKey }),
  });
}
