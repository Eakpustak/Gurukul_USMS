import { FEES_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'fees',
  nav: [
    {
      label: 'Fees',
      icon: 'wallet',
      to: '/fees/structure',
      pages: ['/fees'],
      permission: FEES_PERMISSIONS.structureRead,
      shortcut: 'g f',
    },
    {
      label: 'Fee counter',
      icon: 'receipt',
      to: '/fees/collect',
      pages: [
        '/fees/cashbook',
        '/fees/adjustments',
        '/fees/refunds',
        '/fees/online',
        '/fees/reports',
        '/fees/reconciliation',
        '/fees/receipts',
      ],
      // Whoever may open the page, so the principal finds the day's pages too. Taking money
      // still needs fees:payment:collect.
      permission: FEES_PERMISSIONS.duesRead,
      shortcut: 'g p',
    },
  ],
  // Where parents pay who tapped Pay in the Android app (ADR-031).
  publicRoutes: [{ path: '/pay/$school', component: () => import('./routes/PayPage') }],
  routes: [
    {
      path: '/fees/structure',
      title: 'Fee structure',
      permission: FEES_PERMISSIONS.structureRead,
      component: () => import('./routes/FeeStructurePage'),
    },
    {
      path: '/fees/installments',
      title: 'Installments',
      permission: FEES_PERMISSIONS.structureRead,
      component: () => import('./routes/InstallmentsPage'),
    },
    {
      path: '/fees/concessions',
      title: 'Concessions',
      permission: FEES_PERMISSIONS.concessionRead,
      component: () => import('./routes/ConcessionsPage'),
    },
    {
      path: '/fees/collect',
      title: 'Fee counter',
      permission: FEES_PERMISSIONS.duesRead,
      component: () => import('./routes/CollectPage'),
    },
    {
      path: '/fees/cashbook',
      title: 'Cashbook',
      // Collectors (close) and readers (principal) both open it; the API checks each.
      permission: FEES_PERMISSIONS.duesRead,
      component: () => import('./routes/CashbookPage'),
    },
    {
      path: '/family/receipts/$studentId/$id',
      title: 'Fee receipt',
      permission: FEES_PERMISSIONS.childRead,
      component: () => import('./routes/ChildReceiptPage'),
    },
    {
      path: '/fees/reports',
      title: 'Fee reports',
      permission: FEES_PERMISSIONS.reportRead,
      component: () => import('./routes/ReportsPage'),
    },
    {
      path: '/fees/adjustments',
      title: 'Charges & reductions',
      // Askers, approvers and dues readers; the API checks each action.
      permission: FEES_PERMISSIONS.duesRead,
      component: () => import('./routes/AdjustmentsPage'),
    },
    {
      path: '/fees/reconciliation',
      title: 'Bank reconciliation',
      permission: FEES_PERMISSIONS.reconciliationRead,
      component: () => import('./routes/ReconciliationPage'),
    },
    {
      path: '/fees/opening-balances',
      title: 'Opening balances',
      permission: FEES_PERMISSIONS.duesRead,
      component: () => import('./routes/OpeningBalancesPage'),
    },
    {
      path: '/fees/refunds',
      title: 'Credit refunds',
      // Askers, approvers and payers; the API checks each action.
      permission: FEES_PERMISSIONS.duesRead,
      component: () => import('./routes/RefundsPage'),
    },
    {
      path: '/fees/year-end',
      title: 'Year end',
      permission: FEES_PERMISSIONS.duesRaise,
      component: () => import('./routes/YearEndPage'),
    },
    {
      path: '/fees/online',
      title: 'Online payments',
      // Staff who see collection; the gateway card needs fees:gateway:manage.
      permission: FEES_PERMISSIONS.reportRead,
      component: () => import('./routes/OnlinePaymentsPage'),
    },
    {
      path: '/fees/receipts/$id',
      title: 'Fee receipt',
      permission: FEES_PERMISSIONS.duesRead,
      component: () => import('./routes/ReceiptPage'),
    },
  ],
  widgets: {
    'fees.today': {
      title: 'Fees today',
      order: 15,
      permission: FEES_PERMISSIONS.reportRead,
      component: () => import('./TodayWidget'),
    },
  },
  childCards: {
    'fees.child': {
      order: 30,
      permission: FEES_PERMISSIONS.childRead,
      component: () => import('./ChildFeesCard'),
    },
  },
  studentPanels: {
    'fees.dues': {
      order: 20,
      permission: FEES_PERMISSIONS.duesRead,
      component: () => import('./StudentFeesPanel'),
    },
  },
  dashboard: () => import('./dashboard'),
  commands: [
    {
      id: 'fees.structure',
      label: 'Fee structure',
      to: '/fees/structure',
      permission: FEES_PERMISSIONS.structureRead,
    },
    {
      id: 'fees.installments',
      label: 'Fee installments and due dates',
      to: '/fees/installments',
      permission: FEES_PERMISSIONS.structureRead,
    },
    {
      id: 'fees.concessions',
      label: 'Fee concessions',
      to: '/fees/concessions',
      permission: FEES_PERMISSIONS.concessionRead,
    },
    {
      id: 'fees.collect',
      label: 'Fee counter: take a payment',
      to: '/fees/collect',
      permission: FEES_PERMISSIONS.paymentCollect,
      quick: { order: 12, label: 'Take a payment', icon: 'receipt' },
    },
    {
      id: 'fees.pending',
      label: 'Cheques waiting to clear',
      to: '/fees/collect?tab=pending',
      permission: FEES_PERMISSIONS.paymentCollect,
    },
    {
      id: 'fees.cashbook',
      label: 'Cashbook: close the day',
      to: '/fees/cashbook',
      permission: FEES_PERMISSIONS.cashbookClose,
      quick: { order: 35, label: 'Close the day', icon: 'book-open', desk: true },
    },
    {
      id: 'fees.cashbook.all',
      label: 'Cashbook: all counters',
      to: '/fees/cashbook',
      permission: FEES_PERMISSIONS.cashbookRead,
    },
    {
      id: 'fees.reports.collection',
      label: 'Fee collection report',
      to: '/fees/reports',
      permission: FEES_PERMISSIONS.reportRead,
      quick: { order: 37, label: 'Fee collection report', icon: 'chart-column' },
    },
    {
      id: 'fees.adjustments',
      label: 'Fee charges & reductions (approve, add a charge)',
      to: '/fees/adjustments',
      permission: FEES_PERMISSIONS.duesRead,
    },
    {
      id: 'fees.reconciliation',
      label: 'Bank reconciliation: match the bank statement to receipts',
      to: '/fees/reconciliation',
      permission: FEES_PERMISSIONS.reconciliationRead,
    },
    {
      id: 'fees.opening',
      label: 'Fee opening balances (import, approve)',
      to: '/fees/opening-balances',
      permission: FEES_PERMISSIONS.duesRead,
    },
    {
      id: 'fees.refunds',
      label: "Refund a student's advance credit",
      to: '/fees/refunds',
      permission: FEES_PERMISSIONS.duesRead,
    },
    {
      id: 'fees.year-end',
      label: 'Fees year end: carry balances to the next year',
      to: '/fees/year-end',
      permission: FEES_PERMISSIONS.duesRaise,
    },
    {
      id: 'fees.online',
      label: 'Online fee payments',
      to: '/fees/online',
      permission: FEES_PERMISSIONS.reportRead,
    },
    {
      id: 'fees.online.gateway',
      label: 'Payment gateway (Razorpay keys, convenience fee)',
      to: '/fees/online',
      permission: FEES_PERMISSIONS.gatewayManage,
    },
    {
      id: 'fees.reports.defaulters',
      label: 'Fee defaulters',
      to: '/fees/reports?tab=defaulters',
      permission: FEES_PERMISSIONS.reportRead,
    },
  ],
});
