import { TIMETABLE_PERMISSIONS as P } from '@usms/shared';
import { useCan } from '../../lib/bootstrap';
import { PageTabs } from '../../lib/PageTabs';

/** Weekly timetable | Teachers | Substitutes | Bell schedules, as the user may see them. */
export function TimetableTabs() {
  const grid = useCan(P.gridRead);
  return (
    <PageTabs
      label="Timetable"
      tabs={[
        ['/timetable/grid', 'Weekly timetable', grid],
        ['/timetable/teachers', 'Teachers', grid],
        ['/timetable/substitutes', 'Substitutes', useCan(P.coverManage)],
        ['/timetable', 'Bell schedules', useCan(P.bellRead)],
      ]}
    />
  );
}
