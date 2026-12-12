import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Certificate,
  CertificateCreate,
  CertificateStatus,
  CertificateType,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const certificatesKey = ['certificates'] as const;

export function useCertificates(q: {
  status?: CertificateStatus;
  type?: CertificateType;
  q?: string;
}) {
  return useQuery({
    queryKey: [...certificatesKey, 'list', q],
    placeholderData: (prev) => prev,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/certificates', {
          params: {
            query: {
              ...(q.status ? { status: q.status } : {}),
              ...(q.type ? { type: q.type } : {}),
              ...(q.q ? { q: q.q } : {}),
            },
          },
        }),
      ),
  });
}

export function useCertificate(id: string | undefined) {
  return useQuery({
    queryKey: [...certificatesKey, 'one', id],
    enabled: !!id,
    queryFn: () => unwrap(api.GET('/api/v1/certificates/{id}', { params: { path: { id: id! } } })),
  });
}

export function usePreview(
  studentId: string | undefined,
  type: CertificateType,
  opts: { leftOn?: string; fy?: number; periodYearId?: string } = {},
) {
  return useQuery({
    queryKey: [...certificatesKey, 'preview', studentId, type, opts],
    placeholderData: (prev) => prev,
    enabled: !!studentId,
    retry: false,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/certificates/preview', {
          params: { query: { studentId: studentId!, type, ...opts } },
        }),
      ),
  });
}

/** Students to pick from (students HTTP API; web modules don't import each other). */
export function useStudentSearch(q: string) {
  return useQuery({
    queryKey: ['students', 'list', { q, pageSize: 8, status: 'all' }],
    enabled: q.length >= 2,
    queryFn: () =>
      unwrap(api.GET('/api/v1/students', { params: { query: { q, pageSize: 8, status: 'all' } } })),
  });
}

type Action =
  | { kind: 'create'; body: CertificateCreate }
  | { kind: 'issue'; id: string; duesReason?: string | null }
  | { kind: 'copy'; id: string; reason: string }
  | { kind: 'decline'; id: string; reason: string }
  | { kind: 'cancel'; id: string; reason: string };

/** Every change answers with the certificate; the register is refetched. */
export function useCertificateAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: Action): Promise<Certificate> => {
      switch (a.kind) {
        case 'create':
          return unwrap(api.POST('/api/v1/certificates', { body: a.body as never })) as never;
        case 'issue':
          return unwrap(
            api.POST('/api/v1/certificates/{id}/issue', {
              params: { path: { id: a.id } },
              body: { duesReason: a.duesReason ?? null },
            }),
          ) as never;
        case 'copy':
          return unwrap(
            api.POST('/api/v1/certificates/{id}/copies', {
              params: { path: { id: a.id } },
              body: { reason: a.reason },
            }),
          ) as never;
        case 'decline':
          return unwrap(
            api.POST('/api/v1/certificates/{id}/decline', {
              params: { path: { id: a.id } },
              body: { reason: a.reason },
            }),
          ) as never;
        case 'cancel':
          return unwrap(
            api.POST('/api/v1/certificates/{id}/cancel', {
              params: { path: { id: a.id } },
              body: { reason: a.reason },
            }),
          ) as never;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: certificatesKey }),
  });
}
