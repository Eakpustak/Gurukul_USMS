import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  FeeClassPut,
  FeeHeadInput,
  FeeHeadPatch,
  FeeHeadPlanPut,
  FeeInstallmentInput,
  FeeInstallmentPatch,
  FeeInstallmentQuick,
  FeeConcessionCancel,
  FeeConcessionDecision,
  FeeConcessionInput,
  FeeConcessionQuery,
  FeeSettings,
  FeePaymentBounce,
  FeePaymentCancel,
  FeePaymentInput,
  FeePaymentQuery,
  CashDayApprove,
  CashDayClose,
  CashDayReopen,
  CashOutInput,
  FeeSettingsPut,
  FineWaiver,
  ReminderSend,
  OnlineConfirm,
  OnlineOrderInput,
  OnlineOrderQuery,
  OnlineSettingsPut,
  FeeAdjustmentDecision,
  FeeAdjustmentInput,
  FeeAdjustmentQuery,
  CarryInput,
  CarryQuery,
  CreditRefundInput,
  CreditRefundPay,
  CreditRefundQuery,
  BankItemExplain,
  BankLineStatus,
  BankMatch,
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

/* ------------------------------------------------------------ concessions */

export function useConcessions(query: FeeConcessionQuery) {
  return useQuery({
    queryKey: [...feesKey, 'concessions', query],
    queryFn: () => unwrap(api.GET('/api/v1/fees/concessions', { params: { query } })),
  });
}

/** A student's fees after concessions for a year (default: current). */
export function useStudentFees(studentId: string | undefined, yearId?: string) {
  return useQuery({
    queryKey: [...feesKey, 'student', studentId, yearId ?? 'current'],
    enabled: Boolean(studentId),
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/fees/students/{studentId}', {
          params: { path: { studentId: studentId! }, query: yearId ? { yearId } : {} },
        }),
      ),
  });
}

/** Students to pick from (students HTTP API; web modules don't import each other). */
export function useStudentSearch(q: string) {
  return useQuery({
    queryKey: ['students', 'list', { q, pageSize: 8 }],
    enabled: q.length >= 2,
    queryFn: () => unwrap(api.GET('/api/v1/students', { params: { query: { q, pageSize: 8 } } })),
  });
}

export const useAddConcession = () =>
  useWrite((body: FeeConcessionInput) =>
    unwrap(api.POST('/api/v1/fees/concessions', { body: body as never })),
  );

export const useDecideConcession = () =>
  useWrite(({ id, body }: { id: string; body: FeeConcessionDecision }) =>
    unwrap(
      api.POST('/api/v1/fees/concessions/{id}/decide', {
        params: { path: { id } },
        body: body as never,
      }),
    ),
  );

export const useCancelConcession = () =>
  useWrite(({ id, body }: { id: string; body: FeeConcessionCancel }) =>
    unwrap(
      api.POST('/api/v1/fees/concessions/{id}/cancel', {
        params: { path: { id } },
        body: body as never,
      }),
    ),
  );

export const useSaveFeeSettings = () =>
  useWrite((body: FeeSettings | FeeSettingsPut) =>
    unwrap(api.PUT('/api/v1/fees/settings', { body: body as never })),
  );

export function useFeeSettings() {
  return useQuery({
    queryKey: [...feesKey, 'settings'],
    queryFn: () => unwrap(api.GET('/api/v1/fees/settings')),
  });
}

export const useWaiveFine = () =>
  useWrite(({ studentId, dueId, body }: { studentId: string; dueId: string; body: FineWaiver }) =>
    unwrap(
      api.POST('/api/v1/fees/students/{studentId}/dues/{dueId}/fine-waivers', {
        params: { path: { studentId, dueId } },
        body: body as never,
      }),
    ),
  );

/* ------------------------------------------------------------ dues */

/** Who raising an installment's dues would charge now (fresh each time the dialog opens). */
export function useRaisePreview(installmentId: string | undefined) {
  return useQuery({
    queryKey: [...feesKey, 'raise', installmentId],
    enabled: Boolean(installmentId),
    staleTime: 0,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/fees/installments/{id}/raise', {
          params: { path: { id: installmentId! } },
        }),
      ),
  });
}

