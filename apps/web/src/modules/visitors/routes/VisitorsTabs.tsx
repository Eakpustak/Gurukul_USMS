import { VISITORS_PERMISSIONS } from '@usms/shared';
import { useCan } from '../../../lib/bootstrap';
import { PageTabs } from '../../../lib/PageTabs';

/** Register | Gate passes | Pickup lists. */
export function VisitorsTabs() {
  const register = useCan(VISITORS_PERMISSIONS.read);
  const pickup = useCan(VISITORS_PERMISSIONS.pickupRead);
  const passes = useCan(VISITORS_PERMISSIONS.passRead);
  const tabs = [
    ...(register ? [['/visitors', 'Visitor register'] as const] : []),
    ...(passes ? [['/visitors/passes', 'Gate passes'] as const] : []),
    ...(pickup ? [['/visitors/pickup', 'Pickup lists'] as const] : []),
  ];
  return <PageTabs label="Visitors" tabs={tabs} />;
}
