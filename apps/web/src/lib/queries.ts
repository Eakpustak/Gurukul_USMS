import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from './api';

export function useModules() {
  return useQuery({
    queryKey: ['modules'],
    queryFn: () => unwrap(api.GET('/api/v1/system/modules')),
  });
}

export function useRoles() {
  return useQuery({ queryKey: ['roles'], queryFn: () => unwrap(api.GET('/api/v1/roles')) });
}

export function usePermissions() {
  return useQuery({
    queryKey: ['permissions'],
    queryFn: () => unwrap(api.GET('/api/v1/permissions')),
  });
}

export interface AuditFilters {
  action?: string;
  entity?: string;
  /** Only who opened sensitive records. */
  opened?: boolean;
}

export function useAudit(filters: AuditFilters, limit = 30, enabled = true) {
  return useInfiniteQuery({
    queryKey: ['audit', filters, limit],
    enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/v1/audit-logs', {
          params: {
            query: {
              limit,
              cursor: pageParam,
              action: filters.action || undefined,
              entity: filters.entity || undefined,
              opened: filters.opened ? 'true' : undefined,
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.page.nextCursor ?? undefined,
  });
}

export function useSchoolProfile(enabled = true) {
  return useQuery({
    queryKey: ['settings', 'school'],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/settings/school')),
  });
}

export function useAcademicYears(enabled = true) {
  return useQuery({
    queryKey: ['settings', 'years'],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/academic-years')),
  });
}

export function useNumbering(enabled = true) {
  return useQuery({
    queryKey: ['settings', 'numbering'],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/settings/numbering')),
  });
}

export const notificationsKey = ['notifications'] as const;

/** My inbox (first page) + unread count. Kept live by the `notification` SSE event. */
export function useNotifications(limit = 20) {
  return useQuery({
    queryKey: [...notificationsKey, limit],
    queryFn: () => unwrap(api.GET('/api/v1/notifications', { params: { query: { limit } } })),
  });
}

export function useMarkNotificationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.POST('/api/v1/notifications/{id}/read', { params: { path: { id } } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: notificationsKey }),
  });
}

export function useMarkAllNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/notifications/read-all')),
    onSuccess: () => void qc.invalidateQueries({ queryKey: notificationsKey }),
  });
}

/** Setup guide for new schools (only for those who can manage the school profile). */
export function useSetupGuide(enabled = true) {
  return useQuery({
    queryKey: ['setup'],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/setup')),
  });
}

export function useUpdateSetup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { hidden?: boolean; mark?: { key: string; done: boolean } }) =>
      unwrap(api.PUT('/api/v1/setup', { body })),
    onSuccess: (data) => qc.setQueryData(['setup'], data),
  });
}
