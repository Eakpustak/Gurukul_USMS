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
  ],
  widgets: {},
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
  ],
});
