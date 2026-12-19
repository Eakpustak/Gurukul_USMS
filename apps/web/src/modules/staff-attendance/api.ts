import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { StaffRegisterSave } from '@usms/shared';
import { api, unwrap } from '../../lib/api';

const key = ['staff-attendance'] as const;

export function useStaffDay(date: string) {
  return useQuery({
    queryKey: [...key, 'day', date],
    queryFn: () => unwrap(api.GET('/api/v1/staff-attendance/day', { params: { query: { date } } })),
  });
}

export function useStaffMonth(month: string, enabled: boolean) {
  return useQuery({
    queryKey: [...key, 'month', month],
    enabled,
    queryFn: () =>
      unwrap(api.GET('/api/v1/staff-attendance/month', { params: { query: { month } } })),
  });
}

export function useSaveStaffDay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: StaffRegisterSave) =>
      unwrap(api.PUT('/api/v1/staff-attendance/day', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
}
