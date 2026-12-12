import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '../../lib/api';

export const rteKey = ['rte'] as const;

export function useRte(q: { yearId?: string; ended: boolean }) {
  return useQuery({
    queryKey: [...rteKey, 'list', q],
    placeholderData: (prev) => prev,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/rte', {
          params: {
            query: {
              ...(q.yearId ? { yearId: q.yearId } : {}),
              ...(q.ended ? { ended: true } : {}),
            },
          },
        }),
      ),
  });
}

/** Current students to pick from (students HTTP API; web modules don't import each other). */
export function useStudentSearch(q: string) {
  return useQuery({
    queryKey: ['students', 'list', { q, pageSize: 8 }],
    enabled: q.length >= 2,
    queryFn: () => unwrap(api.GET('/api/v1/students', { params: { query: { q, pageSize: 8 } } })),
  });
}

export function useRteActions() {
  const qc = useQueryClient();
  const done = () => {
    void qc.invalidateQueries({ queryKey: rteKey });
    void qc.invalidateQueries({ queryKey: ['fees'] });
  };
  return {
    mark: useMutation({
      mutationFn: (body: {
        studentId: string;
        allottedOn: string;
        allotmentRef?: string;
        note?: string;
      }) => unwrap(api.POST('/api/v1/rte', { body })),
      onSuccess: done,
    }),
    end: useMutation({
      mutationFn: ({ id, ...body }: { id: string; endedOn: string; reason: string }) =>
        unwrap(api.POST('/api/v1/rte/{id}/end', { params: { path: { id } }, body })),
      onSuccess: done,
    }),
    apply: useMutation({
      mutationFn: (yearId: string) => unwrap(api.POST('/api/v1/rte/apply', { body: { yearId } })),
      onSuccess: done,
    }),
    settings: useMutation({
      mutationFn: (headIds: string[]) =>
        unwrap(api.PUT('/api/v1/rte/settings', { body: { headIds } })),
      onSuccess: done,
    }),
  };
}

// ── Reimbursement claims (slice 3) ───────────────────────────────────────────────────────────

export function useRteClaims(yearId?: string) {
  return useQuery({
    queryKey: [...rteKey, 'claims', yearId ?? null],
    placeholderData: (prev) => prev,
    queryFn: () =>
      unwrap(api.GET('/api/v1/rte/claims', { params: { query: yearId ? { yearId } : {} } })),
  });
}

export function useRteClaim(id: string | null) {
  return useQuery({
    queryKey: [...rteKey, 'claim', id],
    enabled: !!id,
    queryFn: () => unwrap(api.GET('/api/v1/rte/claims/{id}', { params: { path: { id: id! } } })),
  });
}

export function useRteClaimActions() {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: rteKey });
  const path = (id: string) => ({ params: { path: { id } } });
  return {
    rates: useMutation({
      mutationFn: (body: {
        yearId: string;
        defaultPaise: number | null;
        classes: Array<{ classId: string; amountPaise: number | null }>;
      }) => unwrap(api.PUT('/api/v1/rte/rates', { body })),
      onSuccess: done,
    }),
    create: useMutation({
      mutationFn: (body: { yearId: string; name: string }) =>
        unwrap(api.POST('/api/v1/rte/claims', { body })),
      onSuccess: done,
    }),
    line: useMutation({
      mutationFn: ({
        id,
        lineId,
        ...body
      }: {
        id: string;
        lineId: string;
        included?: boolean;
        excludeReason?: string;
        amountPaise?: number;
      }) =>
        unwrap(
          api.PATCH('/api/v1/rte/claims/{id}/lines/{lineId}', {
            params: { path: { id, lineId } },
            body,
          }),
        ),
      onSuccess: done,
    }),
    submit: useMutation({
      mutationFn: ({ id, ...body }: { id: string; submittedOn: string; reference?: string }) =>
        unwrap(api.POST('/api/v1/rte/claims/{id}/submit', { ...path(id), body })),
      onSuccess: done,
    }),
    pay: useMutation({
      mutationFn: ({
        id,
        ...body
      }: {
        id: string;
        receivedOn: string;
        amountPaise: number;
        reference?: string;
        note?: string;
      }) => unwrap(api.POST('/api/v1/rte/claims/{id}/payments', { ...path(id), body })),
      onSuccess: done,
    }),
    voidPayment: useMutation({
      mutationFn: ({ id, paymentId, reason }: { id: string; paymentId: string; reason: string }) =>
        unwrap(
          api.POST('/api/v1/rte/claims/{id}/payments/{paymentId}/void', {
            params: { path: { id, paymentId } },
            body: { reason },
          }),
        ),
      onSuccess: done,
    }),
    close: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        unwrap(api.POST('/api/v1/rte/claims/{id}/close', { ...path(id), body: { reason } })),
      onSuccess: done,
    }),
    cancel: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        unwrap(api.POST('/api/v1/rte/claims/{id}/cancel', { ...path(id), body: { reason } })),
      onSuccess: done,
    }),
  };
}

// ── Scholarships (slice 4) ───────────────────────────────────────────────────────────────────

export function useScholarships(q: {
  yearId?: string;
  schemeId?: string;
  status?: string;
  q?: string;
}) {
  return useQuery({
    queryKey: [...rteKey, 'scholarships', q],
    placeholderData: (prev) => prev,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/rte/scholarships', {
          params: {
            query: Object.fromEntries(Object.entries(q).filter(([, v]) => v)) as never,
          },
        }),
      ),
  });
}

type Giver = 'state' | 'central' | 'trust' | 'other';
type PaysTo = 'parent' | 'school';

export function useScholarshipActions() {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: rteKey });
  const path = (id: string) => ({ params: { path: { id } } });
  return {
    createScheme: useMutation({
      mutationFn: (body: {
        name: string;
        giver: Giver;
        amountPaise?: number | null;
        applyBy?: string | null;
        paysTo: PaysTo;
      }) => unwrap(api.POST('/api/v1/rte/schemes', { body })),
      onSuccess: done,
    }),
    updateScheme: useMutation({
      mutationFn: ({
        id,
        ...body
      }: {
        id: string;
        name?: string;
        giver?: Giver;
        amountPaise?: number | null;
        applyBy?: string | null;
        paysTo?: PaysTo;
        active?: boolean;
      }) => unwrap(api.PATCH('/api/v1/rte/schemes/{id}', { ...path(id), body })),
      onSuccess: done,
    }),
    create: useMutation({
      mutationFn: (body: {
        schemeId: string;
        studentId: string;
        yearId: string;
        appliedOn: string;
        applicationNo?: string;
        note?: string;
      }) => unwrap(api.POST('/api/v1/rte/scholarships', { body })),
      onSuccess: done,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: { id: string; applicationNo?: string; note?: string }) =>
        unwrap(api.PATCH('/api/v1/rte/scholarships/{id}', { ...path(id), body })),
      onSuccess: done,
    }),
    move: useMutation({
      mutationFn: ({
        id,
        ...body
      }: {
        id: string;
        to: 'verified' | 'sanctioned' | 'rejected' | 'withdrawn';
        on?: string;
        amountPaise?: number;
        reason?: string;
      }) => unwrap(api.POST('/api/v1/rte/scholarships/{id}/move', { ...path(id), body })),
      onSuccess: done,
    }),
    receive: useMutation({
      mutationFn: ({
        id,
        ...body
      }: {
        id: string;
        receivedOn: string;
        amountPaise: number;
        reference?: string;
        paidTo: PaysTo;
      }) => unwrap(api.POST('/api/v1/rte/scholarships/{id}/receive', { ...path(id), body })),
      onSuccess: done,
    }),
  };
}
