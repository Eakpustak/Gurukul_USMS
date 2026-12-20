import { STUDENTS_PERMISSIONS as P } from '@usms/shared';
import { useCan } from '../../lib/bootstrap';
import { PageTabs } from '../../lib/PageTabs';
import { useCorrections } from './api';

/** Register | Corrections | ID cards | Promote, as the user may see them. */
export function StudentsTabs() {
  const manage = useCan(P.studentManage);
  const review = useCan(P.correctionReview);
  const ask = useCan(P.correctionCreate);
  const corrections = useCorrections({ status: 'pending' }, review || ask);
  return (
    <PageTabs
      label="Students"
      tabs={[
        { to: '/students', label: 'Register' },
        {
          to: '/students/corrections',
          label: 'Corrections',
          show: review || ask,
          count: corrections.data?.pendingCount,
        },
        { to: '/students/id-cards', label: 'ID cards', show: manage },
        { to: '/students/promote', label: 'Promote', show: manage },
      ]}
    />
  );
}
