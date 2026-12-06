import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BellScheduleInput, CellPut } from '@usms/shared';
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

/** Classes and sections of the current year, from the academics HTTP API (for the picker). */
export function useClassOptions() {
  return useQuery({
    queryKey: ['academics', 'classes'],
    queryFn: () => unwrap(api.GET('/api/v1/academics/classes')),
  });
}

/** A section's weekly grid. */
export function useGrid(sectionId: string | undefined) {
  return useQuery({
    queryKey: [...timetableKey, 'grid', sectionId],
    enabled: Boolean(sectionId),
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/timetable/sections/{sectionId}/grid', {
          params: { path: { sectionId: sectionId! } },
        }),
      ),
  });
}

export function useSaveCell(sectionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CellPut) =>
      unwrap(
        api.PUT('/api/v1/timetable/sections/{sectionId}/cells', {
          params: { path: { sectionId } },
          body: body as never,
        }),
      ),
    onSuccess: (g) => {
      qc.setQueryData([...timetableKey, 'grid', sectionId], g);
      void qc.invalidateQueries({ queryKey: timetableKey });
    },
  });
}
