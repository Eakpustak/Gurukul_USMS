import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  PayHeadInput,
  PayBankAccountInput,
  PayRunLineUpdate,
  PayRunPay,
  PaySalaryInput,
  PaySalaryUpdate,
  PayStatutoryInput,
  PayTemplateInput,
} from '@usms/shared';
import { api, getAccessToken, refreshSession, unwrap } from '../../lib/api';

export const payrollKey = ['payroll'] as const;

export function useSetup() {
  return useQuery({
    queryKey: [...payrollKey, 'setup'],
    queryFn: () => unwrap(api.GET('/api/v1/payroll/setup')),
  });
}

export function useSalaries(month: string) {
  return useQuery({
    queryKey: [...payrollKey, 'salaries', month],
    queryFn: () => unwrap(api.GET('/api/v1/payroll/salaries', { params: { query: { month } } })),
  });
}

export function useSalaryHistory(staffId: string | null) {
  return useQuery({
    queryKey: [...payrollKey, 'history', staffId],
    enabled: !!staffId,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/payroll/salaries/staff/{id}', { params: { path: { id: staffId! } } }),
      ),
  });
}

export function useRun(month: string) {
  return useQuery({
    queryKey: [...payrollKey, 'run', month],
    queryFn: () =>
      unwrap(api.GET('/api/v1/payroll/runs/month/{month}', { params: { path: { month } } })),
  });
}

export function useRuns() {
  return useQuery({
    queryKey: [...payrollKey, 'runs'],
    queryFn: () => unwrap(api.GET('/api/v1/payroll/runs')),
  });
}

export function useBankAccounts() {
  return useQuery({
    queryKey: [...payrollKey, 'bank'],
    queryFn: () => unwrap(api.GET('/api/v1/payroll/bank-accounts')),
  });
}

/** Downloads a file the API sends (e.g. the bank transfer CSV), with the in-memory token. */
export async function downloadFile(path: string, fileName: string) {
  const get = () =>
    fetch(`/api/v1${path}`, { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } });
  let res = await get();
  if (res.status === 401) {
    await refreshSession();
    res = await get();
  }
  if (!res.ok) {
    const problem = (await res.json().catch(() => null)) as { detail?: string } | null;
    throw new Error(problem?.detail ?? `The file didn't download (${res.status}).`);
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function useMyPayslips() {
  return useQuery({
    queryKey: [...payrollKey, 'mine'],
    queryFn: () => unwrap(api.GET('/api/v1/payroll/my/payslips')),
  });
}

/**
 * Opens a payslip PDF in a new tab (the token lives in memory, so a plain link can't send it).
 * The tab is opened inside the click, so pop-up blockers allow it.
 */
export async function openPdf(path: string) {
  const tab = window.open('', '_blank');
  const get = () =>
    fetch(`/api/v1${path}`, { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } });
  try {
    let res = await get();
    if (res.status === 401) {
      await refreshSession();
      res = await get();
    }
    if (!res.ok) {
      const problem = (await res.json().catch(() => null)) as { detail?: string } | null;
      throw new Error(problem?.detail ?? `The payslip didn't open (${res.status}).`);
    }
    const url = URL.createObjectURL(await res.blob());
    if (tab) tab.location.href = url;
    else window.location.assign(url);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}

/** A payroll change: refresh all payroll data after it. */
function useM<T, R>(fn: (v: T) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: payrollKey }),
  });
}

export function usePayrollActions() {
  return {
    addHead: useM((body: PayHeadInput) => unwrap(api.POST('/api/v1/payroll/heads', { body }))),
    updateHead: useM(({ id, body }: { id: string; body: PayHeadInput }) =>
      unwrap(api.PUT('/api/v1/payroll/heads/{id}', { params: { path: { id } }, body })),
    ),
    addTemplate: useM((body: PayTemplateInput) =>
      unwrap(api.POST('/api/v1/payroll/templates', { body })),
    ),
    updateTemplate: useM(({ id, body }: { id: string; body: PayTemplateInput }) =>
      unwrap(api.PUT('/api/v1/payroll/templates/{id}', { params: { path: { id } }, body })),
    ),
    saveStatutory: useM((body: PayStatutoryInput) =>
      unwrap(api.PUT('/api/v1/payroll/statutory', { body })),
    ),
    prepareRun: useM((month: string) =>
      unwrap(api.POST('/api/v1/payroll/runs', { body: { month } })),
    ),
    updateRunLine: useM(({ id, body }: { id: string; body: PayRunLineUpdate }) =>
      unwrap(api.PUT('/api/v1/payroll/runs/lines/{id}', { params: { path: { id } }, body })),
    ),
    approveRun: useM((id: string) =>
      unwrap(api.POST('/api/v1/payroll/runs/{id}/approve', { params: { path: { id } } })),
    ),
    reopenRun: useM(({ id, reason }: { id: string; reason: string }) =>
      unwrap(
        api.POST('/api/v1/payroll/runs/{id}/reopen', {
          params: { path: { id } },
          body: { reason },
        }),
      ),
    ),
    saveBankAccount: useM(({ staffId, body }: { staffId: string; body: PayBankAccountInput }) =>
      unwrap(
        api.PUT('/api/v1/payroll/bank-accounts/{id}', { params: { path: { id: staffId } }, body }),
      ),
    ),
    payRun: useM(({ id, body }: { id: string; body: PayRunPay }) =>
      unwrap(api.POST('/api/v1/payroll/runs/{id}/pay', { params: { path: { id } }, body })),
    ),
    addSalary: useM((body: PaySalaryInput) =>
      unwrap(api.POST('/api/v1/payroll/salaries', { body })),
    ),
    updateSalary: useM(({ id, body }: { id: string; body: PaySalaryUpdate }) =>
      unwrap(api.PUT('/api/v1/payroll/salaries/{id}', { params: { path: { id } }, body })),
    ),
  };
}
