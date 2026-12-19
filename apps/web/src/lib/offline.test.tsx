import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { authSnapshot, AuthProvider, useAuth } from './auth';
import { getAccessToken, refreshSession, setAccessToken } from './api';
import { cookieSession, setSession } from './session';

afterEach(() => setSession(cookieSession));

function Page() {
  const { status, retry } = useAuth();
  return <button onClick={retry}>{status}</button>;
}

it('the phone app waits for a connection instead of signing people out', async () => {
  const user = { id: 'u', email: 'p@example.in', name: 'P' };
  const refresh = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('failed'))
    .mockResolvedValueOnce({ accessToken: 't', expiresIn: 900, user });
  setSession({ ...cookieSession, certain: true, refresh });
  let guards = 'waiting';
  void authSnapshot.ready.then(() => (guards = 'going'));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <Page />
      </AuthProvider>
    </QueryClientProvider>,
  );
  await screen.findByText('unreachable');
  expect(guards).toBe('waiting');
  fireEvent.click(screen.getByRole('button'));
  await screen.findByText('signed-in');
  expect(guards).toBe('going');

  // Ended on the server: the app knows for certain and goes to the sign-in page.
  refresh.mockResolvedValueOnce(null);
  await refreshSession();
  expect(getAccessToken()).toBeNull();
  await screen.findByText('signed-out');
});

it('on the website a failed refresh keeps the token it has', async () => {
  setSession({ ...cookieSession, refresh: async () => null });
  setAccessToken('t');
  await refreshSession();
  expect(getAccessToken()).toBe('t');
});
