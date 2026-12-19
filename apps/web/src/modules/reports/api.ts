import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SavedReportInput } from '@usms/shared';
import { api, unwrap } from '../../lib/api';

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
