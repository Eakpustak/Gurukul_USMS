import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@usms/ui';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  status: 'signed-in',
  account: { allowed: true, signInAgain: false },
  remove: vi.fn(async () => ({ ok: true })),
  signOut: vi.fn(async () => undefined),
  navigate: vi.fn(async () => undefined),
}));
vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ status: m.status, user: { id: 'u1' }, signOut: m.signOut }),
}));
vi.mock('../../lib/api', () => ({
  unwrap: (p: Promise<unknown>) => p,
  api: { GET: async () => m.account, DELETE: m.remove },
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => m.navigate,
}));
import { DeleteAccountPage } from './DeleteAccountPage';

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ThemeProvider>
        <DeleteAccountPage />
      </ThemeProvider>
    </QueryClientProvider>,
  );
const toLogin = { to: '/login', search: { redirect: '/delete-account' } };

afterEach(cleanup);
beforeEach(() => {
  m.status = 'signed-in';
  m.account = { allowed: true, signInAgain: false };
  vi.clearAllMocks();
});

it('explains itself to everyone, and asks to sign in first', () => {
  m.status = 'signed-out';
  show();
  expect(screen.getByText('What stays with the school')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Sign in to delete' }));
  expect(m.navigate).toHaveBeenCalledWith(toLogin);
  expect(screen.queryByRole('button', { name: 'Delete my account' })).toBeNull();
});

it('deletes only after a second yes, then signs out', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Delete my account' }));
  expect(m.remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  expect(await screen.findByText('Your account is deleted')).toBeTruthy();
  expect(m.signOut).toHaveBeenCalledOnce();
});

it('after an older sign-in it asks for a new one', async () => {
  m.account = { allowed: true, signInAgain: true };
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in again' }));
  await vi.waitFor(() => expect(m.navigate).toHaveBeenCalledWith(toLogin));
  expect(m.remove).not.toHaveBeenCalled();
});

it('sends staff to their school', async () => {
  m.account = { allowed: false, signInAgain: false };
  show();
  expect(await screen.findByText(/part of your work at the school/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Delete my account' })).toBeNull();
});
