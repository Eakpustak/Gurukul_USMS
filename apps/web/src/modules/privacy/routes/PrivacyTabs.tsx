import { PRIVACY_PERMISSIONS as P } from '@usms/shared';
import { useCan } from '../../../lib/bootstrap';
import { PageTabs } from '../../../lib/PageTabs';

/** Consents | Privacy notice | Requests. */
export function PrivacyTabs() {
  const requests = useCan(P.request);
  const tabs = [
    ['/privacy', 'Consents'] as const,
    ['/privacy/notice', 'Privacy notice'] as const,
    ...(requests ? [['/privacy/requests', 'Requests'] as const] : []),
  ];
  return <PageTabs label="Privacy" tabs={tabs} />;
}
