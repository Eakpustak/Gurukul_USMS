import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createApiClient } from '@usms/api-client';
import type {
  BillingPaymentCreate,
  InvoiceExtend,
  BillingPlanPut,
  BillingProductCreate,
  BillingSettingsPut,
  MessagingCreditCreate,
  MessagingPlanPut,
  PlatformLoginResult,
  PlatformOperator,
  PlatformSchool,
  PlatformSchoolCreate,
  ServiceKind,
} from '@usms/shared';
import { ApiError, unwrap } from '../lib/api';

/**
 * Platform console client (ADR-025). The session is an httpOnly cookie scoped to
 * /api/v1/platform, and every call carries the console header. It never sends the school's
 * bearer token and never refreshes a school session.
 */
const client = createApiClient({
  baseUrl: import.meta.env.VITE_API_URL ?? '',
  headers: { 'x-usms-platform': '1' },
});

const ME = ['platform', 'me'] as const;
const SCHOOLS = ['platform', 'schools'] as const;

/** The signed-in operator, or null when signed out. */
export const useOperator = () =>
  useQuery({
    queryKey: ME,
    queryFn: async (): Promise<PlatformOperator | null> => {
      try {
        return await unwrap(client.GET('/api/v1/platform/me'));
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    retry: false,
    staleTime: 60_000,
  });

export function useSignIn() {
  const qc = useQueryClient();
  const done = (r: PlatformLoginResult) => {
    if (r.status === 'signed-in') qc.setQueryData(ME, r.operator);
    return r;
  };
  return {
    password: (email: string, password: string) =>
      unwrap(client.POST('/api/v1/platform/login', { body: { email, password } })).then(done),
    code: (challenge: string, code: string) =>
      unwrap(client.POST('/api/v1/platform/login/totp', { body: { challenge, code } })).then(done),
  };
}

export function useSignOut() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(client.POST('/api/v1/platform/logout')),
    onSettled: () => {
      qc.removeQueries({ queryKey: ['platform'] });
      qc.setQueryData(ME, null);
    },
  });
}

export function useChangePassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { current: string; next: string }) =>
      unwrap(client.POST('/api/v1/platform/me/password', { body })),
    onSuccess: (op) => qc.setQueryData(ME, op),
  });
}

export function useTotp() {
  const qc = useQueryClient();
  const set = (op: PlatformOperator) => qc.setQueryData(ME, op);
  return {
    setup: useMutation({
      mutationFn: () => unwrap(client.POST('/api/v1/platform/me/totp/setup')),
    }),
    enable: useMutation({
      mutationFn: (code: string) =>
        unwrap(client.POST('/api/v1/platform/me/totp/enable', { body: { code } })),
      onSuccess: set,
    }),
    disable: useMutation({
      mutationFn: (password: string) =>
        unwrap(client.POST('/api/v1/platform/me/totp/disable', { body: { password } })),
      onSuccess: set,
    }),
  };
}

export const useSchools = () =>
  useQuery({
    queryKey: SCHOOLS,
    queryFn: () => unwrap(client.GET('/api/v1/platform/schools')),
  });

export function useCreateSchool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PlatformSchoolCreate) =>
      unwrap(client.POST('/api/v1/platform/schools', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform'] }),
  });
}

export function useUpdateSchool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string;
      name?: string;
      status?: PlatformSchool['status'];
      parentLanguages?: PlatformSchool['parentLanguages'];
      colours?: PlatformSchool['colours'];
      lightShade?: PlatformSchool['lightShade'];
    }) => unwrap(client.PATCH('/api/v1/platform/schools/{id}', { params: { path: { id } }, body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform'] }),
  });
}

export const useActivity = () =>
  useQuery({
    queryKey: ['platform', 'audit'],
    queryFn: () =>
      unwrap(client.GET('/api/v1/platform/audit', { params: { query: { limit: 100 } } })),
  });

/* ── Services (email, SMS, Google) and deleting a school ── */

const SERVICES = (schoolId?: string) => ['platform', 'services', schoolId ?? 'platform'] as const;

