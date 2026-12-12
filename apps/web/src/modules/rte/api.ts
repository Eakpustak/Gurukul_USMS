import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '../../lib/api';

export const rteKey = ['rte'] as const;

export function useRte(q: { yearId?: string; ended: boolean }) {
  return useQuery({
    queryKey: [...rteKey, 'list', q],
    placeholderData: (prev) => prev,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/rte', {
          params: {
            query: {
              ...(q.yearId ? { yearId: q.yearId } : {}),
              ...(q.ended ? { ended: true } : {}),
            },
          },
        }),
      ),
  });
}

/** Current students to pick from (students HTTP API; web modules don't import each other). */
export function useStudentSearch(q: string) {
  return useQuery({
    queryKey: ['students', 'list', { q, pageSize: 8 }],
    enabled: q.length >= 2,
    queryFn: () => unwrap(api.GET('/api/v1/students', { params: { query: { q, pageSize: 8 } } })),
  });
}

export function useRteActions() {
  const qc = useQueryClient();
  const done = () => {
    void qc.invalidateQueries({ queryKey: rteKey });
    void qc.invalidateQueries({ queryKey: ['fees'] });
  };
  return {
    mark: useMutation({
      mutationFn: (body: {
        studentId: string;
        allottedOn: string;
        allotmentRef?: string;
        note?: string;
      }) => unwrap(api.POST('/api/v1/rte', { body })),
      onSuccess: done,
    }),
    end: useMutation({
      mutationFn: ({ id, ...body }: { id: string; endedOn: string; reason: string }) =>
        unwrap(api.POST('/api/v1/rte/{id}/end', { params: { path: { id } }, body })),
      onSuccess: done,
    }),
    apply: useMutation({
      mutationFn: (yearId: string) => unwrap(api.POST('/api/v1/rte/apply', { body: { yearId } })),
      onSuccess: done,
    }),
    settings: useMutation({
      mutationFn: (headIds: string[]) =>
        unwrap(api.PUT('/api/v1/rte/settings', { body: { headIds } })),
      onSuccess: done,
    }),
  };
}
