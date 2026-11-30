import { FEES_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'fees',
  nav: [
    {
      label: 'Fees',
      icon: 'wallet',
      to: '/fees/structure',
      permission: FEES_PERMISSIONS.structureRead,
      shortcut: 'g f',
    },
  ],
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
  ],
  widgets: {},
  studentPanels: {
    'fees.dues': {
      order: 20,
      permission: FEES_PERMISSIONS.duesRead,
      component: () => import('./StudentFeesPanel'),
    },
  },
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
  ],
});
