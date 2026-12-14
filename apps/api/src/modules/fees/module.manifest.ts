import { defineModule } from '@usms/module-kit';
import { FEES_FLAGS, FEES_PERMISSIONS } from '@usms/shared';
import type { PlatformContext } from '../../platform/context.js';
import { feesRoutes } from './routes/fees.routes.js';

export default defineModule<PlatformContext>({
  key: 'fees',
  name: 'Fees & Payments',
  description:
    'Fee heads, structures, installments, concessions, dues, counter and online collection with receipts, the student ledger and day-end cashbook.',
  version: '0.21.0',
  group: 'money',
  icon: 'wallet',
  defaultEnabled: false,
  dependsOn: ['academics', 'students', 'core.settings', 'core.rbac', 'core.notifications'],
  optionalWith: ['transport', 'hostel'],
  pages: 14,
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
    { key: FEES_PERMISSIONS.cashbookRead, description: "See every collector's day book" },
    {
      key: FEES_PERMISSIONS.cashbookClose,
      description: 'Close your own day; record cash handed over or banked',
    },
    {
      key: FEES_PERMISSIONS.cashbookReopen,
      description: 'Approve cash differences and reopen closed days',
    },
    {
      key: FEES_PERMISSIONS.fineWaive,
      description: "Waive all or part of a student's late fine (reason required)",
    },
    {
      key: FEES_PERMISSIONS.childRead,
      description: "Parents: see their own children's fees and receipts",
    },
    { key: FEES_PERMISSIONS.reportRead, description: 'Collection reports and the defaulters list' },
    { key: FEES_PERMISSIONS.reminderSend, description: 'Send fee reminders to parents' },
    {
      key: FEES_PERMISSIONS.adjustmentWrite,
      description:
        'Ask for a one-off charge, a reduction of a raised due or a credit refund (reason required)',
    },
    {
      key: FEES_PERMISSIONS.adjustmentApprove,
      description: 'Approve or decline charges, reductions and credit refunds (not your own)',
    },
    {
      key: FEES_PERMISSIONS.reconciliationRead,
      description: 'See the bank reconciliation: statements, matches and what is unmatched',
    },
    {
      key: FEES_PERMISSIONS.reconciliationResolve,
      description: 'Upload bank statements; match and explain lines and receipts',
    },
    {
      key: FEES_PERMISSIONS.childPay,
      description: "Parents: pay their own children's fees online",
    },
    {
      key: FEES_PERMISSIONS.gatewayManage,
      description: "Set the school's payment gateway, its keys and the online convenience fee",
    },
  ],
  flags: [
    {
      key: FEES_FLAGS.lateFine,
      default: false,
      description: "Charge late fines by the school's rule (Fees → Installments → Late fine)",
    },
    {
      key: FEES_FLAGS.parentView,
      default: false,
      description: "Parents see their children's dues and receipts in the app",
    },
    {
      key: FEES_FLAGS.onlinePayments,
      default: false,
      description:
        "Parents pay fees online through the school's gateway (Fees → Online payments; needs parent view)",
    },
  ],
  widgets: ['fees.today'],
  events: { publishes: ['fees.form_fee.paid'], subscribes: [] },
  contract: { probe: { method: 'GET', url: '/api/v1/fees/heads' } },
  routes: feesRoutes,
});
