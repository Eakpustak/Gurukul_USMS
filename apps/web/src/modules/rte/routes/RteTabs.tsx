import { RTE_PERMISSIONS } from '@usms/shared';
import { useCan } from '../../../lib/bootstrap';
import { PageTabs } from '../../../lib/PageTabs';

/** RTE students | Reimbursement | Scholarships: the ones the user may see. */
export function RteTabs() {
  const tabs = [
    ['/rte', 'RTE students', useCan(RTE_PERMISSIONS.read)],
    ['/rte/claims', 'Reimbursement', useCan(RTE_PERMISSIONS.claimRead)],
    ['/rte/scholarships', 'Scholarships', useCan(RTE_PERMISSIONS.scholarshipRead)],
  ] as const;
  return <PageTabs label="RTE" tabs={tabs} />;
}
