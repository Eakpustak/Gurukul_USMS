import { defineModule } from '@usms/module-kit';
import { RTE_PERMISSIONS as P } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { rteRoutes } from './routes/rte.routes.js';

export default defineModule<PlatformContext>({
  key: 'rte',
  name: 'RTE & scholarships',
  description:
    'The RTE register: students on free RTE seats, their RTE concession on the fees RTE covers each year, reimbursement claims to the state, and students’ scholarships.',
  version: '0.4.0',
  group: 'lifecycle',
  icon: 'heart-handshake',
  defaultEnabled: false,
  dependsOn: ['students', 'academics', 'core.settings', 'core.rbac'],
  // The RTE concession, when the school keeps fees here.
  optionalWith: ['fees'],
  pages: 3,
  permissions: [
    { key: P.read, description: 'See the RTE register' },
    { key: P.manage, description: 'Mark and end RTE, ask for the RTE concession' },
    { key: P.settings, description: 'Choose the fee heads RTE covers and the state’s rate' },
    { key: P.claimRead, description: 'See RTE reimbursement claims' },
    { key: P.claimManage, description: 'Prepare and send claims, record the state’s payments' },
    { key: P.claimClose, description: 'Close a claim short of what was claimed' },
    { key: P.scholarshipRead, description: 'See students’ scholarships' },
    { key: P.scholarshipManage, description: 'Add schemes and scholarships and move them on' },
    { key: P.scholarshipReceive, description: 'Record a scholarship’s money as received' },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/rte' } },
  routes: rteRoutes,
});
