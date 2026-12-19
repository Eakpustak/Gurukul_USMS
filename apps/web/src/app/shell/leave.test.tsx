import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../../lib/auth';
import { setSession } from '../../lib/session';
import { useLeaveWhenSignedOut } from './leave';

afterEach(cleanup);

function Inside() {
  useLeaveWhenSignedOut();
  const { signOut, status } = useAuth();
  return <button onClick={() => void signOut()}>{status}</button>;
}

it('signing out goes to the sign-in page', async () => {
  window.scrollTo = () => undefined;
  const signOut = vi.fn(async () => undefined);
  setSession({
    prepare: (r) => r,
    signIn: vi.fn(),
    refresh: async () => ({ accessToken: 'a', expiresIn: 900, user: { id: 'u' } as never }),
    signOut,
  });
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: '/', component: Inside }),
      createRoute({ getParentRoute: () => root, path: '/login', component: () => <p>Sign in</p> }),
    ]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <RouterProvider router={router as never} />
      </AuthProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText('signed-in'));
  expect(await screen.findByText('Sign in')).toBeTruthy();
  expect(signOut).toHaveBeenCalledOnce();
});
