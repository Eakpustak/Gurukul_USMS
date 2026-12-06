import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type {
  BellScheduleInput,
  CellPut,
  TtVersionCreate,
  TtVersionUpdate,
  TtVersions,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';

export const timetableKey = ['timetable'] as const;

/** The current year's timetable versions (drafts for managers only). */
export function useVersions() {
  return useQuery({
    queryKey: [...timetableKey, 'versions'],
    queryFn: () => unwrap(api.GET('/api/v1/timetable/versions')),
  });
}

const PICKED = 'usms.timetable.version';

/**
 * The version both timetable pages show: the one picked last (kept across pages and visits) while
 * it still exists, else the year's default. Undefined until the versions have loaded.
 */
export function usePickedVersion(versions: TtVersions | undefined) {
  const [picked, setPicked] = useState(() => localStorage.getItem(PICKED));
  useEffect(() => {
    if (picked) localStorage.setItem(PICKED, picked);
  }, [picked]);
  if (!versions) return { versionId: undefined, ready: false, pick: setPicked };
  const versionId = versions.data.some((v) => v.id === picked)
    ? picked!
    : (versions.defaultId ?? undefined);
  return { versionId, ready: true, pick: setPicked };
}

export function useCreateVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TtVersionCreate) =>
      unwrap(api.POST('/api/v1/timetable/versions', { body: body as never })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: timetableKey }),
  });
}

export function useUpdateVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; body: TtVersionUpdate }) =>
      unwrap(
        api.PUT('/api/v1/timetable/versions/{id}', {
          params: { path: { id: v.id } },
          body: v.body as never,
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: timetableKey }),
  });
}

export function usePublishVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.POST('/api/v1/timetable/versions/{id}/publish', { params: { path: { id } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: timetableKey }),
  });
}

export function useDeleteVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/timetable/versions/{id}', { params: { path: { id } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: timetableKey }),
  });
}

/** A version's bell schedules (the default version when none is given). */
export function useBellSchedules(versionId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: [...timetableKey, 'bells', versionId ?? null],
    enabled,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/timetable/bell-schedules', {
          params: { query: versionId ? { versionId } : {} },
        }),
      ),
  });
}

export function useSaveBellSchedule(versionId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: string; body: BellScheduleInput }) =>
      v.id
        ? unwrap(
            api.PUT('/api/v1/timetable/bell-schedules/{id}', {
              params: { path: { id: v.id } },
              body: v.body as never,
            }),
          )
        : unwrap(
            api.POST('/api/v1/timetable/bell-schedules', {
              params: { query: versionId ? { versionId } : {} },
              body: v.body as never,
            }),
          ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: timetableKey }),
  });
}

export function useDeleteBellSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/timetable/bell-schedules/{id}', { params: { path: { id } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: timetableKey }),
  });
}

/** Classes and sections of the current year, from the academics HTTP API (for the picker). */
export function useClassOptions() {
  return useQuery({
    queryKey: ['academics', 'classes'],
    queryFn: () => unwrap(api.GET('/api/v1/academics/classes')),
  });
}

/** A section's weekly grid in a version (its year's default when none is given). */
export function useGrid(
  sectionId: string | undefined,
  versionId: string | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: [...timetableKey, 'grid', sectionId, versionId ?? null],
    enabled: enabled && Boolean(sectionId),
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/timetable/sections/{sectionId}/grid', {
          params: { path: { sectionId: sectionId! }, query: versionId ? { versionId } : {} },
        }),
      ),
  });
}

export function useSaveCell(sectionId: string, versionId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CellPut) =>
      unwrap(
        api.PUT('/api/v1/timetable/sections/{sectionId}/cells', {
          params: { path: { sectionId } },
          body: { ...body, ...(versionId ? { versionId } : {}) } as never,
        }),
      ),
    onSuccess: (g) => {
      qc.setQueryData([...timetableKey, 'grid', sectionId, versionId ?? null], g);
      void qc.invalidateQueries({ queryKey: timetableKey });
    },
  });
}

/** A teacher's week (default: the caller's own) in a version (default version when none). */
export function useTeacherWeek(
  staffId: string | undefined,
  versionId: string | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: [...timetableKey, 'teacher-week', staffId ?? null, versionId ?? null],
    enabled,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/timetable/teacher-week', {
          params: {
            query: { ...(staffId ? { staffId } : {}), ...(versionId ? { versionId } : {}) },
          },
        }),
      ),
  });
}

/** The caller's classes today, from the version in effect today. */
export function useTodayClasses() {
  return useQuery({
    queryKey: [...timetableKey, 'today'],
    queryFn: () => unwrap(api.GET('/api/v1/timetable/today')),
    refetchInterval: 5 * 60_000,
  });
}
