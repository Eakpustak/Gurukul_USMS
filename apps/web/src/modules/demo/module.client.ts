import { defineClientModule } from '../../app/module-kit';

export default defineClientModule({
  key: 'demo',
  nav: [
    { label: 'Thought of the day', icon: 'lamp', to: '/demo', permission: 'demo:thought:read' },
  ],
  routes: [
    {
      path: '/demo',
      title: 'Thought of the day',
      permission: 'demo:thought:read',
      component: () => import('./routes/ThoughtPage'),
    },
  ],
  widgets: {
    'demo.thought': {
      title: 'Thought of the day',
      size: '2x1',
      permission: 'demo:thought:read',
      component: () => import('./widgets/ThoughtWidget'),
    },
  },
  commands: [
    {
      id: 'demo.open',
      label: 'Read the thought of the day',
      to: '/demo',
      permission: 'demo:thought:read',
    },
  ],
});
