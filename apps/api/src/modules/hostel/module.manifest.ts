import { defineModule } from '@usms/module-kit';
import { HOSTEL_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { hostelRoutes } from './routes/hostel.routes.js';

export default defineModule<PlatformContext>({
  key: 'hostel',
  name: 'Hostel',
  description:
    'Boarding: blocks, rooms and beds, monthly hostel fees, night roll-call and outings.',
  version: '0.4.0',
  group: 'campus',
  icon: 'bed-double',
  defaultEnabled: false,
  staysWritable: true,
  dependsOn: ['students', 'academics', 'core.settings', 'core.rbac', 'core.notifications'],
  optionalWith: ['visitors'],
  pages: 4,
  permissions: [
    { key: P.setupRead, description: 'See blocks, rooms, beds and room types' },
    { key: P.setupManage, description: 'Add and change blocks, rooms and beds' },
    { key: P.feeManage, description: 'Set the monthly hostel fee of each room type' },
    { key: P.stayRead, description: 'See who has which bed' },
    { key: P.stayManage, description: 'Give, move and end beds' },
    { key: P.rollCallRead, description: 'See night roll-calls' },
    { key: P.rollCallTake, description: 'Take the night roll-call' },
    { key: P.rollCallAlert, description: 'Be told when a boarder is missing at roll-call' },
    { key: P.outingRead, description: 'See outings' },
    { key: P.outingApprove, description: 'Enter, approve and refuse outings' },
    { key: P.outingGate, description: 'Hand boarders over at the gate and note their return' },
    { key: P.childRead, description: 'Parents: their child’s room and outings' },
    { key: P.outingRequest, description: 'Parents: ask for an outing or home visit' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/hostel/setup' } },
  routes: hostelRoutes,
});
