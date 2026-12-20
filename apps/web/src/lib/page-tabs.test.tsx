// @vitest-environment jsdom
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { PageTabs } from './PageTabs';

afterEach(cleanup);

function at(url: string, page: () => React.ReactNode) {
  const router = createRouter({
    routeTree: createRootRoute({ component: page, notFoundComponent: () => null }),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  render(<RouterProvider router={router as never} />);
}
const open = () =>
  screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page');

it('marks one tab when pages share an address and differ by ?tab=', async () => {
  at('/attendance?tab=leave', () => (
    <PageTabs
      label="Attendance"
      tabs={[
        { to: '/attendance', label: 'Day', open: false },
        { to: '/attendance', search: { tab: 'leave' }, label: 'Leave', open: true, count: 3 },
        { to: '/attendance', search: { tab: 'x' }, label: 'Hidden', open: false, show: false },
      ]}
    />
  ));
  expect((await screen.findByRole('link', { name: /Leave/ })).textContent).toContain('3');
  expect(open().map((a) => a.getAttribute('href'))).toEqual(['/attendance?tab=leave']);
  expect(screen.queryByText('Hidden')).toBeNull();
});

it('shows no row for a single page', async () => {
  at('/exams', () => (
    <>
      <p>page</p>
      <PageTabs
        label="Exams"
        tabs={[
          ['/exams', 'Exams'],
          ['/exams/grading', 'Grading', false],
        ]}
      />
    </>
  ));
  await screen.findByText('page');
  expect(screen.queryByRole('navigation')).toBeNull();
});