export const useServices = (schoolId?: string) =>
  useQuery({
    queryKey: SERVICES(schoolId),
    queryFn: () =>
      unwrap(
        client.GET('/api/v1/platform/services', {
          params: { query: schoolId ? { schoolId } : {} },
        }),
      ),
  });

export function useSaveService(schoolId?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      kind,
      settings,
      secret,
    }: {
      kind: ServiceKind;
      settings: Record<string, unknown>;
      secret?: string;
    }) =>
      unwrap(
        client.PUT('/api/v1/platform/services/{kind}', {
          params: { path: { kind } },
          body: {
            settings,
            ...(schoolId ? { schoolId } : {}),
            ...(secret !== undefined ? { secret } : {}),
          },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform', 'services'] }),
  });
}

export function useRemoveService(schoolId?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (kind: ServiceKind) =>
      unwrap(
        client.DELETE('/api/v1/platform/services/{kind}', {
          params: { path: { kind }, query: schoolId ? { schoolId } : {} },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform', 'services'] }),
  });
}

const APP_VERSION = ['platform', 'app-version'] as const;
export const useAppVersion = () =>
  useQuery({
    queryKey: APP_VERSION,
    queryFn: () => unwrap(client.GET('/api/v1/platform/app-version')),
  });
export function useSaveAppVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { latest: string; minimum: string; storeUrl: string }) =>
      unwrap(client.PUT('/api/v1/platform/app-version', { body })),
    onSuccess: (data) => qc.setQueryData(APP_VERSION, data),
  });
}

export function useTestService(schoolId?: string) {
  return useMutation({
    mutationFn: ({ kind, to }: { kind: 'email' | 'sms' | 'push'; to?: string }) =>
      unwrap(
        client.POST('/api/v1/platform/services/{kind}/test', {
          params: { path: { kind } },
          body: { to, ...(schoolId ? { schoolId } : {}) },
        }),
      ),
  });
}

export function useDeleteSchool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string;
      confirm: string;
      password: string;
      code?: string;
    }) =>
      unwrap(
        client.POST('/api/v1/platform/schools/{id}/delete', { params: { path: { id } }, body }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform'] }),
  });
}

/** A school's Super Admins, for a password reset (ADR-025 (8)). */
export const useSchoolAdmins = (id: string | undefined) =>
  useQuery({
    queryKey: [...SCHOOLS, id, 'admins'],
    enabled: !!id,
    queryFn: () =>
      unwrap(client.GET('/api/v1/platform/schools/{id}/admins', { params: { path: { id: id! } } })),
  });

export function useResetSchoolAdmin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      userId,
      ...body
    }: {
      id: string;
      userId: string;
      password: string;
      code?: string;
    }) =>
      unwrap(
        client.POST('/api/v1/platform/schools/{id}/admins/{userId}/reset', {
          params: { path: { id, userId } },
          body,
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform'] }),
  });
}

export function useRestoreSchool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(client.POST('/api/v1/platform/schools/{id}/restore', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform'] }),
  });
}

/* ── Billing (ADR-026): catalogue and each school's plan ── */

const BILLING = ['platform', 'billing'] as const;

export const useCatalogue = () =>
  useQuery({
    queryKey: [...BILLING, 'products'],
    queryFn: () => unwrap(client.GET('/api/v1/platform/billing/products')),
  });

export function useSaveProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id?: string } & BillingProductCreate) =>
      id
        ? unwrap(
            client.PATCH('/api/v1/platform/billing/products/{id}', {
              params: { path: { id } },
              body: {
                name: body.name,
                description: body.description,
                modules: body.modules,
                pricePaise: body.pricePaise,
              },
            }),
          )
        : unwrap(client.POST('/api/v1/platform/billing/products', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform'] }),
  });
}

export function useArchiveProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'active' | 'archived' }) =>
      unwrap(
        client.PATCH('/api/v1/platform/billing/products/{id}', {
          params: { path: { id } },
          body: { status },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform'] }),
  });
}

export const usePlan = (schoolId: string) =>
  useQuery({
    queryKey: [...BILLING, 'plan', schoolId],
    queryFn: () =>
      unwrap(
        client.GET('/api/v1/platform/schools/{id}/plan', { params: { path: { id: schoolId } } }),
      ),
  });

