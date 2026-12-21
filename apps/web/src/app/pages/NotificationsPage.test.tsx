import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const LONG =
  'Complaint: headache. What was done: rested 20 minutes, water. Asha went back to class after a rest in the sick room.';

const m = vi.hoisted(() => ({
  navigate: vi.fn(async () => undefined),
  read: vi.fn(),
  rows: [] as unknown[],
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => m.navigate,
}));
vi.mock('../../lib/bootstrap', () => ({
  useBootstrap: () => ({ data: { permissions: [], modules: [] } }),
  hasPermission: () => false,
}));
vi.mock('../../lib/queries', () => ({
  useNotifications: () => ({ data: { data: m.rows, unread: 1 }, isLoading: false }),
  useMarkNotificationRead: () => ({ mutate: m.read }),
  useMarkAllNotificationsRead: () => ({ mutate: vi.fn(), isPending: false }),
  useAudit: () => ({ data: undefined, isLoading: false }),
}));
import { NotificationsPage } from './NotificationsPage';

beforeEach(() => {
  m.rows = [
    {
      id: 'n1',
      type: 'health.visit',
      title: 'Asha came to the sick room',
      body: LONG,
      link: '/family?child=s1#health.child',
      readAt: null,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'n2',
      type: 'x',
      title: 'Nothing to open',
      body: null,
      link: null,
      readAt: '2026-12-20T00:00:00Z',
      createdAt: new Date().toISOString(),
    },
  ];
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('shows the whole text and opens what a notification is about, child and card included', () => {
  render(<NotificationsPage />);
  // Not cut to two lines on the page.
  expect(screen.getByText(LONG).className).not.toMatch(/line-clamp/);
  fireEvent.click(screen.getByText('Asha came to the sick room'));
  expect(m.read).toHaveBeenCalledWith('n1');
  // The whole address, so `?child=` and `#health.child` survive (a `to` would lose them).
  expect(m.navigate).toHaveBeenCalledWith({ href: '/family?child=s1#health.child' });
});

it('a read notification without a link opens nothing', () => {
  render(<NotificationsPage />);
  fireEvent.click(screen.getByText('Nothing to open'));
  expect(m.read).not.toHaveBeenCalled();
  expect(m.navigate).not.toHaveBeenCalled();
});