export const useRaiseDues = () =>
  useWrite((id: string) =>
    unwrap(api.POST('/api/v1/fees/installments/{id}/raise', { params: { path: { id } } })),
  );

export function useStudentDues(studentId: string, yearId?: string) {
  return useQuery({
    queryKey: [...feesKey, 'dues', studentId, yearId ?? 'current'],
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/fees/students/{studentId}/dues', {
          params: { path: { studentId }, query: yearId ? { yearId } : {} },
        }),
      ),
  });
}

/* ------------------------------------------------------------ collection */

export function usePayments(query: FeePaymentQuery) {
  return useQuery({
    queryKey: [...feesKey, 'payments', query],
    queryFn: () => unwrap(api.GET('/api/v1/fees/payments', { params: { query } })),
  });
}

export function useReceipt(id: string | undefined) {
  return useQuery({
    queryKey: [...feesKey, 'receipt', id],
    enabled: Boolean(id),
    queryFn: () =>
      unwrap(api.GET('/api/v1/fees/payments/{id}/receipt', { params: { path: { id: id! } } })),
  });
}

export const useCollect = () =>
  useWrite((body: FeePaymentInput) =>
    unwrap(api.POST('/api/v1/fees/payments', { body: body as never })),
  );

export const useClearPayment = () =>
  useWrite((id: string) =>
    unwrap(api.POST('/api/v1/fees/payments/{id}/clear', { params: { path: { id } } })),
  );

export const useBouncePayment = () =>
  useWrite(({ id, body }: { id: string; body: FeePaymentBounce }) =>
    unwrap(
      api.POST('/api/v1/fees/payments/{id}/bounce', {
        params: { path: { id } },
        body: body as never,
      }),
    ),
  );

export const useCancelReceipt = () =>
  useWrite(({ id, body }: { id: string; body: FeePaymentCancel }) =>
    unwrap(
      api.POST('/api/v1/fees/payments/{id}/cancel', {
        params: { path: { id } },
        body: body as never,
      }),
    ),
  );

/* ------------------------------------------------------------ cashbook */

export function useCashbook(day?: string) {
  return useQuery({
    queryKey: [...feesKey, 'cashbook', day ?? 'today'],
    queryFn: () =>
      unwrap(api.GET('/api/v1/fees/cashbook', { params: { query: day ? { day } : {} } })),
  });
}

export const useCashOut = () =>
  useWrite((body: CashOutInput) =>
    unwrap(api.POST('/api/v1/fees/cashbook/cash-outs', { body: body as never })),
  );

export const useCloseDay = () =>
  useWrite((body: CashDayClose) =>
    unwrap(api.POST('/api/v1/fees/cashbook/close', { body: body as never })),
  );

export const useApproveClose = () =>
  useWrite(({ id, body }: { id: string; body: CashDayApprove }) =>
    unwrap(
      api.POST('/api/v1/fees/cashbook/closes/{id}/approve', {
        params: { path: { id } },
        body: body as never,
      }),
    ),
  );

export const useReopenDay = () =>
  useWrite(({ id, body }: { id: string; body: CashDayReopen }) =>
    unwrap(
      api.POST('/api/v1/fees/cashbook/closes/{id}/reopen', {
        params: { path: { id } },
        body: body as never,
      }),
    ),
  );

/* ------------------------------------------------------------ parents */

export function useChildFees(studentId: string) {
  return useQuery({
    queryKey: [...feesKey, 'child', studentId],
    queryFn: () =>
      unwrap(api.GET('/api/v1/fees/children/{studentId}', { params: { path: { studentId } } })),
  });
}

export function useChildReceipt(studentId: string | undefined, paymentId: string | undefined) {
  return useQuery({
    queryKey: [...feesKey, 'child-receipt', studentId, paymentId],
    enabled: Boolean(studentId && paymentId),
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/fees/children/{studentId}/receipts/{paymentId}', {
          params: { path: { studentId: studentId!, paymentId: paymentId! } },
        }),
      ),
  });
}

/* ------------------------------------------------------------ reports */

export function useCollectionReport(from: string, to: string) {
  return useQuery({
    queryKey: [...feesKey, 'report', 'collection', from, to],
    queryFn: () =>
      unwrap(api.GET('/api/v1/fees/reports/collection', { params: { query: { from, to } } })),
  });
}

