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
  childCards: {
    'communication.notices': {
      order: 20,
      permission: P.noticeRead,
      component: () => import('./ChildNoticesCard'),
    },
  },
  widgets: {
    'communication.notices': {
      title: 'Notices',
      order: 40,
      permission: P.noticeRead,
      link: { label: 'See all', to: '/notices' },
      component: () => import('./NoticesWidget'),
    },
  },
  commands: [
    { id: 'communication.notices', label: 'Notices', to: '/notices', permission: P.noticeRead },
    {
      id: 'communication.new',
      label: 'New notice',
      to: '/notices?new=1',
      permission: P.noticeManage,
      quick: { order: 38, label: 'Write a notice', icon: 'megaphone' },
    },
  ],
});
