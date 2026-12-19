import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SavedReportInput } from '@usms/shared';
import { api, getAccessToken, refreshSession, unwrap } from '../../lib/api';

const key = ['reports'] as const;

export function useIncomeExpense(from: string, to: string) {
  return useQuery({
    queryKey: [...key, 'income-expense', from, to],
    queryFn: () =>
      unwrap(api.GET('/api/v1/reports/income-expense', { params: { query: { from, to } } })),
  });
}

export function useSavedReports() {
  return useQuery({
    queryKey: [...key, 'saved'],
    queryFn: () => unwrap(api.GET('/api/v1/reports/saved')),
  });
}

export function useSavedActions() {
  const qc = useQueryClient();
  const onSuccess = () => qc.invalidateQueries({ queryKey: [...key, 'saved'] });
  return {
    save: useMutation({
      mutationFn: (body: SavedReportInput) => unwrap(api.POST('/api/v1/reports/saved', { body })),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (id: string) =>
        unwrap(api.DELETE('/api/v1/reports/saved/{id}', { params: { path: { id } } })),
      onSuccess,
    }),
  };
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
