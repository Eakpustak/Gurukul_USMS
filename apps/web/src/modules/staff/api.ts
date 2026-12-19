import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AccessGrant,
  ClassTeacherPut,
  StaffCreate,
  StaffListQuery,
  StaffPatch,
  TeachingPut,
  ConfirmSelf,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const staffKey = ['staff'] as const;

export function useStaffList(query: StaffListQuery) {
  return useQuery({
    queryKey: [...staffKey, 'list', query],
    queryFn: () => unwrap(api.GET('/api/v1/staff', { params: { query } })),
    placeholderData: keepPreviousData,
  });
}

export function useStaff(id: string | undefined) {
  return useQuery({
    queryKey: [...staffKey, 'detail', id],
    enabled: Boolean(id),
    queryFn: () => unwrap(api.GET('/api/v1/staff/{id}', { params: { path: { id: id! } } })),
  });
}

export function useNextEmployeeCode(enabled: boolean) {
  return useQuery({
    queryKey: [...staffKey, 'next-code'],
    enabled,
    staleTime: 0,
    queryFn: () => unwrap(api.GET('/api/v1/staff/next-employee-code')),
  });
}

export function useAssignableRoles(enabled: boolean) {
  return useQuery({
    queryKey: [...staffKey, 'roles'],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/staff/roles')),
  });
}

/** Current year's sections, from the academics HTTP API (web modules don't import each other). */
export function useSectionOptions() {
  return useQuery({
    queryKey: ['academics', 'classes'],
    queryFn: () => unwrap(api.GET('/api/v1/academics/classes')),
  });
}

function useWrite<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: staffKey });
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export const useCreateStaff = () =>
  useWrite((body: StaffCreate) => unwrap(api.POST('/api/v1/staff', { body })));
export const useUpdateStaff = () =>
  useWrite(({ id, body }: { id: string; body: StaffPatch }) =>
    unwrap(api.PATCH('/api/v1/staff/{id}', { params: { path: { id } }, body })),
  );
export const useSetClassTeacher = () =>
  useWrite(({ id, body }: { id: string; body: ClassTeacherPut }) =>
    unwrap(api.PUT('/api/v1/staff/{id}/class-teacher', { params: { path: { id } }, body })),
  );
export const useGrantAccess = () =>
  useWrite(({ id, body }: { id: string; body: AccessGrant }) =>
    unwrap(api.POST('/api/v1/staff/{id}/access', { params: { path: { id } }, body })),
  );
export const useSetRoles = () =>
  useWrite(({ id, roles }: { id: string; roles: string[] }) =>
    unwrap(
      api.PUT('/api/v1/staff/{id}/access/roles', { params: { path: { id } }, body: { roles } }),
    ),
  );
export const useResetAccess = () =>
  useWrite((id: string) =>
    unwrap(api.POST('/api/v1/staff/{id}/access/reset', { params: { path: { id } } })),
  );
/** Lost phone: takes their authenticator app off (Super Admin, confirms with their password). */
export const useResetTwoStep = () =>
  useWrite(({ id, ...body }: { id: string } & ConfirmSelf) =>
    unwrap(
      api.POST('/api/v1/staff/{id}/access/two-step-reset', { params: { path: { id } }, body }),
    ),
  );
export const useRevokeAccess = () =>
  useWrite((id: string) =>
    unwrap(api.POST('/api/v1/staff/{id}/access/revoke', { params: { path: { id } } })),
  );
export const useSetTeaching = () =>
  useWrite(({ id, body }: { id: string; body: TeachingPut }) =>
    unwrap(api.PUT('/api/v1/staff/{id}/subjects', { params: { path: { id } }, body })),
  );
