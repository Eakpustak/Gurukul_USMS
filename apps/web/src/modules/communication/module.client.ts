import { COMMUNICATION_PERMISSIONS } from '@usms/shared';
import { defineClientModule } from '../../app/module-kit';

const P = COMMUNICATION_PERMISSIONS;

export default defineClientModule({
  key: 'communication',
  nav: [
    {
      label: 'Notices',
      icon: 'megaphone',
      to: '/notices',
      permission: P.noticeRead,
      shortcut: 'g n',
    },
  ],
  routes: [
    {
      path: '/notices',
      title: 'Notices',
      permission: P.noticeRead,
      component: () => import('./routes/NoticesPage'),
    },
    {
      path: '/notices/messages/$id',
      title: 'Message',
      permission: P.messageSend,
      component: () => import('./routes/MessagePage'),
    },
    {
      path: '/notices/$id',
      title: 'Notice',
      permission: P.noticeRead,
      component: () => import('./routes/NoticePage'),
    },
  ],
  widgets: {},
  childCards: {
    'communication.notices': {
      order: 20,
      permission: P.noticeRead,
      component: () => import('./ChildNoticesCard'),
    },
  },
  commands: [
    { id: 'communication.notices', label: 'Notices', to: '/notices', permission: P.noticeRead },
    {
      id: 'communication.new',
      label: 'New notice',
      to: '/notices?new=1',
      permission: P.noticeManage,
    },
  ],
});
