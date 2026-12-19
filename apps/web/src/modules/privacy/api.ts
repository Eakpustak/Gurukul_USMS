import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ChildConsentInput,
  PaperConsentInput,
  PrivacyNoticeInput,
  PrivacyRequestCreate,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const privacyKey = ['privacy'] as const;

function useWrite<V, R>(mutationFn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => qc.invalidateQueries({ queryKey: privacyKey }),
  });
}

export const useNotices = () =>
  useQuery({
    queryKey: [...privacyKey, 'notice'],
    queryFn: () => unwrap(api.GET('/api/v1/privacy/notice')),
  });
export const usePublishNotice = () =>
  useWrite((body: PrivacyNoticeInput) => unwrap(api.POST('/api/v1/privacy/notice', { body })));

export const useConsentRegister = (sectionId: string | undefined) =>
  useQuery({
    queryKey: [...privacyKey, 'register', sectionId ?? null],
    queryFn: () =>
      unwrap(api.GET('/api/v1/privacy/consents', { params: { query: { sectionId } } })),
  });

export const useStudentConsents = (studentId: string) =>
  useQuery({
    queryKey: [...privacyKey, 'student', studentId],
    queryFn: () =>
      unwrap(api.GET('/api/v1/privacy/students/{studentId}', { params: { path: { studentId } } })),
  });
export const useRecordPaper = (studentId: string) =>
  useWrite((body: PaperConsentInput) =>
    unwrap(
      api.POST('/api/v1/privacy/students/{studentId}/paper', {
        params: { path: { studentId } },
        body,
      }),
    ),
  );

export const useChildConsents = (studentId: string) =>
  useQuery({
    queryKey: [...privacyKey, 'child', studentId],
    queryFn: () =>
      unwrap(api.GET('/api/v1/privacy/children/{studentId}', { params: { path: { studentId } } })),
  });
export const useAnswerConsents = (studentId: string) =>
  useWrite((body: ChildConsentInput) =>
    unwrap(
      api.POST('/api/v1/privacy/children/{studentId}', { params: { path: { studentId } }, body }),
    ),
  );

export const usePrivacyRequests = () =>
  useQuery({
    queryKey: [...privacyKey, 'requests'],
    queryFn: () => unwrap(api.GET('/api/v1/privacy/requests')),
  });
export const useCreateRequest = () =>
  useWrite((body: PrivacyRequestCreate) => unwrap(api.POST('/api/v1/privacy/requests', { body })));
export const useApproveRequest = () =>
  useWrite(({ id, confirm }: { id: string; confirm?: string }) =>
    unwrap(
      api.POST('/api/v1/privacy/requests/{id}/approve', {
        params: { path: { id } },
        body: confirm ? { confirm } : {},
      }),
    ),
  );
export const useDeclineRequest = () =>
  useWrite(({ id, reason }: { id: string; reason: string }) =>
    unwrap(
      api.POST('/api/v1/privacy/requests/{id}/decline', {
        params: { path: { id } },
        body: { reason },
      }),
    ),
  );
export const useFinishRequest = () =>
  useWrite((id: string) =>
    unwrap(api.POST('/api/v1/privacy/requests/{id}/done', { params: { path: { id } } })),
  );
/** Every fetch is a logged view: never refetched by itself. */
export const useDataCopy = (id: string) =>
  useQuery({
    queryKey: ['privacy-copy', id],
    queryFn: () =>
      unwrap(api.GET('/api/v1/privacy/requests/{id}/copy', { params: { path: { id } } })),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
