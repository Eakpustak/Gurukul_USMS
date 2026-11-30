import { defineModule } from '@usms/module-kit';
import { FEES_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { feesRoutes } from './routes/fees.routes.js';

export default defineModule<PlatformContext>({
  key: 'fees',
  name: 'Fees & Payments',
  description:
    'Fee heads, structures, installments, concessions, dues, counter collection with receipts and the student ledger.',
  version: '0.5.0',
  group: 'money',
  icon: 'wallet',
  defaultEnabled: false,
  dependsOn: ['academics', 'students', 'core.settings', 'core.rbac', 'core.notifications'],
  pages: 5,
  permissions: [
    { key: FEES_PERMISSIONS.structureRead, description: 'See fee heads and class fee structures' },
    {
      key: FEES_PERMISSIONS.structureWrite,
      description: 'Add and change fee heads and class fee structures',
    },
    { key: FEES_PERMISSIONS.concessionRead, description: "See concessions and a student's fees" },
    { key: FEES_PERMISSIONS.concessionWrite, description: 'Add and cancel concessions' },
    {
      key: FEES_PERMISSIONS.concessionApprove,
      description: "Approve or decline concessions; set the school's concession rules",
    },
    { key: FEES_PERMISSIONS.duesRead, description: "See raised dues and a student's fee ledger" },
    { key: FEES_PERMISSIONS.duesRaise, description: "Raise an installment's dues for students" },
    {
      key: FEES_PERMISSIONS.paymentCollect,
      description: 'Take payments at the counter; clear or bounce cheques and transfers',
    },
    {
      key: FEES_PERMISSIONS.receiptCancel,
      description: 'Cancel an issued receipt (with a reason)',
    },
  ],
  flags: [],
  widgets: [],
  events: { publishes: [], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/fees/heads' } },
  routes: feesRoutes,
});
