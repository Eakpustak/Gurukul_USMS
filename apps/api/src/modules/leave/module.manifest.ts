import { defineModule } from '@usms/module-kit';
import { STAFF_LEAVE_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { leaveRoutes } from './routes/leave.routes.js';

export default defineModule<PlatformContext>({
  key: 'leave',
  name: 'Staff leave',
  description:
    'Staff ask for leave in the app; the principal approves. Leave types and yearly balances.',
  version: '0.2.0',
  group: 'people',
  icon: 'plane',
  defaultEnabled: false,
  dependsOn: ['staff', 'core.settings', 'core.notifications', 'core.rbac'],
  // Periods a teacher's leave leaves uncovered come from the timetable while it is on.
  optionalWith: ['timetable'],
  pages: 1,
  permissions: [
    { key: STAFF_LEAVE_PERMISSIONS.read, description: 'See leave and balances (staff: their own)' },
    {
      key: STAFF_LEAVE_PERMISSIONS.apply,
      description: 'Ask for leave (staff: their own; office: for anyone)',
    },
    {
      key: STAFF_LEAVE_PERMISSIONS.approve,
      description: 'Approve or decline leave, cancel approved leave',
    },
    {
      key: STAFF_LEAVE_PERMISSIONS.typeManage,
      description: 'Set up leave types and days per year',
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/leave/options' } },
  routes: leaveRoutes,
});