export function useSavePlan(schoolId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BillingPlanPut) =>
      unwrap(
        client.PUT('/api/v1/platform/schools/{id}/plan', {
          params: { path: { id: schoolId } },
          body,
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform'] }),
  });
}

export function useRemovePlan(schoolId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      unwrap(
        client.DELETE('/api/v1/platform/schools/{id}/plan', {
          params: { path: { id: schoolId } },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform'] }),
  });
}

export const useBillingSettings = () =>
  useQuery({
    queryKey: [...BILLING, 'settings'],
    queryFn: () => unwrap(client.GET('/api/v1/platform/billing/settings')),
  });

export function useSaveBillingSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BillingSettingsPut) =>
      unwrap(client.PUT('/api/v1/platform/billing/settings', { body })),
    onSuccess: (r) => qc.setQueryData([...BILLING, 'settings'], r),
  });
}

export const useInvoices = () =>
  useQuery({
    queryKey: [...BILLING, 'invoices'],
    queryFn: () =>
      unwrap(client.GET('/api/v1/platform/billing/invoices', { params: { query: {} } })),
  });

export const useInvoicePayments = (invoiceId: string) =>
  useQuery({
    queryKey: [...BILLING, 'payments', invoiceId],
    queryFn: () =>
      unwrap(
        client.GET('/api/v1/platform/billing/invoices/{id}/payments', {
          params: { path: { id: invoiceId } },
        }),
      ),
  });

export function useExtendInvoice(invoiceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: InvoiceExtend) =>
      unwrap(
        client.POST('/api/v1/platform/billing/invoices/{id}/extend', {
          params: { path: { id: invoiceId } },
          body,
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...BILLING, 'invoices'] }),
  });
}

export function usePaymentActions(invoiceId: string) {
  const qc = useQueryClient();
  const done = (r: unknown) => {
    qc.setQueryData([...BILLING, 'payments', invoiceId], r);
    void qc.invalidateQueries({ queryKey: [...BILLING, 'invoices'] });
  };
  return {
    record: useMutation({
      mutationFn: (body: BillingPaymentCreate) =>
        unwrap(
          client.POST('/api/v1/platform/billing/invoices/{id}/payments', {
            params: { path: { id: invoiceId } },
            body,
          }),
        ),
      onSuccess: done,
    }),
    clear: useMutation({
      mutationFn: ({ id, clearedOn }: { id: string; clearedOn: string }) =>
        unwrap(
          client.POST('/api/v1/platform/billing/payments/{id}/clear', {
            params: { path: { id } },
            body: { clearedOn },
          }),
        ),
      onSuccess: done,
    }),
    void: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        unwrap(
          client.POST('/api/v1/platform/billing/payments/{id}/void', {
            params: { path: { id } },
            body: { reason },
          }),
        ),
      onSuccess: done,
    }),
  };
}

/* ------------------------------------------- messages on EakPustak's account */

const MESSAGING = ['platform', 'messaging'] as const;

export const useMessaging = (schoolId: string) =>
  useQuery({
    queryKey: [...MESSAGING, schoolId],
    queryFn: () =>
      unwrap(
        client.GET('/api/v1/platform/schools/{id}/messaging', {
          params: { path: { id: schoolId } },
        }),
      ),
  });

export function useMessagingActions(schoolId: string) {
  const qc = useQueryClient();
  const params = { path: { id: schoolId } };
  const onSuccess = () => qc.invalidateQueries({ queryKey: [...MESSAGING, schoolId] });
  return {
    save: useMutation({
      mutationFn: (body: MessagingPlanPut) =>
        unwrap(
          client.PUT('/api/v1/platform/schools/{id}/messaging', { params, body: body as never }),
        ),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: () =>
        unwrap(client.DELETE('/api/v1/platform/schools/{id}/messaging', { params })),
      onSuccess,
    }),
    credits: useMutation({
      mutationFn: (body: MessagingCreditCreate) =>
        unwrap(
          client.POST('/api/v1/platform/schools/{id}/messaging/credits', {
            params,
            body: body as never,
          }),
        ),
      onSuccess,
    }),
  };
}
