import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  PayHeadInput,
  PaySalaryInput,
  PaySalaryUpdate,
  PayStatutoryInput,
  PayTemplateInput,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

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
    addSalary: useM((body: PaySalaryInput) =>
      unwrap(api.POST('/api/v1/payroll/salaries', { body })),
    ),
    updateSalary: useM(({ id, body }: { id: string; body: PaySalaryUpdate }) =>
      unwrap(api.PUT('/api/v1/payroll/salaries/{id}', { params: { path: { id } }, body })),
    ),
  };
}
