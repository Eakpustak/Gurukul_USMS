import { useState } from 'react';
import { CORE_PERMISSIONS } from '@usms/shared';
import { Card, ErrorState, PageHeader, Segmented } from '@usms/ui';
import { hasPermission, useBootstrap } from '../../lib/bootstrap';
import { t } from '../../lib/i18n';
import { useNotifications } from '../../lib/queries';
import { ActivityFeed, MarkAllRead, MyNotifications } from '../shell/NotificationCenter';

/**
 * Every notification on one page: where the bell goes on a phone (#66), and "See all" on a wide
 * screen. Each one opens what it is about; the whole text is shown, never cut.
 */
export function NotificationsPage() {
  const { data: boot } = useBootstrap();
  const canAudit = hasPermission(boot?.permissions, CORE_PERMISSIONS.auditRead);
  const mine = useNotifications(50);
  const [tab, setTab] = useState<'mine' | 'activity'>('mine');
  const unread = mine.data?.unread ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('Notifications')}
        actions={tab === 'mine' && unread ? <MarkAllRead /> : null}
      >
        {t('What the school sent you. Tap one to open it.')}
      </PageHeader>
      {canAudit ? (
        <Segmented
          label={t('Notifications')}
          options={[
            { value: 'mine', label: t('For you'), count: unread || undefined },
            { value: 'activity', label: 'Activity' },
          ]}
          value={tab}
          onChange={setTab}
        />
      ) : null}
      <Card className="overflow-hidden">
        {tab === 'activity' && canAudit ? (
          <ActivityFeed full />
        ) : mine.isError ? (
          <ErrorState detail={mine.error.message} onRetry={() => void mine.refetch()} />
        ) : (
          <MyNotifications full loading={mine.isLoading} rows={mine.data?.data ?? []} />
        )}
      </Card>
    </div>
  );
}
