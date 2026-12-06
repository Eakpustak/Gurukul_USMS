import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BellScheduleInput } from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const timetableKey = ['timetable'] as const;

/** The school's bell schedules, the year's class names and whether the caller may change them. */
export function useBellSchedules() {
  return useQuery({
    queryKey: [...timetableKey, 'bells'],
    queryFn: () => unwrap(api.GET('/api/v1/timetable/bell-schedules')),
  });
}

export function useSaveBellSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: string; body: BellScheduleInput }) =>
      v.id
        ? unwrap(
            api.PUT('/api/v1/timetable/bell-schedules/{id}', {
              params: { path: { id: v.id } },
              body: v.body as never,
            }),
          )
        : unwrap(api.POST('/api/v1/timetable/bell-schedules', { body: v.body as never })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: timetableKey }),
  });
}

export function useDeleteBellSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/timetable/bell-schedules/{id}', { params: { path: { id } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: timetableKey }),
  });
}
