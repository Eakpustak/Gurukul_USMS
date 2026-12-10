import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  MessageCreate,
  NoticeCreate,
  NoticeStatus,
  NoticeUpdate,
  SmsTemplateCreate,
  SmsTemplateUpdate,
} from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { notificationsKey } from '../../lib/queries';

export const noticesKey = ['notices'] as const;

export function useNoticeInbox() {
  return useQuery({
    queryKey: [...noticesKey, 'inbox'],
    queryFn: () => unwrap(api.GET('/api/v1/notices')),
  });
}

export function useNoticeManage(status: NoticeStatus | undefined, enabled: boolean) {
  return useQuery({
    queryKey: [...noticesKey, 'manage', status ?? 'all'],
    enabled,
    placeholderData: keepPreviousData,
    queryFn: () =>
      unwrap(api.GET('/api/v1/notices/manage', { params: { query: status ? { status } : {} } })),
  });
}

export function useNotice(id: string | undefined) {
  return useQuery({
    queryKey: [...noticesKey, 'detail', id],
    enabled: Boolean(id),
    queryFn: () => unwrap(api.GET('/api/v1/notices/{id}', { params: { path: { id: id! } } })),
  });
}

export function useNoticeAudiences(enabled: boolean) {
  return useQuery({
    queryKey: [...noticesKey, 'audiences'],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: () => unwrap(api.GET('/api/v1/notices/audiences')),
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: noticesKey });
}

export function useCreateNotice() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: (body: NoticeCreate) =>
      unwrap(api.POST('/api/v1/notices', { body: body as never })),
    onSuccess: done,
  });
}

export function useUpdateNotice(id: string) {
  const done = useInvalidate();
  return useMutation({
    mutationFn: (body: NoticeUpdate) =>
      unwrap(api.PATCH('/api/v1/notices/{id}', { params: { path: { id } }, body: body as never })),
    onSuccess: done,
  });
}

export function useNoticeAction(id: string) {
  const done = useInvalidate();
  return useMutation({
    mutationFn: async (action: 'publish' | 'archive' | 'delete') => {
      const params = { path: { id } };
      if (action === 'delete') await unwrap(api.DELETE('/api/v1/notices/{id}', { params }));
      else if (action === 'publish')
        await unwrap(api.POST('/api/v1/notices/{id}/publish', { params }));
      else await unwrap(api.POST('/api/v1/notices/{id}/archive', { params }));
    },
    onSuccess: done,
  });
}

/** Records my receipt; refreshes the list and the bell (the matching notification is cleared). */
export function useMarkNoticeRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.POST('/api/v1/notices/{id}/read', { params: { path: { id } } })),
    onSuccess: (res) => {
      if (!res.readAt) return;
      void qc.invalidateQueries({ queryKey: [...noticesKey, 'inbox'] });
      void qc.invalidateQueries({ queryKey: notificationsKey });
    },
  });
}

/* ------------------------------------------------ messages by SMS / email */

const messagesKey = [...noticesKey, 'messages'] as const;

export function useMessageChannels(enabled: boolean) {
  return useQuery({
    queryKey: [...messagesKey, 'channels'],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/notices/messages/channels')),
  });
}

export function useSmsTemplates(enabled: boolean) {
  return useQuery({
    queryKey: [...messagesKey, 'templates'],
    enabled,
    queryFn: () => unwrap(api.GET('/api/v1/notices/messages/templates')),
  });
}

export function useSaveSmsTemplate(id?: string) {
  const done = useInvalidate();
  return useMutation({
    mutationFn: (body: SmsTemplateCreate | SmsTemplateUpdate) =>
      id
        ? unwrap(
            api.PATCH('/api/v1/notices/messages/templates/{id}', {
              params: { path: { id } },
              body: body as never,
            }),
          )
        : unwrap(api.POST('/api/v1/notices/messages/templates', { body: body as never })),
    onSuccess: done,
  });
}

export function useDeleteSmsTemplate() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/notices/messages/templates/{id}', { params: { path: { id } } })),
    onSuccess: done,
  });
}

export function useMessages(noticeId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: [...messagesKey, 'list', noticeId ?? 'all'],
    enabled,
    queryFn: () =>
      unwrap(
        api.GET('/api/v1/notices/messages', { params: { query: noticeId ? { noticeId } : {} } }),
      ),
  });
}

export function useMessage(id: string | undefined) {
  return useQuery({
    queryKey: [...messagesKey, 'detail', id],
    enabled: Boolean(id),
    queryFn: () =>
      unwrap(api.GET('/api/v1/notices/messages/{id}', { params: { path: { id: id! } } })),
    // While it is going out, look again now and then (SSE also refreshes it).
    refetchInterval: (q) => (q.state.data?.status === 'sending' ? 3000 : false),
  });
}

/** `preview: true` only counts; otherwise it sends. */
export function useSendMessage() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: (body: MessageCreate) =>
      unwrap(api.POST('/api/v1/notices/messages', { body: body as never })),
    onSuccess: (res) => {
      if (res.message) done();
    },
  });
}

export function useRetryMessage(id: string) {
  const done = useInvalidate();
  return useMutation({
    mutationFn: () =>
      unwrap(api.POST('/api/v1/notices/messages/{id}/retry', { params: { path: { id } } })),
    onSuccess: done,
  });
}
