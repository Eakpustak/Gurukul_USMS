import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ExpenseCategoryInput, ExpenseInput, ExpenseStatus } from '@usms/shared';
import { api, getAccessToken, refreshSession, unwrap } from '../../lib/api';

export const expensesKey = ['expenses'] as const;

export function useExpenseSetup() {
  return useQuery({
    queryKey: [...expensesKey, 'setup'],
    queryFn: () => unwrap(api.GET('/api/v1/expenses/setup')),
  });
}

export function useExpenses(month: string, status?: ExpenseStatus) {
  return useQuery({
    queryKey: [...expensesKey, 'list', month, status],
    queryFn: () => unwrap(api.GET('/api/v1/expenses/', { params: { query: { month, status } } })),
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

function useM<T, R>(fn: (v: T) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: expensesKey }),
  });
}

export function useExpenseActions() {
  return {
    record: useM((body: ExpenseInput) => unwrap(api.POST('/api/v1/expenses/', { body }))),
    approve: useM((id: string) =>
      unwrap(api.POST('/api/v1/expenses/{id}/approve', { params: { path: { id } }, body: {} })),
    ),
    decline: useM(({ id, note }: { id: string; note: string }) =>
      unwrap(
        api.POST('/api/v1/expenses/{id}/decline', { params: { path: { id } }, body: { note } }),
      ),
    ),
    cancel: useM(({ id, reason }: { id: string; reason: string }) =>
      unwrap(
        api.POST('/api/v1/expenses/{id}/cancel', { params: { path: { id } }, body: { reason } }),
      ),
    ),
    starters: useM(() => unwrap(api.POST('/api/v1/expenses/categories/starters'))),
    addCategory: useM((body: ExpenseCategoryInput) =>
      unwrap(api.POST('/api/v1/expenses/categories', { body })),
    ),
    updateCategory: useM(({ id, body }: { id: string; body: ExpenseCategoryInput }) =>
      unwrap(api.PUT('/api/v1/expenses/categories/{id}', { params: { path: { id } }, body })),
    ),
    saveSettings: useM((approvalLimitPaise: number) =>
      unwrap(api.PUT('/api/v1/expenses/settings', { body: { approvalLimitPaise } })),
    ),
  };
}
