import { STAFF_ATTENDANCE_PERMISSIONS as P, todayIst } from '@usms/shared';
import { api, unwrap } from '../../lib/api';
import { dashboardNumber, type ModuleDashboard } from '../../app/module-kit';

export const dashboard: ModuleDashboard = {
  waiting: [],
  numbers: [
    dashboardNumber({
      id: 'staff-attendance.today',
      order: 20,
      title: 'Staff in today',
      icon: 'id-card',
      permission: P.read,
      to: '/staff-attendance',
      queryKey: ['staff-attendance', 'today'],
      load: () =>
        unwrap(
          api.GET('/api/v1/staff-attendance/day', { params: { query: { date: todayIst() } } }),
        ),
      show: (d) => {
        if (d.closed) return null;
        const away = d.rows.filter((r) => r.leave && !r.leave.halfDay).length;
        const marked = d.rows.filter((r) => r.mark).length;
        const inToday = d.rows.filter((r) => r.mark && r.mark !== 'absent').length;
        return {
          value: inToday,
          hint: marked
            ? `of ${d.rows.length}${away ? `, ${away} on leave` : ''}`
            : `Not marked yet${away ? `, ${away} on leave` : ''}`,
        };
      },
    }),
  ],
};