export function useDefaulters(query: { overdueDays?: number; classId?: string }) {
  return useQuery({
    queryKey: [...feesKey, 'report', 'defaulters', query],
    queryFn: () => unwrap(api.GET('/api/v1/fees/reports/defaulters', { params: { query } })),
  });
}

export const useSendReminders = () =>
  useWrite((body: ReminderSend) => unwrap(api.POST('/api/v1/fees/reminders', { body })));

/* ------------------------------------------------------------ online payments */

export function useOnlineSettings(enabled = true) {
  return useQuery({
    queryKey: [...feesKey, 'online', 'settings'],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/fees/online/settings')),
  });
}

export const useSaveOnlineSettings = () =>
  useWrite((body: OnlineSettingsPut) =>
    unwrap(api.PUT('/api/v1/fees/online/settings', { body: body as never })),
  );

export const useCheckOnlineKeys = () =>
  useMutation({ mutationFn: () => unwrap(api.POST('/api/v1/fees/online/settings/check')) });

export function useOnlineOrders(query: OnlineOrderQuery) {
  return useQuery({
    queryKey: [...feesKey, 'online', 'orders', query],
    queryFn: () => unwrap(api.GET('/api/v1/fees/online/orders', { params: { query } })),
  });
}

export const useStartOnlinePayment = () =>
  useMutation({
    mutationFn: ({ studentId, body }: { studentId: string; body: OnlineOrderInput }) =>
      unwrap(
        api.POST('/api/v1/fees/children/{studentId}/online-orders', {
          params: { path: { studentId } },
          body,
        }),
      ),
  });

export const useConfirmOnlinePayment = () =>
  useWrite(
    ({ studentId, orderId, body }: { studentId: string; orderId: string; body: OnlineConfirm }) =>
      unwrap(
        api.POST('/api/v1/fees/children/{studentId}/online-orders/{orderId}/confirm', {
          params: { path: { studentId, orderId } },
          body,
        }),
      ),
  );

/** After checkout: where the payment is (polled while the gateway finishes). */
export function useOnlineOrderStatus(studentId: string, orderId: string | null, poll: boolean) {
  return useQuery({
    queryKey: [...feesKey, 'online', 'order', orderId],
    enabled: Boolean(orderId),
    refetchInterval: poll ? 3000 : false,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/fees/children/{studentId}/online-orders/{orderId}', {
          params: { path: { studentId, orderId: orderId! } },
        }),
      ),
  });
}

export const useRetryRefund = () =>
  useWrite((id: string) =>
    unwrap(api.POST('/api/v1/fees/payments/{id}/refund', { params: { path: { id } } })),
  );

/* ------------------------------------------------------------ dashboard */

export function useFeeDashboard() {
  return useQuery({
    queryKey: [...feesKey, 'dashboard'],
    queryFn: () => unwrap(api.GET('/api/v1/fees/dashboard')),
  });
}

/* ------------------------------------------------------------ adjustments */

export function useAdjustments(query: FeeAdjustmentQuery) {
  return useQuery({
    queryKey: [...feesKey, 'adjustments', query],
    queryFn: () => unwrap(api.GET('/api/v1/fees/adjustments', { params: { query } })),
  });
}

export const useAskAdjustment = () =>
  useWrite((body: FeeAdjustmentInput) =>
    unwrap(api.POST('/api/v1/fees/adjustments', { body: body as never })),
  );

export const useDecideAdjustment = () =>
  useWrite(({ id, body }: { id: string; body: FeeAdjustmentDecision }) =>
    unwrap(
      api.POST('/api/v1/fees/adjustments/{id}/decide', {
        params: { path: { id } },
        body: body as never,
      }),
    ),
  );

export const useCancelAdjustment = () =>
  useWrite((id: string) =>
    unwrap(api.POST('/api/v1/fees/adjustments/{id}/cancel', { params: { path: { id } } })),
  );

/* ------------------------------------------------------------ year end */

export function useCarryPreview(query: CarryQuery) {
  return useQuery({
    queryKey: [...feesKey, 'carry', query],
    queryFn: () => unwrap(api.GET('/api/v1/fees/carry-forward', { params: { query } })),
  });
}

