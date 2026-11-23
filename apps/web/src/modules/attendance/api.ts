import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AttendanceSave } from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const attendanceKey = ['attendance'] as const;

export function useAttendanceDay(date: string | undefined) {
  return useQuery({
    queryKey: [...attendanceKey, 'day', date ?? 'today'],
    queryFn: () =>
      unwrap(api.GET('/api/v1/attendance/day', { params: { query: date ? { date } : {} } })),
  });
}

export function useAttendanceSheet(sectionId: string | undefined, date: string | undefined) {
  return useQuery({
    queryKey: [...attendanceKey, 'sheet', sectionId, date],
    enabled: Boolean(sectionId && date),
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/attendance/sections/{sectionId}/{date}', {
          params: { path: { sectionId: sectionId!, date: date! } },
        }),
      ),
  });
}

export function useSaveAttendance(sectionId: string, date: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AttendanceSave) =>
      unwrap(
        api.PUT('/api/v1/attendance/sections/{sectionId}/{date}', {
          params: { path: { sectionId, date } },
          body: body as never,
        }),
      ),
    onSuccess: (sheet) => {
      qc.setQueryData([...attendanceKey, 'sheet', sectionId, date], sheet);
      void qc.invalidateQueries({ queryKey: [...attendanceKey, 'day'] });
    },
  });
}
