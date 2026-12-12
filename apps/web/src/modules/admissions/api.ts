import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdmissionStage,
  Application,
  ApplicationAdmit,
  ApplicationCreate,
  ApplicationFormFee,
  ApplicationMove,
  ApplicationUpdate,
  FormSettingsPut,
  SeatsPut,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const admissionsKey = ['admissions'] as const;

export function useAdmissionOptions() {
  return useQuery({
    queryKey: [...admissionsKey, 'options'],
    queryFn: () => unwrap(api.GET('/api/v1/admissions/options')),
  });
}

export function useApplications(q: {
  yearId: string | undefined;
  stage?: AdmissionStage;
  classId?: string;
  q?: string;
}) {
  return useQuery({
    queryKey: [...admissionsKey, 'list', q],
    enabled: !!q.yearId,
    placeholderData: (prev) => prev,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/admissions/applications', {
          params: {
            query: {
              yearId: q.yearId!,
              ...(q.stage ? { stage: q.stage } : {}),
              ...(q.classId ? { classId: q.classId } : {}),
              ...(q.q ? { q: q.q } : {}),
            },
          },
        }),
      ),
  });
}

type Action =
  | { kind: 'create'; body: ApplicationCreate }
  | { kind: 'update'; id: string; body: ApplicationUpdate }
  | { kind: 'move'; id: string; body: ApplicationMove }
  | { kind: 'admit'; id: string; body: ApplicationAdmit }
  | { kind: 'formFee'; id: string; body: ApplicationFormFee };

/** Every change answers with the application; the register and counts are refetched. */
export function useApplicationAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: Action): Promise<Application> => {
      switch (a.kind) {
        case 'create':
          return unwrap(
            api.POST('/api/v1/admissions/applications', { body: a.body as never }),
          ) as never;
        case 'update':
          return unwrap(
            api.PATCH('/api/v1/admissions/applications/{id}', {
              params: { path: { id: a.id } },
              body: a.body as never,
            }),
          ) as never;
        case 'admit':
          return unwrap(
            api.POST('/api/v1/admissions/applications/{id}/admit', {
              params: { path: { id: a.id } },
              body: a.body as never,
            }),
          ) as never;
        case 'formFee':
          return unwrap(
            api.POST('/api/v1/admissions/applications/{id}/form-fee', {
              params: { path: { id: a.id } },
              body: a.body as never,
            }),
          ) as never;
        case 'move':
          return unwrap(
            api.POST('/api/v1/admissions/applications/{id}/stage', {
              params: { path: { id: a.id } },
              body: a.body as never,
            }),
          ) as never;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: admissionsKey }),
  });
}

export function useSeats(yearId: string | undefined) {
  return useQuery({
    queryKey: [...admissionsKey, 'seats', yearId],
    enabled: !!yearId,
    queryFn: () =>
      unwrap(api.GET('/api/v1/admissions/seats', { params: { query: { yearId: yearId! } } })),
  });
}

export function useSaveSeats() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SeatsPut) => unwrap(api.PUT('/api/v1/admissions/seats', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: admissionsKey }),
  });
}

export function useFormSettings() {
  return useQuery({
    queryKey: [...admissionsKey, 'form'],
    queryFn: () => unwrap(api.GET('/api/v1/admissions/form')),
  });
}

export function useSaveFormSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: FormSettingsPut) =>
      unwrap(api.PUT('/api/v1/admissions/form', { body: body as never })),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...admissionsKey, 'form'] }),
  });
}
