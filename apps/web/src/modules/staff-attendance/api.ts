import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { StaffRegisterSave } from '@usms/shared';
import { api, getAccessToken, refreshSession, unwrap } from '../../lib/api';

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

/** Downloads a file the API sends (CSV), with the in-memory token. */
export async function downloadFile(path: string, fileName: string) {
  const get = () =>
    fetch(`/api/v1${path}`, { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } });
  let res = await get();
  if (res.status === 401) {
    await refreshSession();
    res = await get();
  }
  if (!res.ok) throw new Error(`The file didn't download (${res.status}).`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
