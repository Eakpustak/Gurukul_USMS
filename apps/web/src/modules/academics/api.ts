import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ClassCreate,
  ClassPatch,
  ClassSubjectsPut,
  QuickSetup,
  Rollover,
  SectionCreate,
  SectionPatch,
  StarterApply,
  SubjectCreate,
  SubjectPatch,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const classesKey = ['academics', 'classes'] as const;

export function useClasses() {
  return useQuery({
    queryKey: classesKey,
    queryFn: () => unwrap(api.GET('/api/v1/academics/classes')),
  });
}

/** Every write refreshes the class list and the activity feed. */
function useWrite<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['academics'] });
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export const useQuickSetup = () =>
  useWrite((body: QuickSetup) =>
    unwrap(api.POST('/api/v1/academics/classes/quick-setup', { body })),
  );

export const useCreateClass = () =>
  useWrite((body: ClassCreate) => unwrap(api.POST('/api/v1/academics/classes', { body })));

export const useUpdateClass = () =>
  useWrite(({ id, body }: { id: string; body: ClassPatch }) =>
    unwrap(api.PATCH('/api/v1/academics/classes/{id}', { params: { path: { id } }, body })),
  );

export const useDeleteClass = () =>
  useWrite((id: string) =>
    unwrap(api.DELETE('/api/v1/academics/classes/{id}', { params: { path: { id } } })),
  );

export const useAddSection = () =>
  useWrite(({ classId, body }: { classId: string; body: SectionCreate }) =>
    unwrap(
      api.POST('/api/v1/academics/classes/{id}/sections', {
        params: { path: { id: classId } },
        body,
      }),
    ),
  );

export const useUpdateSection = () =>
  useWrite(({ id, body }: { id: string; body: SectionPatch }) =>
    unwrap(api.PATCH('/api/v1/academics/sections/{id}', { params: { path: { id } }, body })),
  );

export const useDeleteSection = () =>
  useWrite((id: string) =>
    unwrap(api.DELETE('/api/v1/academics/sections/{id}', { params: { path: { id } } })),
  );

export const subjectsKey = ['academics', 'subjects'] as const;

export function useSubjects() {
  return useQuery({
    queryKey: subjectsKey,
    queryFn: () => unwrap(api.GET('/api/v1/academics/subjects')),
  });
}

export const useCreateSubject = () =>
  useWrite((body: SubjectCreate) => unwrap(api.POST('/api/v1/academics/subjects', { body })));

export const useUpdateSubject = () =>
  useWrite(({ id, body }: { id: string; body: SubjectPatch }) =>
    unwrap(api.PATCH('/api/v1/academics/subjects/{id}', { params: { path: { id } }, body })),
  );

export const useDeleteSubject = () =>
  useWrite((id: string) =>
    unwrap(api.DELETE('/api/v1/academics/subjects/{id}', { params: { path: { id } } })),
  );

export const useApplyStarter = () =>
  useWrite((body: StarterApply) =>
    unwrap(api.POST('/api/v1/academics/subjects/starter', { body })),
  );

export const useSetClassSubjects = () =>
  useWrite(({ classId, body }: { classId: string; body: ClassSubjectsPut }) =>
    unwrap(
      api.PUT('/api/v1/academics/classes/{id}/subjects', {
        params: { path: { id: classId } },
        body,
      }),
    ),
  );

export const useRollover = () =>
  useWrite((body: Rollover) => unwrap(api.POST('/api/v1/academics/rollover', { body })));