export const useCarryForward = () =>
  useWrite((body: CarryInput) => unwrap(api.POST('/api/v1/fees/carry-forward', { body })));

/* ------------------------------------------------------------ credit refunds */

export function useCreditRefunds(query: CreditRefundQuery) {
  return useQuery({
    queryKey: [...feesKey, 'credit-refunds', query],
    queryFn: () => unwrap(api.GET('/api/v1/fees/refunds', { params: { query } })),
  });
}

export const useAskCreditRefund = () =>
  useWrite((body: CreditRefundInput) =>
    unwrap(api.POST('/api/v1/fees/refunds', { body: body as never })),
  );

export const useDecideCreditRefund = () =>
  useWrite(({ id, body }: { id: string; body: FeeAdjustmentDecision }) =>
    unwrap(
      api.POST('/api/v1/fees/refunds/{id}/decide', {
        params: { path: { id } },
        body: body as never,
      }),
    ),
  );

export const usePayCreditRefund = () =>
  useWrite(({ id, body }: { id: string; body: CreditRefundPay }) =>
    unwrap(
      api.POST('/api/v1/fees/refunds/{id}/pay', { params: { path: { id } }, body: body as never }),
    ),
  );

export const useCancelCreditRefund = () =>
  useWrite((id: string) =>
    unwrap(api.POST('/api/v1/fees/refunds/{id}/cancel', { params: { path: { id } } })),
  );

/* ------------------------------------------------------------ opening balances */

export function useOpeningBatches() {
  return useQuery({
    queryKey: [...feesKey, 'opening'],
    queryFn: () => unwrap(api.GET('/api/v1/fees/opening-balances')),
  });
}

export const useSetOpeningDue = () =>
  useWrite(({ id, dueOn }: { id: string; dueOn: string }) =>
    unwrap(
      api.PATCH('/api/v1/fees/opening-balances/{id}', {
        params: { path: { id } },
        body: { dueOn },
      }),
    ),
  );

export const useDecideOpening = () =>
  useWrite(({ id, body }: { id: string; body: FeeAdjustmentDecision }) =>
    unwrap(
      api.POST('/api/v1/fees/opening-balances/{id}/decide', {
        params: { path: { id } },
        body: body as never,
      }),
    ),
  );

export const useCancelOpening = () =>
  useWrite((id: string) =>
    unwrap(api.POST('/api/v1/fees/opening-balances/{id}/cancel', { params: { path: { id } } })),
  );

/* ------------------------------------------------------------ bank reconciliation */

export function useReconciliation(status: BankLineStatus | 'all') {
  return useQuery({
    queryKey: [...feesKey, 'reconciliation', status],
    queryFn: () =>
      unwrap(api.GET('/api/v1/fees/reconciliation', { params: { query: { status } } })),
  });
}

/** A picked file as base64 (no data: prefix). */
export const fileBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(new Error("The file couldn't be read."));
    r.readAsDataURL(file);
  });

export const useUploadStatement = () =>
  useWrite((body: { fileName: string; file: string }) =>
    unwrap(api.POST('/api/v1/fees/reconciliation/statements', { body })),
  );

export const useRematch = () =>
  useWrite(() => unwrap(api.POST('/api/v1/fees/reconciliation/rematch')));

export const useMatchLine = () =>
  useWrite(({ id, body }: { id: string; body: BankMatch }) =>
    unwrap(
      api.POST('/api/v1/fees/reconciliation/lines/{id}/match', { params: { path: { id } }, body }),
    ),
  );

export const useReopenLine = () =>
  useWrite((id: string) =>
    unwrap(api.POST('/api/v1/fees/reconciliation/lines/{id}/reopen', { params: { path: { id } } })),
  );

export const useExplainLine = () =>
  useWrite(({ id, note }: { id: string; note: string }) =>
    unwrap(
      api.POST('/api/v1/fees/reconciliation/lines/{id}/explain', {
        params: { path: { id } },
        body: { note },
      }),
    ),
  );

export const useExplainItem = () =>
  useWrite((body: BankItemExplain) =>
    unwrap(api.POST('/api/v1/fees/reconciliation/items/explain', { body })),
  );
