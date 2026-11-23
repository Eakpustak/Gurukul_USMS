import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Admission,
  CorrectionCreate,
  CorrectionDecision,
  CorrectionListQuery,
  EnrollmentPut,
  GuardianLink,
  GuardianPatch,
  DocumentUpload,
  Promotion,
  Relation,
  StudentListQuery,
  StudentPatch,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const studentsKey = ['students'] as const;

export function useStudents(query: StudentListQuery) {
  return useQuery({
    queryKey: [...studentsKey, 'list', query],
    queryFn: () => unwrap(api.GET('/api/v1/students', { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

export function useStudent(id: string | undefined) {
  return useQuery({
    queryKey: [...studentsKey, 'detail', id],
    enabled: Boolean(id),
    queryFn: () => unwrap(api.GET('/api/v1/students/{id}', { params: { path: { id: id! } } })),
  });
}

/** Classes come from the academics HTTP API (web modules don't import each other). */
export function useClassOptions() {
  return useQuery({
    queryKey: ['academics', 'classes'],
    queryFn: () => unwrap(api.GET('/api/v1/academics/classes')),
  });
}

export function useNextAdmissionNo(enabled: boolean) {
  return useQuery({
    queryKey: [...studentsKey, 'next-admission-no'],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/students/next-admission-no')),
    staleTime: 0,
  });
}

export function useGuardianLookup(phone: string) {
  const digits = phone.replace(/\D/g, '').slice(-10);
  return useQuery({
    queryKey: [...studentsKey, 'guardian-lookup', digits],
    enabled: /^[6-9]\d{9}$/.test(digits),
    queryFn: () =>
      unwrap(api.GET('/api/v1/students/guardians', { params: { query: { phone: digits } } })),
    staleTime: 30_000,
  });
}

function useWrite<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: studentsKey });
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export const useAdmit = () =>
  useWrite((body: Admission) => unwrap(api.POST('/api/v1/students', { body })));

export const useUpdateStudent = () =>
  useWrite(({ id, body }: { id: string; body: StudentPatch }) =>
    unwrap(api.PATCH('/api/v1/students/{id}', { params: { path: { id } }, body })),
  );

export const useSetEnrollment = () =>
  useWrite(({ id, body }: { id: string; body: EnrollmentPut }) =>
    unwrap(api.PUT('/api/v1/students/{id}/enrollment', { params: { path: { id } }, body })),
  );

export const useAddGuardian = () =>
  useWrite(({ id, body }: { id: string; body: GuardianLink }) =>
    unwrap(api.POST('/api/v1/students/{id}/guardians', { params: { path: { id } }, body })),
  );

export const useUpdateGuardian = () =>
  useWrite(
    ({
      id,
      guardianId,
      body,
    }: {
      id: string;
      guardianId: string;
      body: GuardianPatch & { relation?: Relation; isPrimary?: true };
    }) =>
      unwrap(
        api.PATCH('/api/v1/students/{id}/guardians/{guardianId}', {
          params: { path: { id, guardianId } },
          body,
        }),
      ),
  );

export const useRemoveGuardian = () =>
  useWrite(({ id, guardianId }: { id: string; guardianId: string }) =>
    unwrap(
      api.DELETE('/api/v1/students/{id}/guardians/{guardianId}', {
        params: { path: { id, guardianId } },
      }),
    ),
  );

/** All academic years (Settings API) — promotion targets a later one. */
export function useYears() {
  return useQuery({
    queryKey: ['settings', 'years'],
    queryFn: () => unwrap(api.GET('/api/v1/academic-years')),
  });
}

export function usePromotionPreview(sectionId: string, toYearId: string) {
  return useQuery({
    queryKey: [...studentsKey, 'promotion', sectionId, toYearId],
    enabled: Boolean(sectionId && toYearId),
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/students/promotion/preview', {
          params: { query: { sectionId, toYearId } },
        }),
      ),
  });
}

export const usePromote = () =>
  useWrite((body: Promotion) => unwrap(api.POST('/api/v1/students/promotion', { body })));

export const useSetPhoto = () =>
  useWrite(({ id, fileName, file }: { id: string; fileName: string; file: string }) =>
    unwrap(
      api.PUT('/api/v1/students/{id}/photo', {
        params: { path: { id } },
        body: { fileName, file },
      }),
    ),
  );
export const useRemovePhoto = () =>
  useWrite((id: string) =>
    unwrap(api.DELETE('/api/v1/students/{id}/photo', { params: { path: { id } } })),
  );
export const useAddDocument = () =>
  useWrite(({ id, body }: { id: string; body: DocumentUpload }) =>
    unwrap(api.POST('/api/v1/students/{id}/documents', { params: { path: { id } }, body })),
  );
export const useRemoveDocument = () =>
  useWrite(({ id, documentId }: { id: string; documentId: string }) =>
    unwrap(
      api.DELETE('/api/v1/students/{id}/documents/{documentId}', {
        params: { path: { id, documentId } },
      }),
    ),
  );

export function useIdCards(sectionId: string) {
  return useQuery({
    queryKey: [...studentsKey, 'id-cards', sectionId],
    enabled: Boolean(sectionId),
    queryFn: () =>
      unwrap(api.GET('/api/v1/students/id-cards', { params: { query: { sectionId } } })),
  });
}

/* ---------------------------------------------------------- corrections */

export function useCorrections(query: CorrectionListQuery, enabled = true) {
  return useQuery({
    queryKey: [...studentsKey, 'corrections', query],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/students/corrections', { params: { query } })),
  });
}

export function useStudentCorrections(id: string) {
  return useQuery({
    queryKey: [...studentsKey, 'corrections', 'student', id],
    queryFn: () =>
      unwrap(api.GET('/api/v1/students/{id}/corrections', { params: { path: { id } } })),
  });
}

export const useCreateCorrection = () =>
  useWrite(({ id, body }: { id: string; body: CorrectionCreate }) =>
    unwrap(api.POST('/api/v1/students/{id}/corrections', { params: { path: { id } }, body })),
  );
export const useDecideCorrection = () =>
  useWrite(({ id, body }: { id: string; body: CorrectionDecision }) =>
    unwrap(
      api.POST('/api/v1/students/corrections/{id}/decision', { params: { path: { id } }, body }),
    ),
  );
export const useWithdrawCorrection = () =>
  useWrite((id: string) =>
    unwrap(api.POST('/api/v1/students/corrections/{id}/withdraw', { params: { path: { id } } })),
  );

/* ------------------------------------------------------------ parent app */

export const useGuardianAccess = () =>
  useWrite(({ guardianId, action }: { guardianId: string; action: 'on' | 'off' | 'password' }) => {
    const params = { path: { guardianId } };
    if (action === 'on')
      return unwrap(api.POST('/api/v1/students/guardians/{guardianId}/access', { params }));
    if (action === 'password')
      return unwrap(
        api.POST('/api/v1/students/guardians/{guardianId}/access/password', { params }),
      );
    return unwrap(api.POST('/api/v1/students/guardians/{guardianId}/access/revoke', { params }));
  });

/** How parents sign in at this school (public; same list the sign-in page shows). */
export function useParentSignInMethods() {
  return useQuery({
    queryKey: ['auth', 'methods'],
    queryFn: () => unwrap(api.GET('/api/v1/auth/methods')),
    staleTime: 60_000,
  });
}

/** The signed-in parent's own children. */
export function useMyChildren() {
  return useQuery({
    queryKey: [...studentsKey, 'mine'],
    queryFn: () => unwrap(api.GET('/api/v1/students/my-children')),
  });
}
