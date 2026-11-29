import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EventInput } from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const eventsKey = ['events'] as const;

/** Events + holidays overlapping `from`..`to` (default: the next 30 days). */
export function useEvents(from?: string, to?: string) {
  return useQuery({
    queryKey: [...eventsKey, from ?? 'today', to ?? 'next'],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/events', {
          params: { query: { ...(from ? { from } : {}), ...(to ? { to } : {}) } },
        }),
      ),
  });
}

export function useSaveEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: EventInput }) =>
      id
        ? unwrap(api.PUT('/api/v1/events/{id}', { params: { path: { id } }, body: body as never }))
        : unwrap(api.POST('/api/v1/events', { body: body as never })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: eventsKey }),
  });
}

export function useDeleteEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/events/{id}', { params: { path: { id } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: eventsKey }),
  });
}

/** Current-year sections for the "Chosen classes" picker (managers). */
export function useEventAudiences(enabled: boolean) {
  return useQuery({
    queryKey: [...eventsKey, 'audiences'],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/events/audiences')),
  });
}
