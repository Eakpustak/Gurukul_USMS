import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  FeeClassPut,
  FeeHeadInput,
  FeeHeadPatch,
  FeeHeadPlanPut,
  FeeInstallmentInput,
  FeeInstallmentPatch,
  FeeInstallmentQuick,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const feesKey = ['fees'] as const;

export function useFeeHeads() {
  return useQuery({
    queryKey: [...feesKey, 'heads'],
    queryFn: () => unwrap(api.GET('/api/v1/fees/heads')),
  });
}

/** A year's structure (default: the current year). */
export function useFeeStructure(yearId?: string) {
  return useQuery({
    queryKey: [...feesKey, 'structure', yearId ?? 'current'],
    queryFn: () =>
      unwrap(api.GET('/api/v1/fees/structures', { params: { query: yearId ? { yearId } : {} } })),
  });
}

/** A year's installment plan (default: the current year). */
export function useFeePlan(yearId?: string) {
  return useQuery({
    queryKey: [...feesKey, 'plan', yearId ?? 'current'],
    queryFn: () =>
      unwrap(api.GET('/api/v1/fees/plan', { params: { query: yearId ? { yearId } : {} } })),
  });
}

/** Every write refreshes heads, structures and the activity feed. */
function useWrite<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: feesKey });
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export const useCreateFeeHead = () =>
  useWrite((body: FeeHeadInput) => unwrap(api.POST('/api/v1/fees/heads', { body: body as never })));

export const useUpdateFeeHead = () =>
  useWrite(({ id, body }: { id: string; body: FeeHeadPatch }) =>
    unwrap(api.PATCH('/api/v1/fees/heads/{id}', { params: { path: { id } }, body: body as never })),
  );

export const useDeleteFeeHead = () =>
  useWrite((id: string) =>
    unwrap(api.DELETE('/api/v1/fees/heads/{id}', { params: { path: { id } } })),
  );

export const useSaveClassFees = () =>
  useWrite(({ classId, body }: { classId: string; body: FeeClassPut }) =>
    unwrap(api.PUT('/api/v1/fees/structures/{classId}', { params: { path: { classId } }, body })),
  );

export const useCreateInstallment = () =>
  useWrite((body: FeeInstallmentInput) =>
    unwrap(api.POST('/api/v1/fees/installments', { body: body as never })),
  );

export const useQuickInstallments = () =>
  useWrite((body: FeeInstallmentQuick) =>
    unwrap(api.POST('/api/v1/fees/installments/quick-setup', { body })),
  );

export const useUpdateInstallment = () =>
  useWrite(({ id, body }: { id: string; body: FeeInstallmentPatch }) =>
    unwrap(
      api.PATCH('/api/v1/fees/installments/{id}', {
        params: { path: { id } },
        body: body as never,
      }),
    ),
  );

export const useDeleteInstallment = () =>
  useWrite((id: string) =>
    unwrap(api.DELETE('/api/v1/fees/installments/{id}', { params: { path: { id } } })),
  );

export const useSaveHeadPlan = () =>
  useWrite(({ headId, body }: { headId: string; body: FeeHeadPlanPut }) =>
    unwrap(api.PUT('/api/v1/fees/plan/{headId}', { params: { path: { headId } }, body })),
  );
