import { Link } from '@tanstack/react-router';
import { PRIVACY_PERMISSIONS as P } from '@usms/shared';
import { useCan } from '../../../lib/bootstrap';

/** Consents | Privacy notice | Requests. */
export function PrivacyTabs() {
  const requests = useCan(P.request);
  const tabs = [
    ['/privacy', 'Consents'],
    ['/privacy/notice', 'Privacy notice'],
    ...(requests ? [['/privacy/requests', 'Requests']] : []),
  ];
  return (
    <nav aria-label="Privacy" className="flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map(([to, label]) => (
        <Link
          key={to}
          to={to as never}
          activeOptions={{ exact: true, includeSearch: false }}
          className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm whitespace-nowrap text-muted transition-colors hover:text-text"
          activeProps={{ className: '!border-brand font-medium !text-text' }}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
